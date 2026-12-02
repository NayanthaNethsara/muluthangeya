from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.recipe import LocalizedIngredient


class UiAction(BaseModel):
    type: Literal["scale_servings", "show_video_moment"]
    target_servings: int | None = None
    ingredients: list[LocalizedIngredient] | None = None
    timestamp_seconds: int | None = None
    label_si: str | None = None
    video_url: str | None = None


class AskResponse(BaseModel):
    answer_text_si: str
    answer_audio_url: str
    ui_actions: list[UiAction] = Field(default_factory=list)
