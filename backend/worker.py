import asyncio
import io
import logging
import os
import re
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any, TypeVar
from uuid import uuid4

import edge_tts
from google import genai
from google.genai import types
from pydantic import BaseModel

from db import (
    IngredientCategory,
    JobStatus,
    LocalizedIngredient,
    LocalizedStep,
    RecipeResponse,
    extract_youtube_video_id,
    save_recipe,
    update_job_status,
)
from kb.prompts import (
    build_extraction_prompt,
    build_localization_prompt,
    load_culinary_rules,
)
from storage import encode_audio_to_mp3, upload_audio_mp3

logger = logging.getLogger(__name__)
T = TypeVar("T")

RETRY_AFTER_PATTERN = re.compile(
    r"(?:retry in\s+(\d+(?:\.\d+)?)s|['\"]retryDelay['\"]:\s*['\"](\d+)s['\"])",
    re.IGNORECASE,
)


class ExtractedIngredient(BaseModel):
    name_en: str
    quantity: float | None = None
    unit: str
    category: IngredientCategory = "other"
    is_estimated: bool = False


class ExtractedStep(BaseModel):
    step_number: int
    instruction_en: str
    timestamp_seconds: int


class ExtractedRecipe(BaseModel):
    title_en: str
    base_servings: int = 4
    cooking_method: str
    ingredients: list[ExtractedIngredient]
    steps: list[ExtractedStep]


class LocalizedStepPayload(BaseModel):
    step_number: int
    written_si: str
    spoken_script_si: str
    timestamp_seconds: int


class LocalizedRecipePayload(BaseModel):
    title_si: str
    ingredients_spoken_script_si: str
    ingredients: list[LocalizedIngredient]
    steps: list[LocalizedStepPayload]


def get_genai_client() -> genai.Client:
    return genai.Client(http_options=types.HttpOptions(api_version="v1beta"))


def get_text_model_name() -> str:
    return os.getenv("GEMINI_TEXT_MODEL", "gemini-3.5-flash-lite")


def get_tts_model_name() -> str:
    return os.getenv("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts")


def get_tts_voice_name() -> str:
    return os.getenv("GEMINI_TTS_VOICE", "Aoede")


def get_tts_provider() -> str:
    return os.getenv("TTS_PROVIDER", "auto").strip().lower()


def get_edge_tts_voice() -> str:
    return os.getenv("EDGE_TTS_VOICE", "si-LK-ThiliniNeural").strip()


def get_tts_max_concurrency() -> int:
    raw = os.getenv("TTS_MAX_CONCURRENCY", "").strip()
    if raw.isdigit() and int(raw) > 0:
        return int(raw)
    return 4 if get_tts_provider() == "edge" else 3


def _extract_retry_delay_seconds(error_text: str, attempt: int) -> float:
    match = RETRY_AFTER_PATTERN.search(error_text)
    if match:
        raw_delay = match.group(1) or match.group(2)
        if raw_delay:
            return min(15.0, float(raw_delay) + 1.0)
    return min(15.0, float(2**attempt))


def _is_daily_quota_error(exc: Exception) -> bool:
    message = str(exc)
    if "PerDay" in message:
        return True
    match = RETRY_AFTER_PATTERN.search(message)
    if match:
        raw_delay = match.group(1) or match.group(2)
        if raw_delay and float(raw_delay) > 60.0:
            return True
    return False


def _is_transient_error(exc: Exception) -> bool:
    if _is_daily_quota_error(exc):
        return False
    message = str(exc)
    return any(
        token in message
        for token in ("429", "RESOURCE_EXHAUSTED", "503", "UNAVAILABLE", "TimeoutError")
    )


async def _call_with_retry(
    operation: Callable[[], Awaitable[T]],
    max_attempts: int = 3,
) -> T:
    for attempt in range(max_attempts):
        try:
            return await operation()
        except Exception as exc:
            is_last_attempt = attempt >= max_attempts - 1
            if is_last_attempt or not _is_transient_error(exc):
                raise
            delay = _extract_retry_delay_seconds(str(exc), attempt)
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


async def _synthesize_with_edge_tts(spoken_script_si: str) -> bytes:
    communicate = edge_tts.Communicate(
        spoken_script_si,
        get_edge_tts_voice(),
        rate="-12%",
    )
    buffer = io.BytesIO()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            buffer.write(chunk["data"])
    mp3_bytes = buffer.getvalue()
    if not mp3_bytes:
        raise RuntimeError("Edge TTS returned empty audio.")
    return mp3_bytes


async def _synthesize_with_gemini_tts(
    spoken_script_si: str,
    client: Any | None = None,
) -> bytes:
    active_client = client or get_genai_client()

    async def _invoke_gemini_tts():
        return await active_client.aio.models.generate_content(
            model=get_tts_model_name(),
            contents=(
                "Speak clearly at a calm, natural kitchen-instruction pace in spoken "
                f"Sri Lankan Sinhala (Kathika Bhashawa). Pronounce every word distinctly:\n{spoken_script_si}"
            ),
            config=types.GenerateContentConfig(
                response_modalities=["AUDIO"],
                speech_config=types.SpeechConfig(
                    voice_config=types.VoiceConfig(
                        prebuilt_voice_config=types.PrebuiltVoiceConfig(
                            voice_name=get_tts_voice_name(),
                        )
                    )
                ),
            ),
        )

    tts_response = await _call_with_retry(_invoke_gemini_tts)
    raw_audio, mime_type = _extract_audio_part(tts_response)
    return await encode_audio_to_mp3(raw_audio, mime_type)


