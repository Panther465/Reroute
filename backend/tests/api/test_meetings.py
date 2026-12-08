"""Meetings: which tasks are meetings, the notes kept with one, and Rico keeping quiet while one runs."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.redis_client import get_redis
from app.services import accounts, meetings, traffic
from app.workers import jobs

from .conftest import key
from .test_nudges import check, clock, nudges, plan, stream  # noqa: F401 (stream is a fixture)

NOTES = {
    "summary": "They liked the plan and want a follow-up tomorrow.",
    "actionItems": [{"text": "Email them the proposal, by tonight"}, {"text": "Book the follow-up", "done": True}],
    "source": "voice",
}


def test_a_meeting_is_a_fixed_time_task_that_says_so():
    at = datetime(2026, 10, 14, 10, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    for title in ("Meeting", "Client call", "Interview at Infosys", "Stand-up", "Quarterly review", "Meet Priya", "Product demo"):
        assert meetings.is_meeting(title, at), title
    # A train at a fixed time, or a meeting with no time of its own, is not.
    for title in ("Train home", "Flight to Delhi", "Bank", "Recall the documents", "Meetup venue scouting"):
        assert not meetings.is_meeting(title, at), title
    assert not meetings.is_meeting("Meeting", None)


def _ctx(now: str, state: str = "planned", title: str = "Meeting") -> SimpleNamespace:
    """A day as sense() reads it, at `now`, with the 10:00 meeting under way."""
    tz = timezone(timedelta(hours=5, minutes=30))
    task = SimpleNamespace(title=title, state=state, fixed_start=datetime(2026, 10, 14, 10, tzinfo=tz))
    leg = {"taskStart": "2026-10-14T10:00:00+05:30", "taskEnd": "2026-10-14T11:00:00+05:30"}
    hh, mm = map(int, now.split(":"))
    return SimpleNamespace(current=task, current_leg=leg, day=date(2026, 10, 14), tz=tz, now_min=hh * 60 + mm)


def test_the_meeting_is_on_between_its_start_and_its_planned_end():
    assert [meetings.meeting_on(_ctx(t)) is not None for t in ("09:55", "10:00", "10:59", "11:00")] == [False, True, True, False]  # type: ignore[arg-type]
    assert meetings.meeting_on(_ctx("10:30", state="done")) is None  # type: ignore[arg-type]
    assert meetings.meeting_on(_ctx("10:30", title="Bank")) is None  # type: ignore[arg-type]


def _notes(c, task: str = "task-meet", body: dict | None = None):
    return c.put(f"/v1/trips/trip-001/tasks/{task}/notes", json=body or NOTES)


@pytest.mark.db
def test_notes_are_kept_with_the_meeting_and_come_with_the_trip(client):
    clock(client, "2026-10-14 11:00")
    res = _notes(client)
    assert res.status_code == 200, res.text
    notes = res.json()["notes"]
    assert notes == {
        "summary": NOTES["summary"],
        "actionItems": [{"text": "Email them the proposal, by tonight", "done": False}, {"text": "Book the follow-up", "done": True}],
        "followUps": [],
        "source": "voice",
        # By the trip's clock: the demo's 11:00.
        "savedAt": "2026-10-14T11:00:00+05:30",
    }
    meet = next(t for t in client.get("/v1/trips/trip-001").json()["tasks"] if t["taskId"] == "task-meet")
    assert meet["notes"] == notes
    assert all(t["notes"] is None for t in client.get("/v1/trips/trip-001").json()["tasks"] if t["taskId"] != "task-meet")
    # Resetting the demo day starts it clean.
    assert client.post("/v1/trips/trip-001/demo/reset", json={"idempotencyKey": key()}).status_code == 200
    assert all(t["notes"] is None for t in client.get("/v1/trips/trip-001").json()["tasks"])


@pytest.mark.db
def test_saving_notes_replaces_them_and_re_plans_nothing_even_once_done(client):
    plan(client)
    version = client.get("/v1/trips/trip-001").json()["activePlan"]["version"]
    clock(client, "2026-10-14 11:00")
    assert client.post("/v1/trips/trip-001/checkins", json={"taskId": "task-meet", "kind": "done", "idempotencyKey": key()}).status_code == 200
    after_done = client.get("/v1/trips/trip-001").json()["activePlan"]["version"]
    assert _notes(client).status_code == 200
    res = _notes(client, body={"summary": "Second thoughts.", "source": "sheet"})
    assert res.json()["notes"]["summary"] == "Second thoughts." and res.json()["notes"]["actionItems"] == []
    assert client.get("/v1/trips/trip-001").json()["activePlan"]["version"] == after_done >= version


@pytest.mark.db
def test_notes_hold_follow_ups_from_the_trip_only_and_forget_a_removed_one(client):
    body = {"title": "Follow-up meeting", "placeId": "whitefield-office", "durationMin": 60, "fixedStart": "2026-10-15T11:00:00+05:30", "idempotencyKey": key()}
    follow = client.post("/v1/trips/trip-001/tasks", json=body).json()["taskId"]
    res = _notes(client, body={**NOTES, "followUps": [{"taskId": follow, "title": "Follow-up meeting"}]})
    assert res.json()["notes"]["followUps"] == [{"taskId": follow, "title": "Follow-up meeting"}]
    assert _notes(client, body={**NOTES, "followUps": [{"taskId": "task-elsewhere", "title": "No"}]}).status_code == 422
    assert client.delete(f"/v1/trips/trip-001/tasks/{follow}").status_code == 204
    meet = next(t for t in client.get("/v1/trips/trip-001").json()["tasks"] if t["taskId"] == "task-meet")
    assert meet["notes"]["followUps"] == [] and meet["notes"]["summary"] == NOTES["summary"]


@pytest.mark.db
def test_notes_have_limits_and_are_the_travellers_own(client):
    assert _notes(client, body={"summary": ""}).status_code == 422
    assert _notes(client, body={"summary": "x" * 601}).status_code == 422
    assert _notes(client, body={"summary": "ok", "actionItems": [{"text": "a"}] * 13}).status_code == 422
    assert _notes(client, body={"summary": "ok", "actionItems": [{"text": "a" * 161}]}).status_code == 422
    assert _notes(client, body={"summary": "ok", "source": "fax"}).status_code == 422
    assert _notes(client, task="task-nope").status_code == 404
    # Someone else's trip: as if it didn't exist.
    other = TestClient(app, base_url="https://testserver")
    token = other.post("/v1/auth/demo", json={"as": "moderator"}).json()["accessToken"]
    res = other.put("/v1/trips/trip-001/tasks/task-meet/notes", json=NOTES, headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 404


@pytest.mark.db
def test_notes_can_be_removed_and_go_with_the_data_export(client, monkeypatch):
    monkeypatch.setattr(accounts, "location_history", lambda user_id: [])
    assert _notes(client).status_code == 200
    trips = client.get("/v1/me/export").json()["trips"]
    meet = next(t for t in trips[0]["tasks"] if t["taskId"] == "task-meet")
    assert meet["notes"]["summary"] == NOTES["summary"]
    assert client.delete("/v1/trips/trip-001/tasks/task-meet/notes").status_code == 204
    meet = next(t for t in client.get("/v1/trips/trip-001").json()["tasks"] if t["taskId"] == "task-meet")
    assert meet["notes"] is None


@pytest.fixture
def busy_roads(monkeypatch):
    """Every leg on the demo day counts as a road leg the traffic usually slows by half an hour."""
    monkeypatch.setattr(traffic, "ROAD_MODES", frozenset({"metro", "walk", "cab", "auto", "shared_auto", "bus"}))
    monkeypatch.setattr(traffic, "leg_delay_min", lambda city, leg: 30)
    monkeypatch.setattr(traffic, "meaningful", lambda extra, travel: True)


@pytest.mark.db
def test_rico_keeps_quiet_while_the_traveller_is_in_a_meeting(client, stream, busy_roads):  # noqa: F811
    legs = plan(client)
    assert [(leg["taskId"], leg["leaveBy"][11:16]) for leg in legs[:2]] == [("task-meet", "08:50"), ("task-bank", "11:05")]
    # Before the meeting, busy roads to it are worth a word.
    clock(client, "2026-10-14 08:20")
    check(client)
    assert [n["taskId"] for n in nudges(stream)] == ["task-meet"]
    # 10:30, in the meeting: the bank leg's check-in (10:25 to 10:45) waits, and none is marked as sent.
    clock(client, "2026-10-14 10:30")
    check(client)
    assert nudges(stream) == []
    plan_id = client.get("/v1/trips/trip-001").json()["activePlan"]["planId"]
    assert not get_redis().exists(f"nudge:{plan_id}:2:busy")
    # Out of it, and not yet on the way to the bank: his check-ins are back. (The 5-minute check would first shift a
    # day this late, so the check-in job runs here on its own.)
    clock(client, "2026-10-14 11:15")
    jobs.send_nudges("trip-001")
    assert [(n["taskId"], n["reason"]) for n in nudges(stream)] == [("task-bank", "behind")]
