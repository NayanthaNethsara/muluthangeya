import asyncio
import logging
import unicodedata
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

import httpx
from google.genai import types
from pydantic import BaseModel

from app.core.config import Settings, create_genai_client
from app.kb import (
    build_extraction_prompt,
    build_localization_prompt,
    build_prerequisite_audit_prompt,
    build_sinhala_repair_prompt,
    load_culinary_rules,
)
from app.repositories import (
    JobRepository,
    RecipeRepository,
    RecipeVersionRepository,
)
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
    stage_label_en: str = ""
    instruction_en: str
    timestamp_seconds: int
    is_inferred: bool = False
    has_estimated_params: bool = False


class ExtractedRecipe(BaseModel):
    title_en: str
    base_servings: int = 4
    cooking_method: str
    ingredients: list[ExtractedIngredient]
    steps: list[ExtractedStep]


class LocalizedStepPayload(BaseModel):
    step_number: int
    stage_label_si: str = ""
    written_si: str
    spoken_script_si: str
    written_en: str = ""
    timestamp_seconds: int
    is_inferred: bool = False
    has_estimated_params: bool = False


class LocalizedRecipePayload(BaseModel):
    title_si: str
    summary_si: str = ""
    ingredients_spoken_script_si: str
    ingredients: list[LocalizedIngredient]
    steps: list[LocalizedStepPayload]


def sanitize_sinhala_text(text: str) -> str:
    return text.replace("\u09b2", "\u0dbd")


def contains_foreign_script(text: str) -> bool:
    for char in text or "":
        code = ord(char)
        if 0x0D80 <= code <= 0x0DFF:
            continue
        if "A" <= char <= "Z" or "a" <= char <= "z":
            continue
        if unicodedata.category(char)[:1] in ("L", "M"):
            return True
    return False


def _payload_has_foreign_script(payload: LocalizedRecipePayload) -> bool:
    candidates = [
        payload.title_si,
        payload.summary_si,
        payload.ingredients_spoken_script_si,
        *[item.name_si for item in payload.ingredients],
        *[item.display_quantity_si for item in payload.ingredients],
        *[item.substitution_note_si or "" for item in payload.ingredients],
        *[step.stage_label_si for step in payload.steps],
        *[step.written_si for step in payload.steps],
        *[step.spoken_script_si for step in payload.steps],
    ]
    return any(contains_foreign_script(value) for value in candidates)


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
                "stage_label_si": sanitize_sinhala_text(step.stage_label_si),
                "written_si": sanitize_sinhala_text(step.written_si),
                "spoken_script_si": sanitize_sinhala_text(step.spoken_script_si),
            }
        )
        for step in payload.steps
    ]
    return payload.model_copy(
        update={
            "title_si": sanitize_sinhala_text(payload.title_si),
            "summary_si": sanitize_sinhala_text(payload.summary_si),
            "ingredients_spoken_script_si": sanitize_sinhala_text(
                payload.ingredients_spoken_script_si
            ),
            "ingredients": sanitized_ingredients,
            "steps": sanitized_steps,
        }
    )


