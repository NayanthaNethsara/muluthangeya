import asyncio
import logging
import re
import shutil

import boto3

from app.core.config import Settings

logger = logging.getLogger(__name__)
RATE_PATTERN = re.compile(r"rate=(\d+)")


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


def _put_object_s3(
    bucket_name: str,
    region: str,
    object_key: str,
    mp3_bytes: bytes,
) -> None:
    s3_client = boto3.client("s3", region_name=region)
    s3_client.put_object(
        Bucket=bucket_name,
        Key=object_key,
        Body=mp3_bytes,
        ContentType="audio/mpeg",
    )


def _delete_s3_prefix(bucket_name: str, region: str, prefix: str) -> None:
    s3_client = boto3.client("s3", region_name=region)
    paginator = s3_client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket_name, Prefix=prefix):
        objects = [
            {"Key": item["Key"]}
            for item in page.get("Contents", [])
            if item.get("Key")
        ]
        if objects:
            s3_client.delete_objects(
                Bucket=bucket_name,
                Delete={"Objects": objects, "Quiet": True},
            )


class StorageService:
    """Handles MP3 encoding, local disk persistence, and optional S3 uploads."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def ensure_local_audio_dir(self) -> None:
        self._settings.local_audio_dir.mkdir(parents=True, exist_ok=True)

    async def encode_to_mp3(self, audio_bytes: bytes, mime_type: str | None) -> bytes:
        return await encode_audio_to_mp3(audio_bytes, mime_type)

    async def upload_audio_mp3(self, object_key: str, mp3_bytes: bytes) -> str:
        normalized_key = object_key.lstrip("/")
        if self._settings.s3_bucket_name:
            await asyncio.to_thread(
                _put_object_s3,
                self._settings.s3_bucket_name,
                self._settings.aws_region,
                normalized_key,
                mp3_bytes,
            )
            if self._settings.s3_public_base_url:
                return f"{self._settings.s3_public_base_url}/{normalized_key}"
            return (
                f"https://{self._settings.s3_bucket_name}.s3."
                f"{self._settings.aws_region}.amazonaws.com/{normalized_key}"
            )

        target_path = self._settings.local_audio_dir / normalized_key
        target_path.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(target_path.write_bytes, mp3_bytes)
        return f"{self._settings.public_api_base_url}/audio/{normalized_key}"

    def _delete_local_prefix_dir(self, folder_name: str, recipe_id: str) -> None:
        base_root = (self._settings.local_audio_dir / folder_name).resolve()
        target_dir = (base_root / recipe_id).resolve()
        if not target_dir.is_relative_to(base_root) or target_dir == base_root:
            return
        if target_dir.exists():
            shutil.rmtree(target_dir, ignore_errors=True)

    def delete_recipe_audio(self, recipe_id: str) -> None:
        for folder_name in ("recipes", "qa"):
            self._delete_local_prefix_dir(folder_name, recipe_id)

        if self._settings.s3_bucket_name:
            for prefix in (f"recipes/{recipe_id}/", f"qa/{recipe_id}/"):
                try:
                    _delete_s3_prefix(
                        self._settings.s3_bucket_name,
                        self._settings.aws_region,
                        prefix,
                    )
                except Exception as exc:
                    logger.warning(
                        "Failed deleting S3 prefix %s for recipe %s: %s",
                        prefix,
                        recipe_id,
                        str(exc)[:140],
                    )
