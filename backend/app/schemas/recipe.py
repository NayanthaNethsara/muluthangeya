import secrets
from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field


def generate_share_token() -> str:
    return secrets.token_urlsafe(24)


IngredientCategory = Literal[
    "protein",
    "liquid",
    "produce",
    "grain",
    "fat",
    "spice",
    "salt",
    "other",
]


class JobStatus(str, Enum):
    PENDING = "PENDING"
    EXTRACTING_VIDEO = "EXTRACTING_VIDEO"
    LOCALIZING_RECIPE = "LOCALIZING_RECIPE"
    GENERATING_AUDIO = "GENERATING_AUDIO"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class CreateJobRequest(BaseModel):
    youtube_url: str = Field(..., min_length=1)
    force_refresh: bool = False
    homeowner_note: str | None = None


class JobResponse(BaseModel):
    id: str
    youtube_url: str
    status: JobStatus
    recipe_id: str | None = None
    share_token: str | None = None
    homeowner_note: str | None = None
    error_message: str | None = None
    created_at: str
    updated_at: str


class LocalizedIngredient(BaseModel):
    id: str
    name_si: str
    original_name_en: str
    quantity: float | None = None
    unit: str
    display_quantity_si: str
    category: IngredientCategory = "other"
    is_estimated: bool = False
    substitution_note_si: str | None = None


class LocalizedStep(BaseModel):
    step_number: int
    written_si: str
    spoken_script_si: str
    timestamp_seconds: int
    audio_url: str
    stage_label_si: str | None = None
    written_en: str | None = None
    is_inferred: bool = False
    has_estimated_params: bool = False


class RecipeResponse(BaseModel):
    id: str
    share_token: str = Field(default_factory=generate_share_token)
    youtube_url: str
    youtube_video_id: str
    title_en: str
    title_si: str
    base_servings: int
    cooking_method: str
    ingredients: list[LocalizedIngredient]
    ingredients_spoken_script_si: str
    ingredients_audio_url: str
    steps: list[LocalizedStep]
    created_at: str
    channel_name: str | None = None
    summary_si: str | None = None
    homeowner_note: str | None = None
    current_servings: int | None = None
    applied_changes: list[str] = Field(default_factory=list)
    is_modified: bool = False
    active_version: int = 1
