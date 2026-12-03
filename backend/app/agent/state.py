from typing import TypedDict


class ChefState(TypedDict, total=False):
    recipe_id: str
    current_step: int
    current_servings: int
    question_text: str | None
    question_audio_bytes: bytes | None
    question_audio_mime_type: str | None
    recipe: dict
    culinary_rules: dict
    chat_history: list[dict[str, str]]
    guardrail_status: str
    guardrail_reason: str | None
    pending_reply_text_si: str
    final_reply_text_si: str
    reply_audio_url: str
    ui_actions: list[dict]
