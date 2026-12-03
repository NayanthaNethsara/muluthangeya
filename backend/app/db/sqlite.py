import secrets
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any


CHECKPOINT_TABLES = ("checkpoints", "writes", "checkpoint_blobs", "checkpoint_writes")


def clear_thread_checkpoints(checkpoint_db_path: str, thread_id: str) -> None:
    db_path = Path(checkpoint_db_path)
    if not db_path.is_file():
        return
    with sqlite3.connect(db_path, timeout=5.0) as connection:
        existing_tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            ).fetchall()
        }
        for table_name in CHECKPOINT_TABLES:
            if table_name in existing_tables:
                connection.execute(
                    f"DELETE FROM {table_name} WHERE thread_id = ?",
                    (thread_id,),
                )
        connection.commit()


def _ensure_column(
    connection: sqlite3.Connection,
    table_name: str,
    column_name: str,
    column_definition: str,
) -> None:
    existing_columns = {
        row["name"]
        for row in connection.execute(f"PRAGMA table_info({table_name})").fetchall()
    }
    if column_name not in existing_columns:
        connection.execute(
            f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_definition}"
        )


class SQLiteDatabase:
    """Manages SQLite connections with WAL mode and initialized schema."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.db_path, check_same_thread=False)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA busy_timeout=5000")
            connection.execute("PRAGMA foreign_keys=ON")
            yield connection
            connection.commit()
        finally:
            connection.close()

    def initialize(self) -> None:
        with self._connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    youtube_url TEXT NOT NULL,
                    status TEXT NOT NULL,
                    recipe_id TEXT,
                    homeowner_note TEXT,
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            _ensure_column(connection, "jobs", "homeowner_note", "TEXT")

            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS recipes (
                    id TEXT PRIMARY KEY,
                    share_token TEXT NOT NULL DEFAULT '',
                    youtube_url TEXT NOT NULL,
                    youtube_video_id TEXT NOT NULL,
                    title_en TEXT NOT NULL,
                    title_si TEXT NOT NULL,
                    base_servings INTEGER NOT NULL,
                    cooking_method TEXT NOT NULL,
                    channel_name TEXT,
                    summary_si TEXT,
                    homeowner_note TEXT,
                    ingredients_json TEXT NOT NULL,
                    ingredients_spoken_script_si TEXT NOT NULL,
                    ingredients_audio_url TEXT NOT NULL,
                    steps_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            _ensure_column(connection, "recipes", "share_token", "TEXT NOT NULL DEFAULT ''")
            _ensure_column(connection, "recipes", "channel_name", "TEXT")
            _ensure_column(connection, "recipes", "summary_si", "TEXT")
            _ensure_column(connection, "recipes", "homeowner_note", "TEXT")

            missing_token_rows = connection.execute(
                "SELECT id FROM recipes WHERE share_token IS NULL OR share_token = ''"
            ).fetchall()
            for row in missing_token_rows:
                connection.execute(
                    "UPDATE recipes SET share_token = ? WHERE id = ?",
                    (secrets.token_urlsafe(24), row["id"]),
                )

            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_recipes_youtube_video_id ON recipes (youtube_video_id)"
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS recipe_versions (
                    id TEXT PRIMARY KEY,
                    recipe_id TEXT NOT NULL,
                    version_number INTEGER NOT NULL,
                    change_label_si TEXT NOT NULL,
                    servings INTEGER NOT NULL,
                    homeowner_note TEXT,
                    ingredients_json TEXT NOT NULL,
                    ingredients_spoken_script_si TEXT NOT NULL,
                    ingredients_audio_url TEXT NOT NULL,
                    steps_json TEXT NOT NULL,
                    applied_changes_json TEXT NOT NULL DEFAULT '[]',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    UNIQUE (recipe_id, version_number),
                    FOREIGN KEY (recipe_id) REFERENCES recipes (id) ON DELETE CASCADE
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_recipe_versions_recipe_id ON recipe_versions (recipe_id)"
            )

    def execute(self, query: str, params: tuple[Any, ...] = ()) -> int:
        with self._connect() as connection:
            cursor = connection.execute(query, params)
            return cursor.rowcount

    def fetch_one(
        self,
        query: str,
        params: tuple[Any, ...] = (),
    ) -> dict[str, Any] | None:
        with self._connect() as connection:
            row = connection.execute(query, params).fetchone()
            return dict(row) if row is not None else None

    def fetch_all(
        self,
        query: str,
        params: tuple[Any, ...] = (),
    ) -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(query, params).fetchall()
            return [dict(row) for row in rows]
