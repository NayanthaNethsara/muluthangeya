import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types


@dataclass(frozen=True)
class Settings:
    database_path: str
    checkpoint_db_path: str
    local_audio_dir: Path
    public_api_base_url: str
    allowed_origins: tuple[str, ...]
    s3_bucket_name: str
    aws_region: str
    s3_public_base_url: str
    gemini_extract_model: str
    gemini_text_model: str
    gemini_tts_model: str
    gemini_tts_voice: str
    tts_provider: str
    edge_tts_voice: str
    tts_max_concurrency: int
    auth_username: str
    auth_password: str
    auth_secret: str
    auth_token_ttl_seconds: int
    max_ask_audio_bytes: int = 10 * 1024 * 1024
    rate_limit_enabled: bool = True
    rate_limit_login_per_15m: int = 5
    rate_limit_jobs_per_hour: int = 10
    rate_limit_jobs_daily_global: int = 25
    rate_limit_ask_per_hour: int = 30
    rate_limit_ask_daily_global: int = 150
    rate_limit_read_per_min: int = 60
    require_auth_for_public_routes: bool = False
    enable_api_docs: bool = False


def _parse_bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    normalized = raw.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    return default


def _parse_positive_int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    return int(raw) if raw.isdigit() and int(raw) > 0 else default


def load_settings(
    database_path: str | None = None,
    checkpoint_db_path: str | None = None,
) -> Settings:
    if "PYTEST_CURRENT_TEST" not in os.environ:
        env_file = Path(__file__).resolve().parents[2] / ".env"
        if env_file.is_file():
            load_dotenv(env_file, override=False)

    tts_provider = os.getenv("TTS_PROVIDER", "auto").strip().lower()
    raw_concurrency = os.getenv("TTS_MAX_CONCURRENCY", "").strip()
    if raw_concurrency.isdigit() and int(raw_concurrency) > 0:
        tts_max_concurrency = int(raw_concurrency)
    else:
        tts_max_concurrency = 4 if tts_provider == "edge" else 3

    raw_ttl = os.getenv("AUTH_TOKEN_TTL_SECONDS", "86400")
    auth_token_ttl_seconds = int(raw_ttl) if raw_ttl.isdigit() and int(raw_ttl) > 0 else 86400

    raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000")
    allowed_origins = tuple(
        origin.strip() for origin in raw_origins.split(",") if origin.strip()
    )

    return Settings(
        database_path=database_path or os.getenv("DATABASE_PATH", "./data/muluthangeya.db"),
        checkpoint_db_path=(
            checkpoint_db_path or os.getenv("CHECKPOINT_DB_PATH", "./data/checkpoints.db")
        ),
        local_audio_dir=Path(os.getenv("LOCAL_AUDIO_DIR", "./data/audio")),
        public_api_base_url=os.getenv(
            "PUBLIC_API_BASE_URL", "http://localhost:8000"
        ).strip().rstrip("/"),
        allowed_origins=allowed_origins,
        s3_bucket_name=os.getenv("S3_BUCKET_NAME", "").strip(),
        aws_region=os.getenv("AWS_REGION", "ap-south-1").strip(),
        s3_public_base_url=os.getenv("S3_PUBLIC_BASE_URL", "").strip().rstrip("/"),
        gemini_extract_model=os.getenv(
            "GEMINI_EXTRACT_MODEL", "gemini-3.5-flash-lite"
        ).strip(),
        gemini_text_model=os.getenv("GEMINI_TEXT_MODEL", "gemini-3.8-flash").strip(),
        gemini_tts_model=os.getenv("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"),
        gemini_tts_voice=os.getenv("GEMINI_TTS_VOICE", "Aoede"),
        tts_provider=tts_provider,
        edge_tts_voice=os.getenv("EDGE_TTS_VOICE", "si-LK-ThiliniNeural").strip(),
        tts_max_concurrency=tts_max_concurrency,
        auth_username=os.getenv("AUTH_USERNAME", "admin"),
        auth_password=os.getenv("AUTH_PASSWORD", "muluthangeya123"),
        auth_secret=os.getenv("AUTH_SECRET", "muluthangeya-demo-secret"),
        auth_token_ttl_seconds=auth_token_ttl_seconds,
        rate_limit_enabled=_parse_bool_env("RATE_LIMIT_ENABLED", True),
        rate_limit_login_per_15m=_parse_positive_int_env("RATE_LIMIT_LOGIN_PER_15M", 5),
        rate_limit_jobs_per_hour=_parse_positive_int_env("RATE_LIMIT_JOBS_PER_HOUR", 10),
        rate_limit_jobs_daily_global=_parse_positive_int_env(
            "RATE_LIMIT_JOBS_DAILY_GLOBAL", 25
        ),
        rate_limit_ask_per_hour=_parse_positive_int_env("RATE_LIMIT_ASK_PER_HOUR", 30),
        rate_limit_ask_daily_global=_parse_positive_int_env(
            "RATE_LIMIT_ASK_DAILY_GLOBAL", 150
        ),
        rate_limit_read_per_min=_parse_positive_int_env("RATE_LIMIT_READ_PER_MIN", 60),
        require_auth_for_public_routes=_parse_bool_env(
            "REQUIRE_AUTH_FOR_PUBLIC_ROUTES", False
        ),
        enable_api_docs=_parse_bool_env("ENABLE_API_DOCS", False),
    )


def create_genai_client() -> genai.Client:
    # Gemini speechConfig requires v1beta; SDK defaults to v1 if omitted.
    return genai.Client(http_options=types.HttpOptions(api_version="v1beta"))
