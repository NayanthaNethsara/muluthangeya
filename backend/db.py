import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

YOUTUBE_VIDEO_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}

IngredientCategory = Literal[
    "protein",
    "liquid",
    "produce",
    "grain",
    "fat",
    "spice",
    "salt",
    "other",
]


class JobStatus(str, Enum):
    PENDING = "PENDING"
    EXTRACTING_VIDEO = "EXTRACTING_VIDEO"
    LOCALIZING_RECIPE = "LOCALIZING_RECIPE"
    GENERATING_AUDIO = "GENERATING_AUDIO"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class CreateJobRequest(BaseModel):
    youtube_url: str = Field(..., min_length=1)
    force_refresh: bool = False


class JobResponse(BaseModel):
    id: str
    youtube_url: str
    status: JobStatus
    recipe_id: str | None = None
    error_message: str | None = None
    created_at: str
    updated_at: str


class LocalizedIngredient(BaseModel):
    id: str
    name_si: str
    original_name_en: str
    quantity: float | None = None
    unit: str
    display_quantity_si: str
    category: IngredientCategory = "other"
    is_estimated: bool = False
    substitution_note_si: str | None = None


class LocalizedStep(BaseModel):
    step_number: int
    written_si: str
    spoken_script_si: str
    timestamp_seconds: int
    audio_url: str


class RecipeResponse(BaseModel):
    id: str
    youtube_url: str
    youtube_video_id: str
    title_en: str
    title_si: str
    base_servings: int
    cooking_method: str
    ingredients: list[LocalizedIngredient]
    ingredients_spoken_script_si: str
    ingredients_audio_url: str
    steps: list[LocalizedStep]
    created_at: str


class UiAction(BaseModel):
    type: Literal["scale_servings", "show_video_moment"]
    target_servings: int | None = None
    ingredients: list[LocalizedIngredient] | None = None
    timestamp_seconds: int | None = None
    label_si: str | None = None
    video_url: str | None = None


class AskResponse(BaseModel):
    answer_text_si: str
    answer_audio_url: str
    ui_actions: list[UiAction] = Field(default_factory=list)


def get_default_db_path() -> str:
    return os.getenv("DATABASE_PATH", "./data/muluthangeya.db")


def get_default_db_target() -> str:
    return os.getenv("DATABASE_URL", "").strip() or get_default_db_path()


def is_postgres_target(db_target: str) -> bool:
    return db_target.startswith(("postgresql://", "postgres://"))


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _resolve_target(db_path: str | None) -> str:
    return db_path or get_default_db_target()


def _execute_query(
    db_path: str | None,
    query: str,
    params: tuple[Any, ...] = (),
    fetch_one: bool = False,
) -> dict[str, Any] | None:
    target = _resolve_target(db_path)
    if is_postgres_target(target):
        pg_query = query.replace("?", "%s")
        with psycopg.connect(target, row_factory=dict_row) as connection:
            with connection.cursor() as cursor:
                cursor.execute(pg_query, params)
                row = cursor.fetchone() if fetch_one else None
            connection.commit()
        return dict(row) if row is not None else None

    Path(target).parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(target, check_same_thread=False) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        cursor = connection.execute(query, params)
        row = cursor.fetchone() if fetch_one else None
        connection.commit()
    return dict(row) if row is not None else None


def _execute_query_all(
    db_path: str | None,
    query: str,
    params: tuple[Any, ...] = (),
) -> list[dict[str, Any]]:
    target = _resolve_target(db_path)
    if is_postgres_target(target):
        pg_query = query.replace("?", "%s")
        with psycopg.connect(target, row_factory=dict_row) as connection:
            with connection.cursor() as cursor:
                cursor.execute(pg_query, params)
                rows = cursor.fetchall()
        return [dict(row) for row in rows]

    Path(target).parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(target, check_same_thread=False) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        rows = connection.execute(query, params).fetchall()
    return [dict(row) for row in rows]


