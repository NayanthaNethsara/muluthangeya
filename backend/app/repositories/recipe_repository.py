import json
from typing import Any

from app.db.sqlite import SQLiteDatabase
from app.schemas import (
    LocalizedIngredient,
    LocalizedStep,
    RecipeResponse,
    generate_share_token,
)


def _row_to_recipe(row: dict[str, Any]) -> RecipeResponse:
    raw_ingredients: list[dict[str, Any]] = json.loads(row["ingredients_json"])
    raw_steps: list[dict[str, Any]] = json.loads(row["steps_json"])
    stored_token = row.get("share_token") or generate_share_token()
    base_servings = row["base_servings"]
    return RecipeResponse(
        id=row["id"],
        share_token=stored_token,
        youtube_url=row["youtube_url"],
        youtube_video_id=row["youtube_video_id"],
        title_en=row["title_en"],
        title_si=row["title_si"],
        base_servings=base_servings,
        current_servings=base_servings,
        cooking_method=row["cooking_method"],
        channel_name=row.get("channel_name"),
        summary_si=row.get("summary_si"),
        homeowner_note=row.get("homeowner_note"),
        ingredients=[LocalizedIngredient(**item) for item in raw_ingredients],
        ingredients_spoken_script_si=row["ingredients_spoken_script_si"],
        ingredients_audio_url=row["ingredients_audio_url"],
        steps=[LocalizedStep(**item) for item in raw_steps],
        created_at=row["created_at"],
    )


class RecipeRepository:
    """Data access layer for localized Sinhala recipes."""

    def __init__(self, database: SQLiteDatabase) -> None:
        self._database = database

    def save(self, recipe: RecipeResponse) -> None:
        ingredients_json = json.dumps(
            [ingredient.model_dump() for ingredient in recipe.ingredients],
            ensure_ascii=False,
        )
        steps_json = json.dumps(
            [step.model_dump() for step in recipe.steps],
            ensure_ascii=False,
        )
        self._database.execute(
            """
            INSERT INTO recipes (
                id, share_token, youtube_url, youtube_video_id, title_en, title_si, base_servings,
                cooking_method, channel_name, summary_si, homeowner_note,
                ingredients_json, ingredients_spoken_script_si,
                ingredients_audio_url, steps_json, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET
                share_token = EXCLUDED.share_token,
                youtube_url = EXCLUDED.youtube_url,
                youtube_video_id = EXCLUDED.youtube_video_id,
                title_en = EXCLUDED.title_en,
                title_si = EXCLUDED.title_si,
                base_servings = EXCLUDED.base_servings,
                cooking_method = EXCLUDED.cooking_method,
                channel_name = EXCLUDED.channel_name,
                summary_si = EXCLUDED.summary_si,
                homeowner_note = EXCLUDED.homeowner_note,
                ingredients_json = EXCLUDED.ingredients_json,
                ingredients_spoken_script_si = EXCLUDED.ingredients_spoken_script_si,
                ingredients_audio_url = EXCLUDED.ingredients_audio_url,
                steps_json = EXCLUDED.steps_json,
                created_at = EXCLUDED.created_at
            """,
            (
                recipe.id,
                recipe.share_token,
                recipe.youtube_url,
                recipe.youtube_video_id,
                recipe.title_en,
                recipe.title_si,
                recipe.base_servings,
                recipe.cooking_method,
                recipe.channel_name,
                recipe.summary_si,
                recipe.homeowner_note,
                ingredients_json,
                recipe.ingredients_spoken_script_si,
                recipe.ingredients_audio_url,
                steps_json,
                recipe.created_at,
            ),
        )

    def get_by_id(self, recipe_id: str) -> RecipeResponse | None:
        row = self._database.fetch_one(
            "SELECT * FROM recipes WHERE id = ?",
            (recipe_id,),
        )
        if row is None:
            return None
        return _row_to_recipe(row)

    def get_by_video_id(self, youtube_video_id: str) -> RecipeResponse | None:
        row = self._database.fetch_one(
            "SELECT * FROM recipes WHERE youtube_video_id = ? ORDER BY created_at DESC LIMIT 1",
            (youtube_video_id,),
        )
        if row is None:
            return None
        return _row_to_recipe(row)

    def list_recent(self, limit: int = 12) -> list[RecipeResponse]:
        clamped_limit = max(1, min(50, int(limit)))
        rows = self._database.fetch_all(
            "SELECT * FROM recipes ORDER BY created_at DESC LIMIT ?",
            (clamped_limit,),
        )
        return [_row_to_recipe(row) for row in rows]

    def delete_by_id(self, recipe_id: str) -> bool:
        deleted_rows = self._database.execute(
            "DELETE FROM recipes WHERE id = ?",
            (recipe_id,),
        )
        return deleted_rows > 0
