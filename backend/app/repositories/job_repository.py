from datetime import datetime, timezone
from uuid import uuid4

from app.db.sqlite import SQLiteDatabase
from app.schemas import JobResponse, JobStatus


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class JobRepository:
    """Data access layer for recipe conversion jobs."""

    def __init__(self, database: SQLiteDatabase) -> None:
        self._database = database

    def create(
        self,
        youtube_url: str,
        homeowner_note: str | None = None,
    ) -> JobResponse:
        job_id = uuid4().hex[:12]
        now = _utc_now_iso()
        cleaned_note = (homeowner_note or "").strip() or None
        self._database.execute(
            """
            INSERT INTO jobs (id, youtube_url, status, recipe_id, homeowner_note, error_message, created_at, updated_at)
            VALUES (?, ?, ?, NULL, ?, NULL, ?, ?)
            """,
            (job_id, youtube_url, JobStatus.PENDING.value, cleaned_note, now, now),
        )
        return JobResponse(
            id=job_id,
            youtube_url=youtube_url,
            status=JobStatus.PENDING,
            homeowner_note=cleaned_note,
            created_at=now,
            updated_at=now,
        )

    def create_completed(
        self,
        youtube_url: str,
        recipe_id: str,
        share_token: str | None = None,
        homeowner_note: str | None = None,
    ) -> JobResponse:
        job_id = uuid4().hex[:12]
        now = _utc_now_iso()
        cleaned_note = (homeowner_note or "").strip() or None
        self._database.execute(
            """
            INSERT INTO jobs (id, youtube_url, status, recipe_id, homeowner_note, error_message, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
            """,
            (job_id, youtube_url, JobStatus.COMPLETED.value, recipe_id, cleaned_note, now, now),
        )
        return JobResponse(
            id=job_id,
            youtube_url=youtube_url,
            status=JobStatus.COMPLETED,
            recipe_id=recipe_id,
            share_token=share_token,
            homeowner_note=cleaned_note,
            created_at=now,
            updated_at=now,
        )

    def update_status(
        self,
        job_id: str,
        status: JobStatus,
        recipe_id: str | None = None,
        error_message: str | None = None,
    ) -> None:
        now = _utc_now_iso()
        self._database.execute(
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

    def fail_interrupted_jobs(self) -> int:
        now = _utc_now_iso()
        in_progress_statuses = (
            JobStatus.PENDING.value,
            JobStatus.EXTRACTING_VIDEO.value,
            JobStatus.LOCALIZING_RECIPE.value,
            JobStatus.GENERATING_AUDIO.value,
        )
        placeholders = ", ".join("?" for _ in in_progress_statuses)
        return self._database.execute(
            f"""
            UPDATE jobs
            SET status = ?,
                error_message = ?,
                updated_at = ?
            WHERE status IN ({placeholders})
            """,
            (
                JobStatus.FAILED.value,
                "Server restarted while processing this video. Please submit the link again.",
                now,
                *in_progress_statuses,
            ),
        )

    def get_by_id(self, job_id: str) -> JobResponse | None:
        row = self._database.fetch_one(
            """
            SELECT jobs.*, recipes.share_token AS share_token
            FROM jobs
            LEFT JOIN recipes ON jobs.recipe_id = recipes.id
            WHERE jobs.id = ?
            """,
            (job_id,),
        )
        if row is None:
            return None
        return JobResponse(
            id=row["id"],
            youtube_url=row["youtube_url"],
            status=JobStatus(row["status"]),
            recipe_id=row["recipe_id"],
            share_token=row["share_token"],
            homeowner_note=row.get("homeowner_note"),
            error_message=row["error_message"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )
