import re
from urllib.parse import parse_qs, urlparse

YOUTUBE_VIDEO_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}


def extract_youtube_video_id(url: str) -> str:
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Invalid URL scheme. Please enter an https YouTube URL.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError("Please enter a valid YouTube video URL.")

    video_id: str | None = None
    if host == "youtu.be":
        segments = [segment for segment in parsed.path.split("/") if segment]
        video_id = segments[0] if segments else None
    elif parsed.path == "/watch":
        video_id = parse_qs(parsed.query).get("v", [None])[0]
    else:
        segments = [segment for segment in parsed.path.split("/") if segment]
        if len(segments) >= 2 and segments[0] in {"shorts", "embed", "live"}:
            video_id = segments[1]

    if not video_id or not YOUTUBE_VIDEO_ID_PATTERN.match(video_id):
        raise ValueError("Could not find a valid YouTube video ID in that URL.")
    return video_id


def build_youtube_timestamp_url(video_id: str, timestamp_seconds: int) -> str:
    clamped_seconds = max(0, int(timestamp_seconds))
    return f"https://www.youtube.com/watch?v={video_id}&t={clamped_seconds}s"
