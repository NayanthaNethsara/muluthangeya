import asyncio
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from google.genai import types
from pydantic import BaseModel

from app.core.config import Settings, create_genai_client
from app.kb import build_extraction_prompt, build_localization_prompt, load_culinary_rules
from app.repositories import JobRepository, RecipeRepository
from app.schemas import (
    IngredientCategory,
    JobStatus,
    LocalizedIngredient,
    LocalizedStep,
    RecipeResponse,
    extract_youtube_video_id,
    generate_share_token,
)
from app.services.tts_service import SpeechService, call_with_retry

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


def sanitize_sinhala_text(text: str) -> str:
    return text.replace("\u09b2", "\u0dbd")


def _sanitize_localized_payload(
    payload: LocalizedRecipePayload,
) -> LocalizedRecipePayload:
    sanitized_ingredients = [
        item.model_copy(
            update={
                "name_si": sanitize_sinhala_text(item.name_si),
                "display_quantity_si": sanitize_sinhala_text(item.display_quantity_si),
                "substitution_note_si": (
                    sanitize_sinhala_text(item.substitution_note_si)
                    if item.substitution_note_si is not None
                    else None
                ),
            }
        )
        for item in payload.ingredients
    ]
    sanitized_steps = [
        step.model_copy(
            update={
                "written_si": sanitize_sinhala_text(step.written_si),
                "spoken_script_si": sanitize_sinhala_text(step.spoken_script_si),
            }
        )
        for step in payload.steps
    ]
    return payload.model_copy(
        update={
            "title_si": sanitize_sinhala_text(payload.title_si),
            "ingredients_spoken_script_si": sanitize_sinhala_text(
                payload.ingredients_spoken_script_si
            ),
            "ingredients": sanitized_ingredients,
            "steps": sanitized_steps,
        }
    )


def _format_job_error(exc: Exception) -> str:
    message = str(exc)
    if "429" in message or "RESOURCE_EXHAUSTED" in message:
        return "API rate limit reached while generating audio or recipe text. Please wait a minute and try again."
    if "503" in message or "UNAVAILABLE" in message:
        return "AI service is temporarily busy. Please try again in a moment."
    if isinstance(exc, ValueError):
        return message
    return "Could not process this YouTube video. Please verify the link is public and try again."


class RecipePipeline:
    """Background workflow extracting YouTube videos and building Sinhala voice guides."""

    def __init__(
        self,
        settings: Settings,
        job_repository: JobRepository,
        recipe_repository: RecipeRepository,
        speech_service: SpeechService,
        genai_client: Any | None = None,
    ) -> None:
        self._settings = settings
        self._job_repository = job_repository
        self._recipe_repository = recipe_repository
        self._speech_service = speech_service
        self._genai_client = genai_client

    def _get_client(self) -> Any:
        return self._genai_client or create_genai_client()

    async def extract_recipe_from_video(self, youtube_url: str) -> ExtractedRecipe:
        active_client = self._get_client()

        async def _invoke_extract():
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_text_model,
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

        response = await call_with_retry(_invoke_extract)
        return ExtractedRecipe.model_validate_json(response.text)

    async def localize_recipe_to_sinhala(
        self,
        extracted: ExtractedRecipe,
        culinary_rules: dict,
    ) -> LocalizedRecipePayload:
        active_client = self._get_client()
        prompt = (
            f"{build_localization_prompt(culinary_rules)}\n\n"
            f"Extracted recipe JSON:\n{extracted.model_dump_json()}"
        )

        async def _invoke_localize():
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_text_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=LocalizedRecipePayload,
                ),
            )

        response = await call_with_retry(_invoke_localize)
        payload = LocalizedRecipePayload.model_validate_json(response.text)
        return _sanitize_localized_payload(payload)

    async def process_job(self, job_id: str, youtube_url: str) -> str | None:
        try:
            video_id = extract_youtube_video_id(youtube_url)
            self._job_repository.update_status(job_id, JobStatus.EXTRACTING_VIDEO)
            extracted = await self.extract_recipe_from_video(youtube_url)

            self._job_repository.update_status(job_id, JobStatus.LOCALIZING_RECIPE)
            culinary_rules = load_culinary_rules()
            localized = await self.localize_recipe_to_sinhala(extracted, culinary_rules)

            self._job_repository.update_status(job_id, JobStatus.GENERATING_AUDIO)
            recipe_id = uuid4().hex[:12]

            ordered_steps = sorted(localized.steps, key=lambda step: step.step_number)
            semaphore = asyncio.Semaphore(self._settings.tts_max_concurrency)

            async def _bounded_tts(script: str, key: str) -> str:
                async with semaphore:
                    return await self._speech_service.synthesize_sinhala_speech(script, key)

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
                share_token=generate_share_token(),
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
            self._recipe_repository.save(recipe)
            self._job_repository.update_status(
                job_id,
                JobStatus.COMPLETED,
                recipe_id=recipe_id,
            )
            return recipe_id
        except Exception as exc:
            logger.exception("Failed processing recipe job %s", job_id)
            self._job_repository.update_status(
                job_id,
                JobStatus.FAILED,
                error_message=_format_job_error(exc),
            )
            return None