def extract_youtube_video_id(url: str) -> str:
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("Invalid URL scheme. Please enter an https YouTube URL.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError("Please enter a valid YouTube video URL.")

    video_id: str | None = None
    if host == "youtu.be":
        segments = [segment for segment in parsed.path.split("/") if segment]
        video_id = segments[0] if segments else None
    elif parsed.path == "/watch":
        video_id = parse_qs(parsed.query).get("v", [None])[0]
    else:
        segments = [segment for segment in parsed.path.split("/") if segment]
        if len(segments) >= 2 and segments[0] in {"shorts", "embed", "live"}:
            video_id = segments[1]

    if not video_id or not YOUTUBE_VIDEO_ID_PATTERN.match(video_id):
        raise ValueError("Could not find a valid YouTube video ID in that URL.")
    return video_id


def build_youtube_timestamp_url(video_id: str, timestamp_seconds: int) -> str:
    clamped_seconds = max(0, int(timestamp_seconds))
    return f"https://www.youtube.com/watch?v={video_id}&t={clamped_seconds}s"


def init_database(db_path: str | None = None) -> None:
    _execute_query(
        db_path,
        """
        CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY,
            youtube_url TEXT NOT NULL,
            status TEXT NOT NULL,
            recipe_id TEXT,
            error_message TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
    )
    _execute_query(
        db_path,
        """
        CREATE TABLE IF NOT EXISTS recipes (
            id TEXT PRIMARY KEY,
            youtube_url TEXT NOT NULL,
            youtube_video_id TEXT NOT NULL,
            title_en TEXT NOT NULL,
            title_si TEXT NOT NULL,
            base_servings INTEGER NOT NULL,
            cooking_method TEXT NOT NULL,
            ingredients_json TEXT NOT NULL,
            ingredients_spoken_script_si TEXT NOT NULL,
            ingredients_audio_url TEXT NOT NULL,
            steps_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """,
    )
    _execute_query(
        db_path,
        "CREATE INDEX IF NOT EXISTS idx_recipes_youtube_video_id ON recipes (youtube_video_id)",
    )


def create_job(youtube_url: str, db_path: str | None = None) -> JobResponse:
    job_id = uuid4().hex[:12]
    now = _utc_now_iso()
    _execute_query(
        db_path,
        """
        INSERT INTO jobs (id, youtube_url, status, recipe_id, error_message, created_at, updated_at)
        VALUES (?, ?, ?, NULL, NULL, ?, ?)
        """,
        (job_id, youtube_url, JobStatus.PENDING.value, now, now),
    )
    return JobResponse(
        id=job_id,
        youtube_url=youtube_url,
        status=JobStatus.PENDING,
        created_at=now,
        updated_at=now,
    )


def create_completed_job(
    youtube_url: str,
    recipe_id: str,
    db_path: str | None = None,
) -> JobResponse:
    job_id = uuid4().hex[:12]
    now = _utc_now_iso()
    _execute_query(
        db_path,
        """
        INSERT INTO jobs (id, youtube_url, status, recipe_id, error_message, created_at, updated_at)
        VALUES (?, ?, ?, ?, NULL, ?, ?)
        """,
        (job_id, youtube_url, JobStatus.COMPLETED.value, recipe_id, now, now),
    )
    return JobResponse(
        id=job_id,
        youtube_url=youtube_url,
        status=JobStatus.COMPLETED,
        recipe_id=recipe_id,
        created_at=now,
        updated_at=now,
    )


def update_job_status(
    job_id: str,
    status: JobStatus,
    recipe_id: str | None = None,
    error_message: str | None = None,
    db_path: str | None = None,
) -> None:
    now = _utc_now_iso()
    _execute_query(
        db_path,
        """
        UPDATE jobs
        SET status = ?,
            recipe_id = COALESCE(?, recipe_id),
            error_message = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (status.value, recipe_id, error_message, now, job_id),
    )


def get_job(job_id: str, db_path: str | None = None) -> JobResponse | None:
    row = _execute_query(
        db_path,
        "SELECT * FROM jobs WHERE id = ?",
        (job_id,),
        fetch_one=True,
    )
    if row is None:
        return None
    return JobResponse(
        id=row["id"],
        youtube_url=row["youtube_url"],
        status=JobStatus(row["status"]),
        recipe_id=row["recipe_id"],
        error_message=row["error_message"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def save_recipe(recipe: RecipeResponse, db_path: str | None = None) -> None:
    ingredients_json = json.dumps(
        [ingredient.model_dump() for ingredient in recipe.ingredients],
        ensure_ascii=False,
    )
    steps_json = json.dumps(
        [step.model_dump() for step in recipe.steps],
        ensure_ascii=False,
    )
    _execute_query(
        db_path,
        """
        INSERT INTO recipes (
            id, youtube_url, youtube_video_id, title_en, title_si, base_servings,
            cooking_method, ingredients_json, ingredients_spoken_script_si,
            ingredients_audio_url, steps_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET
            youtube_url = EXCLUDED.youtube_url,
            youtube_video_id = EXCLUDED.youtube_video_id,
            title_en = EXCLUDED.title_en,
            title_si = EXCLUDED.title_si,
            base_servings = EXCLUDED.base_servings,
            cooking_method = EXCLUDED.cooking_method,
            ingredients_json = EXCLUDED.ingredients_json,
            ingredients_spoken_script_si = EXCLUDED.ingredients_spoken_script_si,
            ingredients_audio_url = EXCLUDED.ingredients_audio_url,
            steps_json = EXCLUDED.steps_json,
            created_at = EXCLUDED.created_at
        """,
        (
            recipe.id,
            recipe.youtube_url,
            recipe.youtube_video_id,
            recipe.title_en,
            recipe.title_si,
            recipe.base_servings,
            recipe.cooking_method,
            ingredients_json,
            recipe.ingredients_spoken_script_si,
            recipe.ingredients_audio_url,
            steps_json,
            recipe.created_at,
        ),
    )


def _row_to_recipe(row: dict[str, Any]) -> RecipeResponse:
    raw_ingredients: list[dict[str, Any]] = json.loads(row["ingredients_json"])
    raw_steps: list[dict[str, Any]] = json.loads(row["steps_json"])
    return RecipeResponse(
        id=row["id"],
        youtube_url=row["youtube_url"],
        youtube_video_id=row["youtube_video_id"],
        title_en=row["title_en"],
        title_si=row["title_si"],
        base_servings=row["base_servings"],
        cooking_method=row["cooking_method"],
        ingredients=[LocalizedIngredient(**item) for item in raw_ingredients],
        ingredients_spoken_script_si=row["ingredients_spoken_script_si"],
        ingredients_audio_url=row["ingredients_audio_url"],
        steps=[LocalizedStep(**item) for item in raw_steps],
        created_at=row["created_at"],
    )


def get_recipe(recipe_id: str, db_path: str | None = None) -> RecipeResponse | None:
    row = _execute_query(
        db_path,
        "SELECT * FROM recipes WHERE id = ?",
        (recipe_id,),
        fetch_one=True,
    )
    if row is None:
        return None
    return _row_to_recipe(row)


def get_recipe_by_video_id(
    youtube_video_id: str,
    db_path: str | None = None,
) -> RecipeResponse | None:
    row = _execute_query(
        db_path,
        "SELECT * FROM recipes WHERE youtube_video_id = ? ORDER BY created_at DESC LIMIT 1",
        (youtube_video_id,),
        fetch_one=True,
    )
    if row is None:
        return None
    return _row_to_recipe(row)


def list_recipes(
    limit: int = 12,
    db_path: str | None = None,
) -> list[RecipeResponse]:
    clamped_limit = max(1, min(50, int(limit)))
    rows = _execute_query_all(
        db_path,
        "SELECT * FROM recipes ORDER BY created_at DESC LIMIT ?",
        (clamped_limit,),
    )
    return [_row_to_recipe(row) for row in rows]
