from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.recipe import LocalizedIngredient, LocalizedStep


class UiAction(BaseModel):
    type: Literal[
        "scale_servings",
        "show_video_moment",
        "update_recipe",
        "reset_recipe",
    ]
    target_servings: int | None = None
    ingredients: list[LocalizedIngredient] | None = None
    steps: list[LocalizedStep] | None = None
    ingredients_audio_url: str | None = None
    homeowner_note: str | None = None
    applied_change_label: str | None = None
    applied_changes: list[str] | None = None
    is_modified: bool | None = None
    timestamp_seconds: int | None = None
    label_si: str | None = None
    video_url: str | None = None


class AskResponse(BaseModel):
    answer_text_si: str
    answer_audio_url: str
    answer_text_en: str | None = None
    applied_change_label: str | None = None
    ui_actions: list[UiAction] = Field(default_factory=list)
