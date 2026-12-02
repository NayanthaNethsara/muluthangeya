from fastapi import FastAPI

from app.api.routers.assistant import router as assistant_router
from app.api.routers.auth import router as auth_router
from app.api.routers.health import router as health_router
from app.api.routers.jobs import router as jobs_router
from app.api.routers.recipes import router as recipes_router


def register_routers(application: FastAPI) -> None:
    application.include_router(health_router)
    application.include_router(auth_router)
    application.include_router(jobs_router)
    application.include_router(recipes_router)
    application.include_router(assistant_router)
