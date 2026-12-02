from fastapi import APIRouter, Depends

from app.api.dependencies import get_recipe_service, require_sender_auth
from app.schemas import RecipeResponse
from app.services import RecipeService

router = APIRouter(prefix="/recipes", tags=["recipes"])


@router.get(
    "",
    response_model=list[RecipeResponse],
    dependencies=[Depends(require_sender_auth)],
)
async def read_recent_recipes(
    limit: int = 12,
    recipe_service: RecipeService = Depends(get_recipe_service),
) -> list[RecipeResponse]:
    return recipe_service.list_recent_recipes(limit=limit)


@router.get("/{recipe_id}", response_model=RecipeResponse)
async def read_recipe(
    recipe_id: str,
    recipe_service: RecipeService = Depends(get_recipe_service),
) -> RecipeResponse:
    return recipe_service.get_recipe(recipe_id)


@router.delete(
    "/{recipe_id}",
    status_code=204,
    dependencies=[Depends(require_sender_auth)],
)
async def delete_recipe(
    recipe_id: str,
    recipe_service: RecipeService = Depends(get_recipe_service),
) -> None:
    recipe_service.delete_recipe(recipe_id)
