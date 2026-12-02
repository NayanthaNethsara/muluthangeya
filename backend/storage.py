import asyncio
import os
import re
from pathlib import Path

import boto3

RATE_PATTERN = re.compile(r"rate=(\d+)")


def get_local_audio_dir() -> Path:
    return Path(os.getenv("LOCAL_AUDIO_DIR", "./data/audio"))


def parse_pcm_sample_rate(mime_type: str | None) -> int:
    if not mime_type:
        return 24000
    match = RATE_PATTERN.search(mime_type)
    return int(match.group(1)) if match else 24000


async def encode_audio_to_mp3(audio_bytes: bytes, mime_type: str | None) -> bytes:
    normalized_mime = (mime_type or "").lower()
    if normalized_mime.startswith("audio/mpeg") or normalized_mime.startswith("audio/mp3"):
        return audio_bytes

    if "pcm" in normalized_mime or "l16" in normalized_mime or not normalized_mime:
        sample_rate = parse_pcm_sample_rate(normalized_mime)
        ffmpeg_args = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "s16le",
            "-ar",
            str(sample_rate),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-f",
            "mp3",
            "pipe:1",
        ]
    else:
        ffmpeg_args = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            "pipe:0",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-f",
            "mp3",
            "pipe:1",
        ]

    process = await asyncio.create_subprocess_exec(
        *ffmpeg_args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout_bytes, stderr_bytes = await process.communicate(input=audio_bytes)
    if process.returncode != 0:
        error_detail = stderr_bytes.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"ffmpeg MP3 encoding failed: {error_detail}")
    return stdout_bytes


def _put_object_s3(bucket_name: str, region: str, object_key: str, mp3_bytes: bytes) -> None:
    s3_client = boto3.client("s3", region_name=region)
    s3_client.put_object(
        Bucket=bucket_name,
        Key=object_key,
        Body=mp3_bytes,
        ContentType="audio/mpeg",
    )


async def upload_audio_mp3(object_key: str, mp3_bytes: bytes) -> str:
    normalized_key = object_key.lstrip("/")
    bucket_name = os.getenv("S3_BUCKET_NAME", "").strip()
    if bucket_name:
        region = os.getenv("AWS_REGION", "ap-south-1").strip()
        await asyncio.to_thread(_put_object_s3, bucket_name, region, normalized_key, mp3_bytes)
        public_base = os.getenv("S3_PUBLIC_BASE_URL", "").strip().rstrip("/")
        if public_base:
            return f"{public_base}/{normalized_key}"
        return f"https://{bucket_name}.s3.{region}.amazonaws.com/{normalized_key}"

    audio_dir = get_local_audio_dir()
    target_path = audio_dir / normalized_key
    target_path.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(target_path.write_bytes, mp3_bytes)

    api_base = os.getenv("PUBLIC_API_BASE_URL", "http://localhost:8000").strip().rstrip("/")
    return f"{api_base}/audio/{normalized_key}"
