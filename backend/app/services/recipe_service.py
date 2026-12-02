from app.core.exceptions import NotFoundError, ValidationError
from app.repositories import JobRepository, RecipeRepository
from app.schemas import JobResponse, RecipeResponse, extract_youtube_video_id
from app.services.storage_service import StorageService


class RecipeService:
    """Application service coordinating recipe jobs, caching, and lifecycle."""

    def __init__(
        self,
        job_repository: JobRepository,
        recipe_repository: RecipeRepository,
        storage_service: StorageService,
    ) -> None:
        self._job_repository = job_repository
        self._recipe_repository = recipe_repository
        self._storage_service = storage_service

    def submit_youtube_url(
        self,
        youtube_url: str,
        force_refresh: bool = False,
    ) -> tuple[JobResponse, bool]:
        try:
            video_id = extract_youtube_video_id(youtube_url)
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

        cleaned_url = youtube_url.strip()
        if not force_refresh:
            cached_recipe = self._recipe_repository.get_by_video_id(video_id)
            if cached_recipe is not None:
                completed_job = self._job_repository.create_completed(
                    cleaned_url,
                    cached_recipe.id,
                )
                return completed_job, False
        pending_job = self._job_repository.create(cleaned_url)
        return pending_job, True

    def get_job(self, job_id: str) -> JobResponse:
        job = self._job_repository.get_by_id(job_id)
        if job is None:
            raise NotFoundError("Job not found.")
        return job

    def get_recipe(self, recipe_id: str) -> RecipeResponse:
        recipe = self._recipe_repository.get_by_id(recipe_id)
        if recipe is None:
            raise NotFoundError("Recipe not found.")
        return recipe

    def list_recent_recipes(self, limit: int = 12) -> list[RecipeResponse]:
        return self._recipe_repository.list_recent(limit=limit)

    def delete_recipe(self, recipe_id: str) -> None:
        if not self._recipe_repository.delete_by_id(recipe_id):
            raise NotFoundError("Recipe not found.")
        self._storage_service.delete_local_recipe_audio(recipe_id)