async def synthesize_sinhala_speech(
    spoken_script_si: str,
    object_key: str,
    client: Any | None = None,
) -> str:
    provider = get_tts_provider()
    if provider == "edge":
        mp3_bytes = await _call_with_retry(
            lambda: _synthesize_with_edge_tts(spoken_script_si)
        )
        return await upload_audio_mp3(object_key, mp3_bytes)

    if provider == "gemini":
        mp3_bytes = await _synthesize_with_gemini_tts(spoken_script_si, client=client)
        return await upload_audio_mp3(object_key, mp3_bytes)

    try:
        mp3_bytes = await _synthesize_with_gemini_tts(spoken_script_si, client=client)
        return await upload_audio_mp3(object_key, mp3_bytes)
    except Exception as exc:
        if not (_is_daily_quota_error(exc) or _is_transient_error(exc)):
            raise
        logger.warning(
            "Gemini TTS quota/availability limit hit (%s); falling back to Edge TTS for %s",
            str(exc)[:140],
            object_key,
        )
        mp3_bytes = await _call_with_retry(
            lambda: _synthesize_with_edge_tts(spoken_script_si)
        )
        return await upload_audio_mp3(object_key, mp3_bytes)


async def extract_recipe_from_video(
    youtube_url: str,
    client: Any | None = None,
) -> ExtractedRecipe:
    active_client = client or get_genai_client()

    async def _invoke_extract():
        return await active_client.aio.models.generate_content(
            model=get_text_model_name(),
            contents=types.Content(
                parts=[
                    types.Part(file_data=types.FileData(file_uri=youtube_url)),
                    types.Part(text=build_extraction_prompt()),
                ]
            ),
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ExtractedRecipe,
            ),
        )

    response = await _call_with_retry(_invoke_extract)
    return ExtractedRecipe.model_validate_json(response.text)


async def localize_recipe_to_sinhala(
    extracted: ExtractedRecipe,
    culinary_rules: dict,
    client: Any | None = None,
) -> LocalizedRecipePayload:
    active_client = client or get_genai_client()
    prompt = f"{build_localization_prompt(culinary_rules)}\n\nExtracted recipe JSON:\n{extracted.model_dump_json()}"

    async def _invoke_localize():
        return await active_client.aio.models.generate_content(
            model=get_text_model_name(),
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=LocalizedRecipePayload,
            ),
        )

    response = await _call_with_retry(_invoke_localize)
    return LocalizedRecipePayload.model_validate_json(response.text)


def _format_job_error(exc: Exception) -> str:
    message = str(exc)
    if "429" in message or "RESOURCE_EXHAUSTED" in message:
        return "API rate limit reached while generating audio or recipe text. Please wait a minute and try again."
    if "503" in message or "UNAVAILABLE" in message:
        return "AI service is temporarily busy. Please try again in a moment."
    if isinstance(exc, ValueError):
        return message
    return "Could not process this YouTube video. Please verify the link is public and try again."


async def process_recipe_job(
    job_id: str,
    youtube_url: str,
    db_path: str | None = None,
    client: Any | None = None,
) -> str | None:
    active_client = client or get_genai_client()
    try:
        video_id = extract_youtube_video_id(youtube_url)
        update_job_status(job_id, JobStatus.EXTRACTING_VIDEO, db_path=db_path)
        extracted = await extract_recipe_from_video(youtube_url, client=active_client)

        update_job_status(job_id, JobStatus.LOCALIZING_RECIPE, db_path=db_path)
        culinary_rules = load_culinary_rules()
        localized = await localize_recipe_to_sinhala(
            extracted,
            culinary_rules,
            client=active_client,
        )

        update_job_status(job_id, JobStatus.GENERATING_AUDIO, db_path=db_path)
        recipe_id = uuid4().hex[:12]

        ordered_steps = sorted(localized.steps, key=lambda step: step.step_number)
        semaphore = asyncio.Semaphore(get_tts_max_concurrency())

        async def _bounded_tts(script: str, key: str) -> str:
            async with semaphore:
                return await synthesize_sinhala_speech(
                    script,
                    key,
                    client=active_client,
                )

        audio_tasks = [
            _bounded_tts(
                localized.ingredients_spoken_script_si,
                f"recipes/{recipe_id}/ingredients.mp3",
            ),
            *[
                _bounded_tts(
                    step.spoken_script_si,
                    f"recipes/{recipe_id}/step-{step.step_number}.mp3",
                )
                for step in ordered_steps
            ],
        ]
        audio_urls = await asyncio.gather(*audio_tasks)
        ingredients_audio_url = audio_urls[0]
        step_audio_urls = audio_urls[1:]

        recipe = RecipeResponse(
            id=recipe_id,
            youtube_url=youtube_url,
            youtube_video_id=video_id,
            title_en=extracted.title_en,
            title_si=localized.title_si,
            base_servings=max(1, extracted.base_servings),
            cooking_method=extracted.cooking_method,
            ingredients=localized.ingredients,
            ingredients_spoken_script_si=localized.ingredients_spoken_script_si,
            ingredients_audio_url=ingredients_audio_url,
            steps=[
                LocalizedStep(
                    step_number=step.step_number,
                    written_si=step.written_si,
                    spoken_script_si=step.spoken_script_si,
                    timestamp_seconds=max(0, step.timestamp_seconds),
                    audio_url=step_audio_urls[index],
                )
                for index, step in enumerate(ordered_steps)
            ],
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        save_recipe(recipe, db_path=db_path)
        update_job_status(
            job_id,
            JobStatus.COMPLETED,
            recipe_id=recipe_id,
            db_path=db_path,
        )
        return recipe_id
    except Exception as exc:
        logger.exception("Failed processing recipe job %s", job_id)
        update_job_status(
            job_id,
            JobStatus.FAILED,
            error_message=_format_job_error(exc),
            db_path=db_path,
        )
        return None
