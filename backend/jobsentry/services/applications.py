"""The application tracker: jobs you're applying to, by stage.

Stored in data/applications.json, which "Clear saved jobs" and deleting a
source never touch. Writes are atomic and serialised by one lock.

Stages, in board order: Saved, Applied, Assessment, Interviewing, Offer,
Rejected; plus Withdrawn and No response, shown only with the archive.
Every stage change is recorded in the application's history, and reaching
a stage from Applied onwards sets the applied date (today, in
Settings.timezone) if it isn't set yet.

A URL can only be tracked once: adding (or editing to) a URL that's already
tracked raises AlreadyTrackedError. URLs are compared without case in the
scheme and host, a trailing slash, or a #fragment.
"""

from __future__ import annotations

import logging
import re
import threading
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from ..config import Settings
from ..core.exceptions import JobsentryError
from ..sources import available_sources
from ..storage.json_store import JsonJobStore
from .today_jobs import local_today

log = logging.getLogger(__name__)

APPLICATIONS_FILE = "applications.json"

@dataclass(frozen=True)
class Stage:
    key: str
    label: str
    archived: bool  # shown only when the board's archive is open

#: In board order.
STAGES = (
    Stage("saved", "Saved", False),
    Stage("applied", "Applied", False),
    Stage("assessment", "Assessment", False),
    Stage("interviewing", "Interviewing", False),
    Stage("offer", "Offer", False),
    Stage("rejected", "Rejected", False),
    Stage("withdrawn", "Withdrawn", True),
    Stage("no_response", "No response", True),
)
STAGE_KEYS = frozenset(stage.key for stage in STAGES)
#: Reaching one of these means you applied, so the applied date is filled in.
APPLIED_STAGES = STAGE_KEYS - {"saved", "withdrawn"}

MAX_TEXT = 300
MAX_URL = 2000
_URL = re.compile(r"^https?://[^\s/]+\S*$", re.IGNORECASE)

class ApplicationNotFoundError(JobsentryError):
    """No tracked job with that ID (shown as a 404)."""

class AlreadyTrackedError(JobsentryError):
    """That URL is already tracked (shown as a 409)."""

class ApplicationInputError(JobsentryError):
    """A tracked job's fields aren't valid (shown as a 422)."""

_lock = threading.Lock()

# Reading ----------------------------------------------------------------------

def list_applications(settings: Settings) -> list[dict[str, Any]]:
    """Every tracked job, most recently changed first."""
    with _lock:
        items = _load(settings)
    return sorted(items, key=lambda item: item.get("updated_at", ""), reverse=True)

# Changing ---------------------------------------------------------------------

def add_application(settings: Settings, fields: dict[str, Any]) -> dict[str, Any]:
    """Track a new job. `company` and `title` are required; `stage`
    defaults to Saved."""
    clean = _clean(fields, partial=False)
    now = _now()
    stage = clean.get("stage") or "saved"
    applied_on = clean.get("applied_on")
    if applied_on is None and stage in APPLIED_STAGES:
        applied_on = local_today(settings.timezone).isoformat()
    item = {
        "id": uuid.uuid4().hex,
        "company": clean["company"],
        "source": clean.get("source"),
        "title": clean["title"],
        "url": clean.get("url"),
        "stage": stage,
        "applied_on": applied_on,
        "job_source": clean.get("job_source"),
        "job_id": clean.get("job_id"),
        "history": [{"stage": stage, "at": now}],
        "created_at": now,
        "updated_at": now,
    }
    with _lock:
        items = _load(settings)
        _ensure_not_tracked(items, item["url"], exclude_id=None)
        items.append(item)
        _save(settings, items)
    return item

