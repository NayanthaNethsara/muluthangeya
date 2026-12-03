import json
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, Field

from app.db.sqlite import SQLiteDatabase
from app.schemas import LocalizedIngredient, LocalizedStep, RecipeResponse


class RecipeVersion(BaseModel):
    id: str
    recipe_id: str
    version_number: int
    change_label_si: str
    servings: int
    homeowner_note: str | None = None
    ingredients: list[LocalizedIngredient]
    ingredients_spoken_script_si: str
    ingredients_audio_url: str
    steps: list[LocalizedStep]
    applied_changes: list[str] = Field(default_factory=list)
    is_active: bool = True
    created_at: str


def _row_to_version(row: dict[str, Any]) -> RecipeVersion:
    raw_ingredients = json.loads(row["ingredients_json"])
    raw_steps = json.loads(row["steps_json"])
    raw_changes = json.loads(row.get("applied_changes_json") or "[]")
    return RecipeVersion(
        id=row["id"],
        recipe_id=row["recipe_id"],
        version_number=row["version_number"],
        change_label_si=row["change_label_si"],
        servings=row["servings"],
        homeowner_note=row.get("homeowner_note"),
        ingredients=[LocalizedIngredient(**item) for item in raw_ingredients],
        ingredients_spoken_script_si=row["ingredients_spoken_script_si"],
        ingredients_audio_url=row["ingredients_audio_url"],
        steps=[LocalizedStep(**item) for item in raw_steps],
        applied_changes=list(raw_changes),
        is_active=bool(row["is_active"]),
        created_at=row["created_at"],
    )


def apply_version_to_recipe(
    base_recipe: RecipeResponse,
    version: RecipeVersion | None,
) -> RecipeResponse:
    if version is None:
        return base_recipe.model_copy(
            update={
                "current_servings": base_recipe.base_servings,
                "applied_changes": [],
                "is_modified": False,
                "active_version": 1,
            }
        )
    return base_recipe.model_copy(
        update={
            "current_servings": version.servings,
            "homeowner_note": version.homeowner_note,
            "ingredients": version.ingredients,
            "ingredients_spoken_script_si": version.ingredients_spoken_script_si,
            "ingredients_audio_url": version.ingredients_audio_url,
            "steps": version.steps,
            "applied_changes": version.applied_changes,
            "is_modified": version.version_number > 1,
            "active_version": version.version_number,
        }
    )


