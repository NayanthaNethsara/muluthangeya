from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.agent import build_chef_graph, open_checkpointer
from app.api.routers import register_routers
from app.core.config import Settings, load_settings
from app.db import SQLiteDatabase
from app.middleware import (
    RequestContextMiddleware,
    SecurityAndRateLimitMiddleware,
    register_cors_middleware,
    register_exception_handlers,
)
from app.repositories import (
    JobRepository,
    RecipeRepository,
    RecipeVersionRepository,
)
from app.services import (
    AssistantService,
    AuthService,
    RecipePipeline,
    RecipeService,
    SpeechService,
    StorageService,
)


def create_app(
    settings: Settings | None = None,
    genai_client: Any | None = None,
) -> FastAPI:
    resolved_settings = settings or load_settings()

    database = SQLiteDatabase(resolved_settings.database_path)
    job_repository = JobRepository(database)
    recipe_repository = RecipeRepository(database)
    recipe_version_repository = RecipeVersionRepository(database)

    auth_service = AuthService(resolved_settings)
    storage_service = StorageService(resolved_settings)
    speech_service = SpeechService(
        resolved_settings,
        storage_service,
        genai_client=genai_client,
    )
    recipe_pipeline = RecipePipeline(
        settings=resolved_settings,
        job_repository=job_repository,
        recipe_repository=recipe_repository,
        speech_service=speech_service,
        recipe_version_repository=recipe_version_repository,
        genai_client=genai_client,
    )
    recipe_service = RecipeService(
        job_repository=job_repository,
        recipe_repository=recipe_repository,
        storage_service=storage_service,
        recipe_version_repository=recipe_version_repository,
        checkpoint_db_path=resolved_settings.checkpoint_db_path,
    )
    assistant_service = AssistantService(
        recipe_repository=recipe_repository,
        settings=resolved_settings,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        database.initialize()
        job_repository.fail_interrupted_jobs()
        storage_service.ensure_local_audio_dir()
        async with open_checkpointer(resolved_settings.checkpoint_db_path) as checkpointer:
            application.state.chef_graph = build_chef_graph(
                checkpointer=checkpointer,
                recipe_repository=recipe_repository,
                speech_service=speech_service,
                settings=resolved_settings,
                recipe_version_repository=recipe_version_repository,
                genai_client=genai_client,
            )
            yield

    application = FastAPI(
        title="Muluthangeya API",
        lifespan=lifespan,
        docs_url="/docs" if resolved_settings.enable_api_docs else None,
        redoc_url="/redoc" if resolved_settings.enable_api_docs else None,
        openapi_url="/openapi.json" if resolved_settings.enable_api_docs else None,
    )
    application.state.settings = resolved_settings
    application.state.auth_service = auth_service
    application.state.recipe_service = recipe_service
    application.state.recipe_pipeline = recipe_pipeline
    application.state.assistant_service = assistant_service

    # CORSMiddleware is added last so it wraps outermost and adds CORS headers to errors too.
    application.add_middleware(
        SecurityAndRateLimitMiddleware,
        settings=resolved_settings,
        auth_service=auth_service,
    )
    application.add_middleware(RequestContextMiddleware)
    register_cors_middleware(application, resolved_settings)
    register_exception_handlers(application)

    if not resolved_settings.s3_bucket_name:
        storage_service.ensure_local_audio_dir()
        application.mount(
            "/audio",
            StaticFiles(
                directory=str(resolved_settings.local_audio_dir),
                check_dir=False,
            ),
            name="audio",
        )

    register_routers(application)
    return application


app = create_app()