async def _fetch_youtube_channel_name(video_id: str) -> str | None:
    oembed_url = (
        f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
    )
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            response = await client.get(oembed_url)
            if response.status_code == 200:
                data = response.json()
                author = str(data.get("author_name") or "").strip()
                return author or None
    except Exception:
        return None
    return None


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
        recipe_version_repository: RecipeVersionRepository | None = None,
        genai_client: Any | None = None,
    ) -> None:
        self._settings = settings
        self._job_repository = job_repository
        self._recipe_repository = recipe_repository
        self._speech_service = speech_service
        self._recipe_version_repository = recipe_version_repository
        self._genai_client = genai_client

    def _get_client(self) -> Any:
        return self._genai_client or create_genai_client()

    async def extract_recipe_from_video(
        self,
        youtube_url: str,
        homeowner_note: str | None = None,
    ) -> ExtractedRecipe:
        active_client = self._get_client()

        async def _invoke_extract():
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_extract_model,
                contents=types.Content(
                    parts=[
                        types.Part(file_data=types.FileData(file_uri=youtube_url)),
                        types.Part(text=build_extraction_prompt(homeowner_note)),
                    ]
                ),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ExtractedRecipe,
                    temperature=0.2,
                ),
            )

        response = await call_with_retry(_invoke_extract)
        return ExtractedRecipe.model_validate_json(response.text)

    async def audit_extracted_prerequisites(
        self,
        extracted: ExtractedRecipe,
    ) -> ExtractedRecipe:
        if not extracted.steps:
            return extracted

        active_client = self._get_client()
        prompt = build_prerequisite_audit_prompt(extracted.model_dump_json())

        async def _invoke_audit():
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_text_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ExtractedRecipe,
                    temperature=0.1,
                ),
            )

        response = await call_with_retry(_invoke_audit)
        audited = ExtractedRecipe.model_validate_json(response.text)
        if not audited.steps:
            return extracted

        normalized_steps = [
            step.model_copy(
                update={
                    "step_number": index,
                    "timestamp_seconds": 0 if step.is_inferred else max(0, step.timestamp_seconds),
                }
            )
            for index, step in enumerate(audited.steps, start=1)
        ]
        return audited.model_copy(update={"steps": normalized_steps})

    async def localize_recipe_to_sinhala(
        self,
        extracted: ExtractedRecipe,
        culinary_rules: dict,
        homeowner_note: str | None = None,
    ) -> LocalizedRecipePayload:
        active_client = self._get_client()
        prompt = (
            f"{build_localization_prompt(culinary_rules, homeowner_note)}\n\n"
            f"Extracted recipe JSON:\n{extracted.model_dump_json()}"
        )

        async def _invoke_localize():
            return await active_client.aio.models.generate_content(
                model=self._settings.gemini_text_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=LocalizedRecipePayload,
                    temperature=0.3,
                ),
            )

        response = await call_with_retry(_invoke_localize)
        payload = _sanitize_localized_payload(
            LocalizedRecipePayload.model_validate_json(response.text)
        )

        if _payload_has_foreign_script(payload):
            logger.warning("Foreign script characters detected in localized recipe; running repair pass.")

            async def _invoke_repair():
                return await active_client.aio.models.generate_content(
                    model=self._settings.gemini_text_model,
                    contents=build_sinhala_repair_prompt(payload.model_dump_json()),
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=LocalizedRecipePayload,
                        temperature=0.1,
                    ),
                )

            repaired_response = await call_with_retry(_invoke_repair)
            payload = _sanitize_localized_payload(
                LocalizedRecipePayload.model_validate_json(repaired_response.text)
            )

        return payload

    async def process_job(
        self,
        job_id: str,
        youtube_url: str,
        homeowner_note: str | None = None,
    ) -> str | None:
        try:
            video_id = extract_youtube_video_id(youtube_url)
            cleaned_note = (homeowner_note or "").strip() or None
            self._job_repository.update_status(job_id, JobStatus.EXTRACTING_VIDEO)

            channel_name_task = (
                _fetch_youtube_channel_name(video_id)
                if self._genai_client is None
                else asyncio.sleep(0, result=None)
            )
            extracted, channel_name = await asyncio.gather(
                self.extract_recipe_from_video(youtube_url, homeowner_note=cleaned_note),
                channel_name_task,
            )
            extracted = await self.audit_extracted_prerequisites(extracted)

            self._job_repository.update_status(job_id, JobStatus.LOCALIZING_RECIPE)
            culinary_rules = load_culinary_rules()
            localized = await self.localize_recipe_to_sinhala(
                extracted,
                culinary_rules,
                homeowner_note=cleaned_note,
            )

            self._job_repository.update_status(job_id, JobStatus.GENERATING_AUDIO)
            recipe_id = uuid4().hex[:12]

            ordered_steps = sorted(localized.steps, key=lambda step: step.step_number)
            extracted_by_step = {
                step.step_number: step for step in extracted.steps
            }
            clips = [
                (
                    localized.ingredients_spoken_script_si,
                    f"recipes/{recipe_id}/ingredients.mp3",
                ),
                *[
                    (
                        step.spoken_script_si,
                        f"recipes/{recipe_id}/step-{step.step_number}.mp3",
                    )
                    for step in ordered_steps
                ],
            ]
            audio_urls = await self._speech_service.synthesize_recipe_clips(clips)
            ingredients_audio_url = audio_urls[0]
            step_audio_urls = audio_urls[1:]
            base_servings = max(1, extracted.base_servings)

            recipe = RecipeResponse(
                id=recipe_id,
                share_token=generate_share_token(),
                youtube_url=youtube_url,
                youtube_video_id=video_id,
                title_en=extracted.title_en,
                title_si=localized.title_si,
                base_servings=base_servings,
                current_servings=base_servings,
                cooking_method=extracted.cooking_method,
                channel_name=channel_name,
                summary_si=localized.summary_si.strip() or None,
                homeowner_note=cleaned_note,
                ingredients=localized.ingredients,
                ingredients_spoken_script_si=localized.ingredients_spoken_script_si,
                ingredients_audio_url=ingredients_audio_url,
                steps=[
                    LocalizedStep(
                        step_number=step.step_number,
                        stage_label_si=step.stage_label_si.strip() or None,
                        written_si=step.written_si,
                        spoken_script_si=step.spoken_script_si,
                        written_en=(
                            step.written_en.strip()
                            or (
                                extracted_by_step[step.step_number].instruction_en
                                if step.step_number in extracted_by_step
                                else None
                            )
                        ),
                        timestamp_seconds=(
                            0
                            if (
                                step.is_inferred
                                or (
                                    step.step_number in extracted_by_step
                                    and extracted_by_step[step.step_number].is_inferred
                                )
                            )
                            else max(0, step.timestamp_seconds)
                        ),
                        audio_url=step_audio_urls[index],
                        is_inferred=(
                            step.is_inferred
                            or (
                                step.step_number in extracted_by_step
                                and extracted_by_step[step.step_number].is_inferred
                            )
                        ),
                        has_estimated_params=(
                            step.has_estimated_params
                            or (
                                step.step_number in extracted_by_step
                                and extracted_by_step[step.step_number].has_estimated_params
                            )
                        ),
                    )
                    for index, step in enumerate(ordered_steps)
                ],
                created_at=datetime.now(timezone.utc).isoformat(),
            )
            self._recipe_repository.save(recipe)
            if self._recipe_version_repository is not None:
                self._recipe_version_repository.ensure_initial_version(recipe)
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
