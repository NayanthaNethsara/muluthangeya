import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from db import (
    AskResponse,
    CreateJobRequest,
    JobResponse,
    RecipeResponse,
    UiAction,
    create_job,
    extract_youtube_video_id,
    get_default_db_path,
    get_job,
    get_recipe,
    init_database,
)
from graph.agent import build_chef_graph, open_checkpointer
from storage import get_local_audio_dir
from worker import process_recipe_job


def _get_allowed_origins() -> list[str]:
    raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000")
    return [origin.strip() for origin in raw_origins.split(",") if origin.strip()]


def create_app(
    db_path: str | None = None,
    checkpoint_db_path: str | None = None,
    genai_client: Any | None = None,
) -> FastAPI:
    resolved_db_path = db_path or get_default_db_path()
    resolved_checkpoint_path = checkpoint_db_path or os.getenv(
        "CHECKPOINT_DB_PATH",
        "./data/checkpoints.db",
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        init_database(resolved_db_path)
        local_audio_dir = get_local_audio_dir()
        local_audio_dir.mkdir(parents=True, exist_ok=True)
        async with open_checkpointer(resolved_checkpoint_path) as checkpointer:
            application.state.chef_graph = build_chef_graph(
                checkpointer=checkpointer,
                db_path=resolved_db_path,
                client=genai_client,
            )
            yield

    application = FastAPI(title="Muluthangeya API", lifespan=lifespan)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=_get_allowed_origins(),
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    if not os.getenv("S3_BUCKET_NAME", "").strip():
        local_audio_dir = get_local_audio_dir()
        local_audio_dir.mkdir(parents=True, exist_ok=True)
        application.mount(
            "/audio",
            StaticFiles(directory=str(local_audio_dir), check_dir=False),
            name="audio",
        )

    @application.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @application.post("/jobs", response_model=JobResponse, status_code=202)
    async def create_recipe_job(
        payload: CreateJobRequest,
        background_tasks: BackgroundTasks,
    ) -> JobResponse:
        try:
            extract_youtube_video_id(payload.youtube_url)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        job = create_job(payload.youtube_url.strip(), db_path=resolved_db_path)
        background_tasks.add_task(
            process_recipe_job,
            job.id,
            job.youtube_url,
            resolved_db_path,
            genai_client,
        )
        return job

    @application.get("/jobs/{job_id}", response_model=JobResponse)
    async def read_job(job_id: str) -> JobResponse:
        job = get_job(job_id, db_path=resolved_db_path)
        if job is None:
            raise HTTPException(status_code=404, detail="Job not found.")
        return job

    @application.get("/recipes/{recipe_id}", response_model=RecipeResponse)
    async def read_recipe(recipe_id: str) -> RecipeResponse:
        recipe = get_recipe(recipe_id, db_path=resolved_db_path)
        if recipe is None:
            raise HTTPException(status_code=404, detail="Recipe not found.")
        return recipe

    @application.post("/ask", response_model=AskResponse)
    async def ask_kitchen_assistant(
        recipe_id: str = Form(...),
        current_step: int = Form(0),
        current_servings: int | None = Form(None),
        question_text: str | None = Form(None),
        audio: UploadFile | None = File(None),
    ) -> AskResponse:
        recipe = get_recipe(recipe_id, db_path=resolved_db_path)
        if recipe is None:
            raise HTTPException(status_code=404, detail="Recipe not found.")

        audio_bytes: bytes | None = None
        audio_mime_type: str | None = None
        if audio is not None:
            audio_bytes = await audio.read()
            audio_mime_type = audio.content_type or "audio/webm"
            if not audio_bytes:
                audio_bytes = None

        cleaned_question = (question_text or "").strip() or None
        if not cleaned_question and not audio_bytes:
            raise HTTPException(
                status_code=400,
                detail="Please provide a voice recording or text question.",
            )

        input_state: dict[str, Any] = {
            "recipe_id": recipe_id,
            "current_step": current_step,
            "question_text": cleaned_question,
            "question_audio_bytes": audio_bytes,
            "question_audio_mime_type": audio_mime_type,
        }
        if current_servings is not None:
            input_state["current_servings"] = current_servings

        result = await application.state.chef_graph.ainvoke(
            input_state,
            config={"configurable": {"thread_id": recipe_id}},
        )
        ui_actions = [UiAction(**action) for action in result.get("ui_actions", [])]
        return AskResponse(
            answer_text_si=result["final_reply_text_si"],
            answer_audio_url=result["reply_audio_url"],
            ui_actions=ui_actions,
        )

    return application


app = create_app()
