import asyncio
import logging
import os
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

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
    return genai.Client()


def get_text_model_name() -> str:
    return os.getenv("GEMINI_TEXT_MODEL", "gemini-2.5-flash")


def get_tts_model_name() -> str:
    return os.getenv("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts")


def get_tts_voice_name() -> str:
    return os.getenv("GEMINI_TTS_VOICE", "Kore")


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


async def synthesize_sinhala_speech(
    spoken_script_si: str,
    object_key: str,
    client: Any | None = None,
) -> str:
    active_client = client or get_genai_client()
    tts_response = await active_client.aio.models.generate_content(
        model=get_tts_model_name(),
        contents=spoken_script_si,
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
    raw_audio, mime_type = _extract_audio_part(tts_response)
    mp3_bytes = await encode_audio_to_mp3(raw_audio, mime_type)
    return await upload_audio_mp3(object_key, mp3_bytes)


async def extract_recipe_from_video(
    youtube_url: str,
    client: Any | None = None,
) -> ExtractedRecipe:
    active_client = client or get_genai_client()
    response = await active_client.aio.models.generate_content(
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
    return ExtractedRecipe.model_validate_json(response.text)


async def localize_recipe_to_sinhala(
    extracted: ExtractedRecipe,
    culinary_rules: dict,
    client: Any | None = None,
) -> LocalizedRecipePayload:
    active_client = client or get_genai_client()
    prompt = f"{build_localization_prompt(culinary_rules)}\n\nExtracted recipe JSON:\n{extracted.model_dump_json()}"
    response = await active_client.aio.models.generate_content(
        model=get_text_model_name(),
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=LocalizedRecipePayload,
        ),
    )
    return LocalizedRecipePayload.model_validate_json(response.text)


async def process_recipe_job(
    job_id: str,
    youtube_url: str,
    db_path: str | None = None,
    client: Any | None = None,
) -> str:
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
        audio_tasks = [
            synthesize_sinhala_speech(
                localized.ingredients_spoken_script_si,
                f"recipes/{recipe_id}/ingredients.mp3",
                client=active_client,
            ),
            *[
                synthesize_sinhala_speech(
                    step.spoken_script_si,
                    f"recipes/{recipe_id}/step-{step.step_number}.mp3",
                    client=active_client,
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
            error_message=str(exc) or "Recipe processing failed.",
            db_path=db_path,
        )
        raise
