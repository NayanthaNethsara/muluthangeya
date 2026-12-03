import asyncio
import io
import logging
import re
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar

import edge_tts
from google.genai import types

from app.core.config import Settings, create_genai_client
from app.services.storage_service import StorageService

logger = logging.getLogger(__name__)
T = TypeVar("T")

RETRY_AFTER_PATTERN = re.compile(
    r"(?:retry in\s+(\d+(?:\.\d+)?)s|['\"]retryDelay['\"]:\s*['\"](\d+)s['\"])",
    re.IGNORECASE,
)
GEMINI_TTS_STYLE = "calm, warm, clear"
GEMINI_TTS_SEED = 42
GEMINI_TTS_TEMPERATURE = 0.0


def prepare_tts_script(text: str) -> str:
    cleaned = (text or "").replace("\u09b2", "\u0dbd")
    cleaned = cleaned.replace("(", ", ").replace(")", ", ")
    cleaned = cleaned.replace("[", " ").replace("]", " ")
    cleaned = cleaned.replace("<", " ").replace(">", " ")
    cleaned = cleaned.replace("/", " හෝ ").replace("·", ", ")
    cleaned = cleaned.replace("**", "").replace("*", "").replace("#", "").replace("`", "")
    cleaned = re.sub(r"\s*,\s*,+", ", ", cleaned)
    cleaned = re.sub(r"\s+,", ",", cleaned)
    return " ".join(cleaned.split()).strip()


def extract_retry_delay_seconds(error_text: str, attempt: int) -> float:
    match = RETRY_AFTER_PATTERN.search(error_text)
    if match:
        raw_delay = match.group(1) or match.group(2)
        if raw_delay:
            return min(15.0, float(raw_delay) + 1.0)
    return min(15.0, float(2**attempt))


def is_daily_quota_error(exc: Exception) -> bool:
    message = str(exc)
    if "PerDay" in message:
        return True
    match = RETRY_AFTER_PATTERN.search(message)
    if match:
        raw_delay = match.group(1) or match.group(2)
        if raw_delay and float(raw_delay) > 60.0:
            return True
    return False


def is_transient_error(exc: Exception) -> bool:
    if is_daily_quota_error(exc):
        return False
    message = str(exc)
    return any(
        token in message
        for token in ("429", "RESOURCE_EXHAUSTED", "503", "UNAVAILABLE", "TimeoutError")
    )


def is_unsupported_config_error(exc: Exception) -> bool:
    message = str(exc)
    has_bad_request = "400" in message or "INVALID_ARGUMENT" in message
    mentions_param = any(
        token in message.lower() for token in ("seed", "temperature", "unknown name")
    )
    return has_bad_request and mentions_param


async def call_with_retry(
    operation: Callable[[], Awaitable[T]],
    max_attempts: int = 3,
) -> T:
    for attempt in range(max_attempts):
        try:
            return await operation()
        except Exception as exc:
            is_last_attempt = attempt >= max_attempts - 1
            if is_last_attempt or not is_transient_error(exc):
                raise
            delay = extract_retry_delay_seconds(str(exc), attempt)
            logger.warning(
                "Transient error on attempt %d/%d; retrying in %.1fs: %s",
                attempt + 1,
                max_attempts,
                delay,
                str(exc)[:180],
            )
            await asyncio.sleep(delay)
    raise RuntimeError("Retry loop terminated unexpectedly.")


def _extract_audio_part(response: Any) -> tuple[bytes, str | None]:
    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        content = getattr(candidate, "content", None)
        parts = getattr(content, "parts", None) or []
        for part in parts:
            inline_data = getattr(part, "inline_data", None)
            if inline_data and getattr(inline_data, "data", None):
                return inline_data.data, getattr(inline_data, "mime_type", None)
    raise RuntimeError("TTS model did not return audio bytes.")


