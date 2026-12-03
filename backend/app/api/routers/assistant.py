from typing import Any

from fastapi import APIRouter, Depends, File, Form, Header, UploadFile

from app.agent import normalize_audio_mime_type
from app.api.dependencies import (
    get_assistant_service,
    get_chef_graph,
    get_settings,
)
from app.core.config import Settings
from app.schemas import AskResponse
from app.services import AssistantService

router = APIRouter(tags=["assistant"])


@router.post("/ask", response_model=AskResponse)
async def ask_kitchen_assistant(
    recipe_id: str = Form(...),
    current_step: int = Form(0),
    current_servings: int | None = Form(None),
    question_text: str | None = Form(None),
    share_token: str | None = Form(None),
    x_share_token: str | None = Header(default=None, alias="X-Share-Token"),
    audio: UploadFile | None = File(None),
    assistant_service: AssistantService = Depends(get_assistant_service),
    chef_graph: Any = Depends(get_chef_graph),
    settings: Settings = Depends(get_settings),
) -> AskResponse:
    audio_bytes: bytes | None = None
    audio_mime_type: str | None = None
    if audio is not None:
        audio_bytes = await audio.read(settings.max_ask_audio_bytes + 1)
        audio_mime_type = normalize_audio_mime_type(audio.content_type)

    return await assistant_service.ask(
        chef_graph=chef_graph,
        recipe_id=recipe_id,
        current_step=current_step,
        current_servings=current_servings,
        question_text=question_text,
        audio_bytes=audio_bytes,
        audio_mime_type=audio_mime_type,
        share_token=x_share_token or share_token,
    )