class RecipeVersionRepository:
    """Stores immutable default (v1) and active revised recipe snapshots."""

    def __init__(self, database: SQLiteDatabase) -> None:
        self._database = database

    def ensure_initial_version(self, recipe: RecipeResponse) -> RecipeVersion:
        existing_v1 = self._database.fetch_one(
            "SELECT * FROM recipe_versions WHERE recipe_id = ? AND version_number = 1",
            (recipe.id,),
        )
        if existing_v1 is not None:
            return _row_to_version(existing_v1)

        has_any_version = self._database.fetch_one(
            "SELECT id FROM recipe_versions WHERE recipe_id = ? LIMIT 1",
            (recipe.id,),
        )
        is_active_flag = 0 if has_any_version is not None else 1
        version_id = uuid4().hex[:12]
        now = recipe.created_at or datetime.now(timezone.utc).isoformat()
        ingredients_json = json.dumps(
            [item.model_dump() for item in recipe.ingredients],
            ensure_ascii=False,
        )
        steps_json = json.dumps(
            [step.model_dump() for step in recipe.steps],
            ensure_ascii=False,
        )
        self._database.execute(
            """
            INSERT INTO recipe_versions (
                id, recipe_id, version_number, change_label_si, servings, homeowner_note,
                ingredients_json, ingredients_spoken_script_si, ingredients_audio_url,
                steps_json, applied_changes_json, is_active, created_at
            )
            VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)
            """,
            (
                version_id,
                recipe.id,
                "මුල් පිටපත",
                recipe.base_servings,
                recipe.homeowner_note,
                ingredients_json,
                recipe.ingredients_spoken_script_si,
                recipe.ingredients_audio_url,
                steps_json,
                is_active_flag,
                now,
            ),
        )
        return RecipeVersion(
            id=version_id,
            recipe_id=recipe.id,
            version_number=1,
            change_label_si="මුල් පිටපත",
            servings=recipe.base_servings,
            homeowner_note=recipe.homeowner_note,
            ingredients=recipe.ingredients,
            ingredients_spoken_script_si=recipe.ingredients_spoken_script_si,
            ingredients_audio_url=recipe.ingredients_audio_url,
            steps=recipe.steps,
            applied_changes=[],
            is_active=bool(is_active_flag),
            created_at=now,
        )

    def get_active_version(self, recipe_id: str) -> RecipeVersion | None:
        row = self._database.fetch_one(
            """
            SELECT * FROM recipe_versions
            WHERE recipe_id = ? AND is_active = 1
            ORDER BY version_number DESC
            LIMIT 1
            """,
            (recipe_id,),
        )
        if row is None:
            row = self._database.fetch_one(
                """
                SELECT * FROM recipe_versions
                WHERE recipe_id = ?
                ORDER BY version_number DESC
                LIMIT 1
                """,
                (recipe_id,),
            )
        return _row_to_version(row) if row is not None else None

    def get_next_version_number(self, recipe_id: str) -> int:
        row = self._database.fetch_one(
            "SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM recipe_versions WHERE recipe_id = ?",
            (recipe_id,),
        )
        return int(row["max_ver"]) + 1 if row is not None else 1

    def create_new_active_version(
        self,
        *,
        recipe_id: str,
        change_label_si: str,
        servings: int,
        homeowner_note: str | None,
        ingredients: list[LocalizedIngredient],
        ingredients_spoken_script_si: str,
        ingredients_audio_url: str,
        steps: list[LocalizedStep],
        applied_changes: list[str],
    ) -> RecipeVersion:
        next_version = self.get_next_version_number(recipe_id)
        version_id = uuid4().hex[:12]
        now = datetime.now(timezone.utc).isoformat()
        ingredients_json = json.dumps(
            [item.model_dump() for item in ingredients],
            ensure_ascii=False,
        )
        steps_json = json.dumps(
            [step.model_dump() for step in steps],
            ensure_ascii=False,
        )
        changes_json = json.dumps(applied_changes, ensure_ascii=False)

        self._database.execute(
            "UPDATE recipe_versions SET is_active = 0 WHERE recipe_id = ?",
            (recipe_id,),
        )
        self._database.execute(
            """
            INSERT INTO recipe_versions (
                id, recipe_id, version_number, change_label_si, servings, homeowner_note,
                ingredients_json, ingredients_spoken_script_si, ingredients_audio_url,
                steps_json, applied_changes_json, is_active, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                version_id,
                recipe_id,
                next_version,
                change_label_si,
                servings,
                homeowner_note,
                ingredients_json,
                ingredients_spoken_script_si,
                ingredients_audio_url,
                steps_json,
                changes_json,
                now,
            ),
        )
        return RecipeVersion(
            id=version_id,
            recipe_id=recipe_id,
            version_number=next_version,
            change_label_si=change_label_si,
            servings=servings,
            homeowner_note=homeowner_note,
            ingredients=ingredients,
            ingredients_spoken_script_si=ingredients_spoken_script_si,
            ingredients_audio_url=ingredients_audio_url,
            steps=steps,
            applied_changes=applied_changes,
            is_active=True,
            created_at=now,
        )

    def reset_to_default(self, recipe_id: str) -> RecipeVersion | None:
        self._database.execute(
            "UPDATE recipe_versions SET is_active = 0 WHERE recipe_id = ?",
            (recipe_id,),
        )
        self._database.execute(
            "UPDATE recipe_versions SET is_active = 1 WHERE recipe_id = ? AND version_number = 1",
            (recipe_id,),
        )
        row = self._database.fetch_one(
            "SELECT * FROM recipe_versions WHERE recipe_id = ? AND version_number = 1",
            (recipe_id,),
        )
        return _row_to_version(row) if row is not None else None

    def delete_by_recipe_id(self, recipe_id: str) -> int:
        return self._database.execute(
            "DELETE FROM recipe_versions WHERE recipe_id = ?",
            (recipe_id,),
        )
