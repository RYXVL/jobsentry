"""Endpoints for the application tracker. The logic lives in
services.applications."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ...config import Settings
from ...services import applications as tracker
from ..dependencies import get_settings
from ..schemas import (
    ApplicationDeletedOut,
    ApplicationIn,
    ApplicationOut,
    ApplicationPatch,
    ApplicationsClearedOut,
    ApplicationsOut,
    ErrorOut,
    StageOut,
)

router = APIRouter(prefix="/applications", tags=["applications"])

ERRORS = {
    404: {"model": ErrorOut, "description": "No tracked job with that ID"},
    409: {"model": ErrorOut, "description": "That URL is already tracked"},
    422: {"model": ErrorOut, "description": "The fields aren't valid"},
}

@router.get("", response_model=ApplicationsOut, summary="Every tracked job, and the stages")
def list_applications(settings: Settings = Depends(get_settings)) -> ApplicationsOut:
    return ApplicationsOut(
        stages=[StageOut(**vars(stage)) for stage in tracker.STAGES],
        applications=[ApplicationOut(**item) for item in tracker.list_applications(settings)],
    )

@router.post("", response_model=ApplicationOut, status_code=201, responses=ERRORS,
             summary="Track a job")
def add_application(body: ApplicationIn, settings: Settings = Depends(get_settings)) -> ApplicationOut:
    return ApplicationOut(**tracker.add_application(settings, body.model_dump()))

@router.patch("/{app_id}", response_model=ApplicationOut, responses=ERRORS,
              summary="Edit a tracked job or move it to another stage")
def update_application(
    app_id: str, body: ApplicationPatch, settings: Settings = Depends(get_settings)
) -> ApplicationOut:
    """Only the fields sent are changed."""
    changes = body.model_dump(exclude_unset=True)
    return ApplicationOut(**tracker.update_application(settings, app_id, changes))

@router.delete("/{app_id}", response_model=ApplicationDeletedOut, responses=ERRORS,
               summary="Delete a tracked job")
def delete_application(app_id: str, settings: Settings = Depends(get_settings)) -> ApplicationDeletedOut:
    tracker.delete_application(settings, app_id)
    return ApplicationDeletedOut(id=app_id)

@router.delete("", response_model=ApplicationsClearedOut, summary="Delete every tracked job")
def clear_applications(settings: Settings = Depends(get_settings)) -> ApplicationsClearedOut:
    return ApplicationsClearedOut(deleted=tracker.clear_applications(settings))