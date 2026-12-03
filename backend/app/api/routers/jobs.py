from fastapi import APIRouter, BackgroundTasks, Depends

from app.api.dependencies import (
    get_recipe_pipeline,
    get_recipe_service,
    require_sender_auth,
)
from app.schemas import CreateJobRequest, JobResponse
from app.services import RecipePipeline, RecipeService

router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
    dependencies=[Depends(require_sender_auth)],
)


@router.post("", response_model=JobResponse, status_code=202)
async def create_recipe_job(
    payload: CreateJobRequest,
    background_tasks: BackgroundTasks,
    recipe_service: RecipeService = Depends(get_recipe_service),
    recipe_pipeline: RecipePipeline = Depends(get_recipe_pipeline),
) -> JobResponse:
    job, should_run_worker = recipe_service.submit_youtube_url(
        payload.youtube_url,
        force_refresh=payload.force_refresh,
        homeowner_note=payload.homeowner_note,
    )
    if should_run_worker:
        background_tasks.add_task(
            recipe_pipeline.process_job,
            job.id,
            job.youtube_url,
            homeowner_note=payload.homeowner_note,
        )
    return job


@router.get("/{job_id}", response_model=JobResponse)
async def read_job(
    job_id: str,
    recipe_service: RecipeService = Depends(get_recipe_service),
) -> JobResponse:
    return recipe_service.get_job(job_id)
