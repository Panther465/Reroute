"""Meetings: which tasks are time with other people, whether one is on now, and the notes kept with one.

A meeting is a task at a fixed time whose title says so ("Meeting", "Client call", "Interview with Infosys"). While
one runs Reroute keeps quiet: Rico doesn't check in, and alerts that can wait come without a sound. Right after it
Rico asks how it went and schedules what was agreed, keeping the notes with the meeting (`Task.notes`).

The app has the same words (frontend/src/lib/meeting.ts); a test there keeps the two lists alike.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clock import minutes_of_day
from app.models import Task

if TYPE_CHECKING:
    from app.services.day import DayContext

#: Words that make a fixed-time task a meeting.
MEETING_WORDS = (
    "meeting",
    "meetings",
    "meet",
    "call",
    "calls",
    "client",
    "interview",
    "presentation",
    "review",
    "sync",
    "standup",
    "stand-up",
    "appointment",
    "demo",
    "workshop",
    "pitch",
    "discussion",
    "conference",
)
_WORDS = re.compile(r"\b(" + "|".join(re.escape(w) for w in MEETING_WORDS) + r")\b", re.IGNORECASE)


def is_meeting(title: str, fixed_start: Any) -> bool:
    """A task at a fixed time whose title names a meeting, a call, an interview…"""
    return fixed_start is not None and bool(_WORDS.search(title or ""))


def meeting_on(ctx: DayContext) -> Task | None:
    """The meeting the traveller is in right now by the plan (between its start and its planned end), if any."""
    task, leg = ctx.current, ctx.current_leg
    if task is None or leg is None or task.state in ("done", "skipped") or not is_meeting(task.title, task.fixed_start):
        return None
    start = minutes_of_day(datetime.fromisoformat(leg["taskStart"]), ctx.day, ctx.tz)
    end = minutes_of_day(datetime.fromisoformat(leg["taskEnd"]), ctx.day, ctx.tz)
    return task if start <= ctx.now_min < end else None


def forget_follow_up(db: Session, trip_id: str, task_id: str) -> None:
    """A task that's gone is no longer a meeting's follow-up."""
    for task in db.scalars(select(Task).where(Task.trip_id == trip_id, Task.notes.is_not(None))):
        follow = (task.notes or {}).get("followUps") or []
        if any(f.get("taskId") == task_id for f in follow):
            task.notes = {**task.notes, "followUps": [f for f in follow if f.get("taskId") != task_id]}