class SpeechService:
    """Synthesizes spoken Sinhala MP3 audio via Gemini TTS with Edge TTS fallback."""

    def __init__(
        self,
        settings: Settings,
        storage_service: StorageService,
        genai_client: Any | None = None,
    ) -> None:
        self._settings = settings
        self._storage_service = storage_service
        self._genai_client = genai_client

    def _get_client(self) -> Any:
        return self._genai_client or create_genai_client()

    async def _synthesize_with_edge_tts(self, spoken_script_si: str) -> bytes:
        communicate = edge_tts.Communicate(
            spoken_script_si,
            self._settings.edge_tts_voice,
            rate="-8%",
        )
        buffer = io.BytesIO()
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio":
                buffer.write(chunk["data"])
        mp3_bytes = buffer.getvalue()
        if not mp3_bytes:
            raise RuntimeError("Edge TTS returned empty audio.")
        return mp3_bytes

    async def _synthesize_with_gemini_tts(self, spoken_script_si: str) -> bytes:
        active_client = self._get_client()
        contents = types.Content(
            role="user",
            parts=[
                types.Part(
                    text=spoken_script_si,
                    speech_metadata=types.SpeechMetadata(style=GEMINI_TTS_STYLE),
                )
            ],
        )
        speech_config = types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                    voice_name=self._settings.gemini_tts_voice,
                )
            )
        )

        async def _invoke_gemini_tts(include_determinism: bool = True):
            config_kwargs: dict[str, Any] = {
                "response_modalities": ["AUDIO"],
                "speech_config": speech_config,
            }
            if include_determinism:
                config_kwargs["seed"] = GEMINI_TTS_SEED
                config_kwargs["temperature"] = GEMINI_TTS_TEMPERATURE
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_tts_model,
                contents=contents,
                config=types.GenerateContentConfig(**config_kwargs),
            )

        try:
            tts_response = await call_with_retry(lambda: _invoke_gemini_tts(True))
        except Exception as exc:
            if not is_unsupported_config_error(exc):
                raise
            logger.warning(
                "Gemini TTS rejected seed/temperature (%s); retrying with default config.",
                str(exc)[:140],
            )
            tts_response = await call_with_retry(lambda: _invoke_gemini_tts(False))

        raw_audio, mime_type = _extract_audio_part(tts_response)
        return await self._storage_service.encode_to_mp3(raw_audio, mime_type)

    async def synthesize_recipe_clips(
        self,
        clips: list[tuple[str, str]],
    ) -> list[str]:
        if not clips:
            return []

        semaphore = asyncio.Semaphore(self._settings.tts_max_concurrency)

        async def _run_batch(use_edge: bool) -> list[str]:
            async def _bounded_clip(script: str, key: str) -> str:
                prepared = prepare_tts_script(script)
                async with semaphore:
                    if use_edge:
                        mp3_bytes = await call_with_retry(
                            lambda: self._synthesize_with_edge_tts(prepared)
                        )
                    else:
                        mp3_bytes = await self._synthesize_with_gemini_tts(prepared)
                    return await self._storage_service.upload_audio_mp3(key, mp3_bytes)

            return await asyncio.gather(
                *(_bounded_clip(script, key) for script, key in clips)
            )

        provider = self._settings.tts_provider
        if provider == "edge":
            return await _run_batch(use_edge=True)
        if provider == "gemini":
            return await _run_batch(use_edge=False)

        try:
            return await _run_batch(use_edge=False)
        except Exception as exc:
            if not (is_daily_quota_error(exc) or is_transient_error(exc)):
                raise
            logger.warning(
                "Gemini TTS quota/availability limit hit during recipe batch (%s); switching all %d clips to Edge TTS.",
                str(exc)[:140],
                len(clips),
            )
            return await _run_batch(use_edge=True)

    async def synthesize_sinhala_speech(
        self,
        spoken_script_si: str,
        object_key: str,
    ) -> str:
        prepared_script = prepare_tts_script(spoken_script_si)
        provider = self._settings.tts_provider
        if provider == "edge":
            mp3_bytes = await call_with_retry(
                lambda: self._synthesize_with_edge_tts(prepared_script)
            )
            return await self._storage_service.upload_audio_mp3(object_key, mp3_bytes)

        if provider == "gemini":
            mp3_bytes = await self._synthesize_with_gemini_tts(prepared_script)
            return await self._storage_service.upload_audio_mp3(object_key, mp3_bytes)

        try:
            mp3_bytes = await self._synthesize_with_gemini_tts(prepared_script)
            return await self._storage_service.upload_audio_mp3(object_key, mp3_bytes)
        except Exception as exc:
            if not (is_daily_quota_error(exc) or is_transient_error(exc)):
                raise
            logger.warning(
                "Gemini TTS quota/availability limit hit (%s); falling back to Edge TTS for %s",
                str(exc)[:140],
                object_key,
            )
            mp3_bytes = await call_with_retry(
                lambda: self._synthesize_with_edge_tts(prepared_script)
            )
            return await self._storage_service.upload_audio_mp3(object_key, mp3_bytes)
