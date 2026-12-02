from typing import Any

from fastapi import Depends, Header, Request

from app.core.config import Settings
from app.services import (
    AssistantService,
    AuthService,
    RecipePipeline,
    RecipeService,
)


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_auth_service(request: Request) -> AuthService:
    return request.app.state.auth_service


def get_recipe_service(request: Request) -> RecipeService:
    return request.app.state.recipe_service


def get_recipe_pipeline(request: Request) -> RecipePipeline:
    return request.app.state.recipe_pipeline


def get_assistant_service(request: Request) -> AssistantService:
    return request.app.state.assistant_service


def get_chef_graph(request: Request) -> Any:
    return request.app.state.chef_graph


def require_sender_auth(
    authorization: str | None = Header(default=None),
    auth_service: AuthService = Depends(get_auth_service),
) -> str:
    return auth_service.require_username(authorization)