def update_application(settings: Settings, app_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    """Change some fields of a tracked job. A new stage is added to its
    history, and reaching a stage from Applied onwards sets the applied date
    if it's missing (unless this update sets the date itself)."""
    clean = _clean(fields, partial=True)
    with _lock:
        items = _load(settings)
        item = _find(items, app_id)
        if "url" in clean:
            _ensure_not_tracked(items, clean["url"], exclude_id=app_id)
        new_stage = clean.get("stage")
        if new_stage and new_stage != item["stage"]:
            item["history"] = [*item.get("history", []), {"stage": new_stage, "at": _now()}]
            if new_stage in APPLIED_STAGES and not item.get("applied_on") and "applied_on" not in clean:
                item["applied_on"] = local_today(settings.timezone).isoformat()
        for key in ("company", "source", "title", "url", "stage", "applied_on"):
            if key in clean:
                item[key] = clean[key]
        item["updated_at"] = _now()
        _save(settings, items)
        return dict(item)

def delete_application(settings: Settings, app_id: str) -> None:
    with _lock:
        items = _load(settings)
        _find(items, app_id)
        _save(settings, [item for item in items if item.get("id") != app_id])

def clear_applications(settings: Settings) -> int:
    """Delete every tracked job. Returns how many there were."""
    with _lock:
        count = len(_load(settings))
        _save(settings, [])
    return count

# Helpers ----------------------------------------------------------------------

def _clean(fields: dict[str, Any], partial: bool) -> dict[str, Any]:
    """Validate and tidy the given fields. With partial, only the fields
    present are checked; otherwise company and title are required."""
    clean: dict[str, Any] = {}
    for key, label in (("company", "Company"), ("title", "Job title")):
        if key in fields or not partial:
            value = str(fields.get(key) or "").strip()
            if not value:
                raise ApplicationInputError(f"{label} is required.")
            if len(value) > MAX_TEXT:
                raise ApplicationInputError(f"{label} must be at most {MAX_TEXT} characters.")
            clean[key] = value

    if "url" in fields:
        url = str(fields.get("url") or "").strip()
        if url and (len(url) > MAX_URL or not _URL.match(url)):
            raise ApplicationInputError("The URL must start with http:// or https://.")
        clean["url"] = url or None

    if "source" in fields:
        source = str(fields.get("source") or "").strip()
        # Link to a source only if it exists; otherwise the card shows initials.
        known = {info.name for info in available_sources()}
        clean["source"] = source if source in known else None

    if "stage" in fields and fields.get("stage") is not None:
        stage = str(fields["stage"])
        if stage not in STAGE_KEYS:
            raise ApplicationInputError(f"Unknown stage '{stage}'.")
        clean["stage"] = stage

    if "applied_on" in fields:
        applied_on = str(fields.get("applied_on") or "").strip()
        if applied_on:
            try:
                applied_on = date.fromisoformat(applied_on).isoformat()
            except ValueError:
                raise ApplicationInputError("The applied date must be YYYY-MM-DD.") from None
        clean["applied_on"] = applied_on or None

    if not partial:
        for key in ("job_source", "job_id"):
            value = str(fields.get(key) or "").strip()
            clean[key] = value or None
    return clean

def _find(items: list[dict[str, Any]], app_id: str) -> dict[str, Any]:
    for item in items:
        if item.get("id") == app_id:
            return item
    raise ApplicationNotFoundError(f"No tracked job with ID '{app_id}'")

def _ensure_not_tracked(items: list[dict[str, Any]], url: str | None, exclude_id: str | None) -> None:
    if not url:
        return
    wanted = _normal_url(url)
    for item in items:
        if item.get("id") != exclude_id and item.get("url") and _normal_url(item["url"]) == wanted:
            raise AlreadyTrackedError(
                f"Already tracked: {item.get('title')} at {item.get('company')}."
            )

def _normal_url(url: str) -> str:
    parts = urlsplit(url.strip())
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), parts.query, ""))

def _path(settings: Settings) -> Path:
    return Path(settings.data_dir) / APPLICATIONS_FILE

def _load(settings: Settings) -> list[dict[str, Any]]:
    """The saved list. An unreadable file is an error rather than an empty
    list, so a save can never overwrite data that couldn't be read."""
    try:
        data = JsonJobStore._read(_path(settings))
    except (ValueError, OSError) as e:
        raise JobsentryError(f"{APPLICATIONS_FILE} couldn't be read: {e}") from None
    items = data.get("applications") if isinstance(data, dict) else None
    return [item for item in items if isinstance(item, dict)] if isinstance(items, list) else []

def _save(settings: Settings, items: list[dict[str, Any]]) -> None:
    JsonJobStore._write(_path(settings), {"applications": items})

def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")