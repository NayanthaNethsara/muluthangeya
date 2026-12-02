from typing import Any

from app.core.config import Settings
from app.core.exceptions import BadRequestError, NotFoundError, PayloadTooLargeError
from app.repositories import RecipeRepository
from app.schemas import AskResponse, UiAction


class AssistantService:
    """Coordinates voice/text kitchen Q&A queries against the LangGraph chef assistant."""

    def __init__(
        self,
        recipe_repository: RecipeRepository,
        settings: Settings,
    ) -> None:
        self._recipe_repository = recipe_repository
        self._settings = settings

    async def ask(
        self,
        chef_graph: Any,
        recipe_id: str,
        current_step: int,
        current_servings: int | None,
        question_text: str | None,
        audio_bytes: bytes | None,
        audio_mime_type: str | None,
    ) -> AskResponse:
        recipe = self._recipe_repository.get_by_id(recipe_id)
        if recipe is None:
            raise NotFoundError("Recipe not found.")

        if audio_bytes is not None and len(audio_bytes) > self._settings.max_ask_audio_bytes:
            raise PayloadTooLargeError(
                "Voice recording is too large. Please keep questions under 10 MB."
            )

        normalized_audio = audio_bytes if audio_bytes else None
        cleaned_question = (question_text or "").strip() or None
        if not cleaned_question and not normalized_audio:
            raise BadRequestError("Please provide a voice recording or text question.")

        input_state: dict[str, Any] = {
            "recipe_id": recipe_id,
            "current_step": current_step,
            "question_text": cleaned_question,
            "question_audio_bytes": normalized_audio,
            "question_audio_mime_type": audio_mime_type,
        }
        if current_servings is not None:
            input_state["current_servings"] = current_servings

        result = await chef_graph.ainvoke(
            input_state,
            config={"configurable": {"thread_id": recipe_id}},
        )
        ui_actions = [UiAction(**action) for action in result.get("ui_actions", [])]
        return AskResponse(
            answer_text_si=result["final_reply_text_si"],
            answer_audio_url=result["reply_audio_url"],
            ui_actions=ui_actions,
        )
