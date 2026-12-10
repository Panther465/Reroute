"""API contracts (section 8). JSON is camelCase; times are ISO 8601 with the city's offset;
money is whole rupees; durations are whole minutes. shared/contracts/ holds the generated JSON Schema.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

Hhmm = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
IdempotencyKey = Annotated[str, StringConstraints(min_length=4, max_length=128, pattern=r"^[A-Za-z0-9._:-]+$")]
Mode = Literal["walk", "metro", "shared_auto", "e_rickshaw", "tempo", "cab"]
T = TypeVar("T")
ReasonCode = Literal[
    "ON_TIME",
    "BEHIND_SCHEDULE",
    "SHIFT_ONLY",
    "FIXED_TASK_AT_RISK",
    "WINDOW_CLOSES_SOON",
    "FASTER_MODE",
    "TASK_MOVED_TOMORROW",
    "TASK_SKIPPED",
    "RAASTA_VERIFIED",
    "RAASTA_UNVERIFIED",
    "LAST_TRIP_PASSED",
    "HOURS_UNKNOWN",
    "NO_FEASIBLE_PLAN",
]


class Api(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class PostBody(Api):
    """Every POST carries an idempotency key (section 13)."""

    idempotency_key: IdempotencyKey


# ---------- users and auth ----------


class FeaturesOut(Api):
    """What this server has switched on, so the app shows only what works."""

    #: Simulated train tickets, flights and cab rides (SIMULATED_SERVICES).
    bookings: bool
    #: "Describe your day" (AI_HELPER_ENABLED).
    ai_helper: bool
    #: Natural voices for Roo's alerts (TTS_ENABLED); otherwise the phone's own voice.
    voices: bool
    #: The simulated wallet that pays for simulated bookings (SIMULATED_SERVICES, like bookings).
    wallet: bool = False
    #: Roo as an agent: it reads the trip and proposes changes on one card (AI_HELPER_ENABLED with a Gemini key).
    agent: bool = False
    #: Talking with Rico out loud, in real time (Gemini Live: the AI helper with a Gemini key).
    voice_chat: bool = False
    #: Live translation between two people talking (Gemini Live: the AI helper with a Gemini key).
    translate: bool = False
    #: Alerts as push notifications to the Android app, which arrive after it's closed (FCM_CREDENTIALS_FILE).
    push: bool = False
    #: This server sends email (SMTP_HOST): confirming an address and resetting a password by email.
    email: bool = False


class UserOut(Api):
    user_id: str
    email: str
    name: str
    role: Literal["traveller", "moderator", "admin"]
    is_demo: bool = False
    #: They proved they own the email (a link we sent, or Google).
    email_verified: bool = False
    #: The account has a password (not only Google), so it can be changed in Me.
    has_password: bool = False
    features: FeaturesOut


class TokenOut(Api):
    access_token: str
    token_type: Literal["Bearer"] = "Bearer"
    expires_in: int
    user: UserOut
    #: Only for the Android app (X-Reroute-Client: android): the refresh token it keeps and sends back to
    #: /v1/auth/refresh. A browser gets it as an httpOnly cookie instead, so this stays null there.
    refresh_token: str | None = None


class RefreshIn(Api):
    """The Android app's own refresh token, for /v1/auth/refresh and /v1/auth/logout (a browser sends no body)."""

    refresh_token: Annotated[str, StringConstraints(min_length=16, max_length=256)]


class PushDeviceIn(PostBody):
    """This phone's Firebase token, for alerts as push notifications while the app is in the background."""

    token: Annotated[str, StringConstraints(min_length=20, max_length=4096)]
    platform: Literal["android"]


class PushDeviceOut(Api):
    #: The SHA-256 of the token: DELETE /v1/me/push-devices/{deviceId} removes the phone again.
    device_id: str


class GoogleSignIn(Api):
    code: Annotated[str, StringConstraints(min_length=10, max_length=2048)]


class DemoSignIn(Api):
    as_role: Literal["traveller", "moderator"] = Field(default="traveller", alias="as")


Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]


class AuthOptionsOut(Api):
    """How this server lets people in, for the home page to show only what works."""

    #: The demo account (DEMO_LOGIN).
    demo_login: bool
    #: Google sign-in is configured (GOOGLE_CLIENT_ID).
    google: bool
    #: "Forgot your password?" works: this server sends email (SMTP_HOST).
    password_reset: bool = False


class SignUpIn(Api):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    email: Email
    password: Password


class LoginIn(Api):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


#: A link token from an email we sent (accounts.new_link): 32 random bytes, URL-safe.
LinkToken = Annotated[str, StringConstraints(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")]


class ForgotPasswordIn(Api):
    email: Email


class ResetPasswordIn(Api):
    token: LinkToken
    password: Password


class VerifyEmailIn(Api):
    token: LinkToken


class ProfilePatch(Api):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class PasswordChangeIn(Api):
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    new_password: Password


class DeleteAccountIn(Api):
    """Proof it's really them: the password, for an account that has one; otherwise the account's email, typed."""

    password: Annotated[str, StringConstraints(min_length=1, max_length=128)] | None = None
    email: Email | None = None


# ---------- wallet (simulated money) ----------


class WalletEntryOut(Api):
    entry_id: str
    amount_inr: int
    kind: Literal["welcome", "topup", "booking", "refund"]
    label: str
    booking_id: str | None
    created_at: datetime


class WalletOut(Api):
    balance_inr: int
    entries: list[WalletEntryOut]
    #: Always true: simulated money. Nothing real is charged.
    demo: bool = True


class TopUpIn(PostBody):
    amount_inr: int = Field(ge=100, le=50000)


# ---------- places ----------


class CityOut(Api):
    """A city to plan in. Only Bengaluru has sample data (metro, shared autos); elsewhere times are rough estimates."""

    slug: str
    name: str
    state: str | None = None
    sample: bool = False
    #: Its centre, and the area place search and trips stay inside ([west, south, east, north]), for the map.
    #: Null only for a city on the list that Reroute hasn't looked up yet: that happens when it's picked.
    lng: float | None = None
    lat: float | None = None
    bbox: list[float] | None = None


PlaceCategory = Literal["food", "stay", "sight", "shop", "transit", "other"]


class PlaceOut(Api):
    place_id: str
    name: str
    area: str
    lng: float
    lat: float
    sample: bool = False
    #: What kind of place, for one a traveller added.
    category: PlaceCategory | None = None
    #: The signed-in traveller added it: only they see it, unless a moderator approved it for everyone.
    mine: bool = False


class MapTilesOut(Api):
    """The map the app draws under its routes: Google's roadmap (with a Google Maps key), else OpenStreetMap's."""

    provider: Literal["google", "open"]
    #: Google's tiles, {z}/{x}/{y}, 256 px a tile at twice the pixels; the night style's for dark mode.
    tiles_url: str | None = None
    dark_tiles_url: str | None = None
    #: Where the copyright line for what's on screen comes from: add zoom, north, south, east and west.
    viewport_url: str | None = None
    dark_viewport_url: str | None = None
    #: Ask again after this: the tiles' session ends.
    expires_at: datetime | None = None


class PlacePhotoOut(Api):
    """A photograph of a place from Wikimedia Commons, for Rico to show. Show its credit with it."""

    url: str
    #: 800 px wide, for the screen.
    thumb_url: str
    title: str
    #: Who took it and its licence: "Photo: A. Kumar, CC BY-SA 4.0, Wikimedia Commons".
    credit: str
    #: Its page on Commons.
    source_url: str


class OwnPlaceIn(PostBody):
    """A place of your own, at a point in the city you're planning in."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    category: PlaceCategory
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=280)] | None = None
    lng: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    city_slug: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{1,39}$")]
    #: Ask for it to be shown to everyone. A moderator checks it first; until then, and if they say no, only you see it.
    share: bool = False


class OwnPlaceOut(PlaceOut):
    """A place you added."""

    category: PlaceCategory
    mine: bool = True
    city_slug: str
    #: Only you see it.
    note: str | None = None
    #: private: only you see it. pending: shared, waiting for a moderator. approved: everyone can find it (never
    #: your note). rejected: a moderator didn't share it (`rejectReason` says why), and it's still yours.
    status: Literal["private", "pending", "approved", "rejected"]
    reject_reason: str | None = None
    created_at: datetime


class PlaceReviewOut(Api):
    """A place a traveller asked to share with everyone, for a moderator to check. Never the owner's note."""

    place_id: str
    name: str
    area: str
    lng: float
    lat: float
    category: PlaceCategory
    city_slug: str
    city_name: str
    status: Literal["pending", "approved", "rejected"]
    reject_reason: str | None = None
    #: Who added it, as an account ID: no name or email. Null once that account is gone.
    added_by: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None


class PlaceRejectIn(PostBody):
    #: Shown to the traveller who added it.
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)] | None = None


# ---------- trips and tasks ----------


class WindowIn(Api):
    opens_at: Hhmm
    closes_at: Hhmm

    @model_validator(mode="after")
    def _order(self) -> WindowIn:
        if self.closes_at <= self.opens_at:
            raise ValueError("closesAt must be after opensAt")
        return self


class TaskIn(PostBody):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    place_id: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    duration_min: int = Field(ge=5, le=720)
    fixed_start: datetime | None = None
    window: WindowIn | None = None
    priority: Literal[1, 2, 3] = 2
    hours_unknown: bool = False
    day: date | None = None

    @model_validator(mode="after")
    def _timing(self) -> TaskIn:
        if self.fixed_start is not None and self.window is not None:
            raise ValueError("A task has either fixedStart or a window, not both")
        if self.fixed_start is not None and self.fixed_start.tzinfo is None:
            raise ValueError("fixedStart needs a UTC offset, for example 2026-10-14T10:00:00+05:30")
        if self.hours_unknown and (self.window is not None or self.fixed_start is not None):
            raise ValueError("hoursUnknown is only for tasks without a window or fixed time")
        return self


class TaskPatch(Api):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = None
    place_id: str | None = None
    duration_min: int | None = Field(default=None, ge=5, le=720)
    fixed_start: datetime | None = None
    window: WindowIn | None = None
    timing: Literal["fixed", "window", "anytime"] | None = None
    priority: Literal[1, 2, 3] | None = None
    hours_unknown: bool | None = None
    #: Move the task to another day of the trip; a fixed time keeps its clock time.
    day: date | None = None


class WindowOut(Api):
    opens_at: str
    closes_at: str


class ActionItemIn(Api):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    done: bool = False


class FollowUpIn(Api):
    """A task scheduled from the meeting, in this trip."""

    task_id: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class MeetingNotesIn(Api):
    """What was said and agreed at a meeting. Saving replaces the notes the task had."""

    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
    action_items: Annotated[list[ActionItemIn], Field(max_length=12)] = []
    follow_ups: Annotated[list[FollowUpIn], Field(max_length=12)] = []
    #: How the traveller told it: out loud to Rico, in his chat, or on the debrief sheet.
    source: Literal["voice", "chat", "sheet"] = "sheet"


class ActionItemOut(Api):
    text: str
    done: bool


class FollowUpOut(Api):
    task_id: str
    title: str


class MeetingNotesOut(Api):
    summary: str
    action_items: list[ActionItemOut]
    follow_ups: list[FollowUpOut]
    source: Literal["voice", "chat", "sheet"]
    #: By the trip's clock (the demo's included).
    saved_at: datetime


class TaskOut(Api):
    task_id: str
    trip_id: str
    title: str
    place_id: str
    place: PlaceOut
    duration_min: int
    fixed_start: datetime | None
    window: WindowOut | None
    priority: int
    state: Literal["planned", "in_progress", "done", "skipped", "moved"]
    hours_unknown: bool
    day: date
    #: Notes kept with the task: what was said and agreed at a meeting. Null until saved.
    notes: MeetingNotesOut | None = None


class TripPatch(Api):
    """Change a trip's dates or where you stay. Its city stays: for another city, start a new trip."""

    start_date: date | None = None
    end_date: date | None = None
    stay_place_id: str | None = None
    stay_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None

    @model_validator(mode="after")
    def _together(self) -> TripPatch:
        if (self.stay_place_id is None) != (self.stay_label is None):
            raise ValueError("Send stayPlaceId and stayLabel together")
        return self


class TripIn(PostBody):
    city_slug: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{1,39}$")]
    city_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    start_date: date
    end_date: date
    stay_place_id: str
    stay_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]

    @model_validator(mode="after")
    def _dates(self) -> TripIn:
        if self.end_date < self.start_date:
            raise ValueError("endDate must be on or after startDate")
        if (self.end_date - self.start_date).days > 13:
            raise ValueError("A trip lasts at most 14 days")
        return self


# ---------- plans ----------


class SegmentOut(Api):
    mode: Mode
    minutes: int


class TransitRefOut(Api):
    kind: Literal["raasta", "metro"]
    ref_id: str
    status: Literal["verified", "unverified", "stale"] | None = None


class LegExtraOut(Api):
    label: str
    mode: Mode
    travel_min: int
    fare_inr: int
    transit_ref: TransitRefOut | None = None
    rough: bool = False


class LegOut(Api):
    seq: int
    task_id: str | None
    mode: Mode
    label: str
    segments: list[SegmentOut]
    from_place_id: str
    to_place_id: str
    leave_by: datetime
    arrive_at: datetime
    task_start: datetime
    task_end: datetime
    travel_min: int
    wait_min: int
    fare_inr: int
    option_id: str
    transit_ref: TransitRefOut | None = None
    extras: list[LegExtraOut] = []
    estimate: bool = True
    #: Worked out from the straight-line distance, because Reroute has no travel data for one of the places.
    rough: bool = False


class TotalsOut(Api):
    travel_min: int
    fare_inr: int
    wait_min: int


class MovedOut(Api):
    task_id: str
    title: str
    kind: Literal["moved", "skipped", "unplaced"]
    to_day_start: datetime | None = None
    reason: str


class LegChoiceOut(Api):
    option_id: str
    label: str
    mode: Mode
    travel_min: int
    fare_inr: int
    #: The planner's price of the leg on its own: minutes plus the fare divided by `fareDivisor`.
    cost: float
    chosen: bool
    #: Why the planner wouldn't use it (an unverified or stale Raasta route).
    unusable: str | None = None
    rough: bool = False


class LegInsightOut(Api):
    seq: int
    task_id: str | None
    from_place: str
    to_place: str
    #: Every way the travel data offers between the two places, cheapest first; one is `chosen`.
    choices: list[LegChoiceOut]


class DayAlternativeOut(Api):
    kind: Literal["chosen", "cab_only", "no_cab"]
    label: str
    feasible: bool
    travel_min: int = 0
    fare_inr: int = 0
    wait_min: int = 0
    #: When the day's last leg arrives.
    ends_at: datetime | None = None
    #: Titles of the tasks this day couldn't keep.
    left_out: list[str] = []
    #: The visit order, by task ID.
    order: list[str] = []
    cost: float | None = None


class PlanInsightOut(Api):
    """Why this plan: worked out when the plan was made, from the plan's own inputs."""

    plan_id: str
    version: int | None
    task_count: int
    #: True when the search tried every visit order; `orders` is how many there are.
    exact: bool
    orders: int
    #: ₹`fareDivisor` counts the same as one minute of travel or waiting.
    fare_divisor: int
    #: Your plan, then cabs door to door, then no cabs, all planned from the same inputs.
    days: list[DayAlternativeOut]
    legs: list[LegInsightOut]


class PlanOut(Api):
    plan_id: str
    trip_id: str
    day: date
    version: int | None
    status: Literal["proposed", "active", "superseded"]
    #: "morning": the scheduler planned the day on its own, early in the local morning.
    trigger: Literal["created", "late", "skipped", "edited", "morning"]
    checkin_id: str | None
    inputs_hash: str
    rule_version: str
    travel_time_snapshot_id: str
    legs: list[LegOut]
    done_legs: list[LegOut] = []
    moved: list[MovedOut] = []
    totals: TotalsOut
    reason_codes: list[ReasonCode]
    explanation: str
    approximate: bool = False
    cost: float
    created_at: datetime


class PathStopOut(Api):
    name: str
    lng: float
    lat: float


class PathStepOut(Api):
    """One instruction. Along roads, OSRM's manoeuvre (`kind`: depart, turn, continue, roundabout, arrive…, with
    its `modifier` and the road's `name`); on a metro or shared ride, `board` and `alight`."""

    kind: str
    modifier: str = ""
    name: str = ""
    #: The exit to take at a roundabout.
    exit: int | None = None
    distance_m: int = 0
    duration_s: int = 0
    #: Where the step starts: an index into its segment's coords.
    at: int = 0
    #: Boarding: the line, where it heads, and how many stops to ride.
    line: str | None = None
    towards: str | None = None
    stops: int | None = None


class PathLineOut(Api):
    name: str
    colour: str


class PathSegmentOut(Api):
    mode: Mode
    #: road: along OpenStreetMap's roads; rail: a metro line station to station; recorded: a Raasta route's GPS
    #: path; approximate: a straight line where nothing better is known (drawn dashed).
    source: Literal["road", "rail", "recorded", "approximate"]
    #: [lng, lat] pairs.
    coords: list[list[float]]
    #: Stations or stands passed, boarding first and getting off last.
    stops: list[PathStopOut] = []
    line: PathLineOut | None = None
    distance_m: int
    #: For the map and the directions only: the plan's own times are the planner's.
    duration_s: int
    steps: list[PathStepOut] = []


class LegPathOut(Api):
    seq: int
    segments: list[PathSegmentOut]
    #: False while part of it waits to be drawn (routing was busy): it's drawn straight until then.
    complete: bool = True


class PlanPathsOut(Api):
    plan_id: str
    version: int | None
    #: False while legs are still being drawn: ask again, or wait for the `paths_ready` live event.
    complete: bool
    legs: list[LegPathOut]


class BlockedOut(Api):
    task_id: str
    title: str
    reason: str


class OptionOut(Api):
    option_id: str
    kind: Literal["faster_mode", "move_task", "skip_task", "late"]
    label: str
    consequence: str
    explanation: str
    time_saved_min: int
    extra_fare_inr: int
    moved_tasks: list[str]
    skipped_tasks: list[str]
    reason_codes: list[ReasonCode]
    plan: PlanOut


class OptionSetOut(Api):
    option_set_id: str
    reason_codes: list[ReasonCode]
    explanation: str
    options: list[OptionOut]


class PlanRequest(PostBody):
    day: date | None = None


class JobAccepted(Api):
    job_id: str
    status: Literal["queued"] = "queued"


class JobOut(Api):
    job_id: str
    status: Literal["queued", "started", "finished", "failed"]
    plan_version: int | None = None
    error: str | None = None


# ---------- check-ins ----------


class CheckinIn(PostBody):
    task_id: str
    kind: Literal["done", "skipped", "delay"]
    delay_min: int | None = Field(default=None, ge=1, le=240)

    @model_validator(mode="after")
    def _delay(self) -> CheckinIn:
        if self.kind == "delay" and self.delay_min is None:
            raise ValueError("delayMin is required for a delay")
        if self.kind != "delay" and self.delay_min is not None:
            raise ValueError("delayMin is only for a delay")
        return self


class CheckinOut(Api):
    checkin_id: str
    plan_id: str | None
    result: Literal["on_time", "shifted", "options", "no_feasible_plan", "recorded", "pending"]
    reason_codes: list[ReasonCode] = []
    explanation: str = ""
    plan: PlanOut | None = None
    options: list[OptionOut] = []
    #: The set `options` belongs to: send it back when accepting one.
    option_set_id: str | None = None
    blocked: BlockedOut | None = None
    job_id: str | None = None


class AcceptIn(PostBody):
    #: The option set the traveller saw. If the 5-minute check replaced it, the API answers 409.
    option_set_id: str | None = None


class ActivateIn(PostBody):
    pass


# ---------- log, trip view ----------


class LogEntryOut(Api):
    log_id: str
    at: datetime
    kind: str
    text: str
    automatic: bool
    plan_id: str | None
    previous_plan_id: str | None
    #: The version Undo restores (POST /v1/trips/:id/plans/:previousVersion/activate).
    previous_version: int | None = None
    reason_codes: list[str]
    undone: bool
    can_undo: bool = False


class TripSummaryOut(Api):
    trip_id: str
    city_slug: str
    city_name: str
    start_date: date
    end_date: date
    stay_label: str
    sample: bool


class TripOut(TripSummaryOut):
    utc_offset: str
    stay_place: PlaceOut
    tasks: list[TaskOut]
    active_plan: PlanOut | None
    open_options: OptionSetOut | None
    log: list[LogEntryOut]
    now: datetime
    #: The demo clock holds still at the time it was set; a real clock keeps running after `now`.
    clock_simulated: bool = False
    day: date
    day_index: int
    day_count: int


class Page(Api, Generic[T]):
    items: list[T]
    next_cursor: str | None = None


# ---------- sharing ----------


class ShareLinkIn(PostBody):
    pass


class ShareLinkOut(Api):
    share_id: str
    trip_id: str
    token: str | None = Field(default=None, description="Shown once, when the link is created.")
    url: str | None = None
    expires_at: datetime
    revoked_at: datetime | None = None


class SharedStopOut(Api):
    title: str
    area: str
    time: datetime
    end: datetime | None
    status: Literal["done", "now", "upcoming", "skipped", "moved"]
    fixed: bool


class SharedLegOut(Api):
    label: str
    mode: Mode
    segments: list[SegmentOut]
    leave_by: datetime
    arrive_at: datetime
    travel_min: int
    status: Literal["done", "active", "upcoming"]


class SharedTripOut(Api):
    traveller_first_name: str
    city_name: str
    utc_offset: str
    day: date
    updated_at: datetime
    now: datetime
    stops: list[SharedStopOut]
    legs: list[SharedLegOut]


# ---------- summary ----------


class SummaryLegOut(Api):
    from_name: str
    to_name: str
    label: str
    mode: Mode
    segments: list[SegmentOut]
    travel_min: int
    fare_inr: int


class SummaryTaskOut(Api):
    task_id: str
    title: str
    area: str
    state: str
    start: datetime | None
    end: datetime | None
    moved_to: datetime | None = None


class SummaryOut(Api):
    trip_id: str
    day: date
    city_name: str
    tasks: list[SummaryTaskOut]
    legs: list[SummaryLegOut]
    totals: TotalsOut
    reroutes: list[datetime]
    headline: str
    slip_text: str


# ---------- expenses ----------

ExpenseCategory = Literal["transport", "stay", "food", "tickets", "communication", "office", "client", "other"]
Payment = Literal["cash", "card", "upi", "wallet", "company"]
#: Expenses keep paise, as receipts do (₹612.50 is 61250): the rest of the API rounds to whole rupees.
Paise = Annotated[int, Field(ge=0, le=100_000_000)]
#: A seller's GSTIN, as typed or read off a bill: spaces dropped and upper-cased before it's checked.
Gstin = Annotated[
    str,
    BeforeValidator(lambda v: v.replace(" ", "").upper() if isinstance(v, str) else v),
    StringConstraints(pattern=r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"),
]
ExpenseFlag = Literal["estimate", "needs_receipt", "over_limit", "possible_duplicate"]


class ExpenseIn(PostBody):
    day: date
    category: ExpenseCategory
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    merchant: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    amount_paise: int = Field(ge=1, le=100_000_000)
    tax_paise: Paise | None = None
    gstin: Gstin | None = None
    payment: Payment = "cash"
    reimbursable: bool = True
    #: Filled from a scanned receipt (its photo is sent next, to the expense's receipt).
    from_receipt: bool = False

    @model_validator(mode="after")
    def _tax(self) -> ExpenseIn:
        if self.tax_paise is not None and self.tax_paise > self.amount_paise:
            raise ValueError("taxPaise can't be more than amountPaise")
        return self


class ExpensePatch(Api):
    day: date | None = None
    category: ExpenseCategory | None = None
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = None
    merchant: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    amount_paise: int | None = Field(default=None, ge=1, le=100_000_000)
    tax_paise: Paise | None = None
    gstin: Gstin | None = None
    payment: Payment | None = None
    reimbursable: bool | None = None
    #: An estimate from the plan is what was paid: it counts as spent and can be claimed.
    confirm: bool | None = None


class ExpenseOut(Api):
    expense_id: str
    day: date
    category: ExpenseCategory
    title: str
    merchant: str | None
    note: str | None
    amount_paise: int
    tax_paise: int | None
    gstin: str | None
    payment: Payment
    reimbursable: bool
    #: manual, receipt (filled from a photo), booking (a simulated booking, paid from the wallet) or plan (a leg's fare).
    source: Literal["manual", "receipt", "booking", "plan"]
    estimate: bool
    #: A booking or plan expense the traveller changed: it no longer follows the trip.
    edited: bool
    has_receipt: bool
    claim_id: str | None
    claim_status: Literal["submitted", "reimbursed"] | None
    flags: list[ExpenseFlag]
    #: For possible_duplicate: the expense it looks like.
    duplicate_of: str | None = None
    #: For over_limit: how much the day's category is over its limit.
    over_by_paise: int | None = None


class AmountByOut(Api):
    key: str
    paise: int


class DayAmountOut(Api):
    day: date
    paise: int


class ExpenseTotalsOut(Api):
    #: The trip's own today (its city's date, or the demo clock's).
    today: date
    #: Up to today, estimates included.
    spent_paise: int
    #: The part of spent that is still the plan's estimates.
    estimated_paise: int
    #: Planned for later days: bookings and the plan's fares.
    upcoming_paise: int
    #: What the whole trip will likely cost: spent, upcoming, and the daily pace of everything else for the days left.
    forecast_paise: int
    #: The average a day of what you add yourself (food, stay…), so far.
    pace_daily_paise: int
    #: Reimbursable, confirmed and not yet in a claim.
    to_claim_paise: int
    claimed_paise: int
    reimbursed_paise: int
    #: Reimbursable, paid by you (not the company), and not yet paid back.
    owed_to_you_paise: int
    by_category: list[AmountByOut]
    by_payment: list[AmountByOut]
    by_day: list[DayAmountOut]


class ExpenseBudgetIn(Api):
    total_paise: Paise | None = None
    daily_paise: Paise | None = None
    #: The most a day for some categories: {"food": 80000} is ₹800 a day for meals.
    category_daily_paise: dict[ExpenseCategory, Paise] = Field(default_factory=dict)
    #: Receipts needed above this.
    receipt_over_paise: Paise = 50000


class ExpenseBudgetOut(ExpenseBudgetIn):
    #: The total budget less the forecast (negative: likely over), when there is a total.
    left_paise: int | None
    #: Spent so far as a share of the total budget.
    used_percent: int | None


class ExpenseAlertOut(Api):
    kind: Literal["over_budget", "heading_over", "near_budget", "over_daily", "over_category", "needs_receipt", "possible_duplicate", "unconfirmed"]
    level: Literal["info", "warn", "danger"]
    text: str
    expense_ids: list[str] = Field(default_factory=list)
    day: date | None = None


class ExpenseClaimOut(Api):
    claim_id: str
    reference: str
    status: Literal["submitted", "reimbursed"]
    total_paise: int
    count: int
    submitted_at: datetime
    reimbursed_at: datetime | None


class ExpenseBookOut(Api):
    """A trip's expenses, with what they add up to, the budget, what needs attention, and the claims."""

    trip_id: str
    city_name: str
    currency: Literal["INR"] = "INR"
    items: list[ExpenseOut]
    totals: ExpenseTotalsOut
    budget: ExpenseBudgetOut | None
    alerts: list[ExpenseAlertOut]
    #: Short observations: the biggest category, the daily pace, what's owed back.
    insights: list[str]
    claims: list[ExpenseClaimOut]
    #: Receipts can be read automatically (the AI helper with a Gemini key).
    scanning: bool


class ExpenseTextIn(PostBody):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class ExpenseDraftOut(Api):
    """An expense worked out from a typed line or a receipt, to check before saving. Anything unknown is null."""

    title: str
    merchant: str | None
    amount_paise: int | None
    tax_paise: int | None
    category: ExpenseCategory | None
    payment: Payment | None
    day: date | None
    gstin: str | None
    source: Literal["text", "receipt"]


class ExpenseClaimIn(PostBody):
    #: The expenses to claim; left out, every one that's ready (reimbursable, confirmed, not in a claim, up to today).
    expense_ids: list[str] | None = Field(default=None, max_length=500)


# ---------- calendar and drafts ----------


class CalendarImportIn(PostBody):
    code: Annotated[str, StringConstraints(min_length=10, max_length=2048)]


class AiHelperIn(PostBody):
    text: Annotated[str, StringConstraints(min_length=3, max_length=2000)]


class RooTurnIn(Api):
    role: Literal["user", "roo"]
    text: Annotated[str, StringConstraints(max_length=600)]


class RooLiveIn(PostBody):
    #: The trip on screen, so Rico knows the day; none before the traveller has one.
    trip_id: str | None = None
    #: "tourist" when the traveller is new in the city: Rico is their guide too. "debrief" right after a meeting
    #: (`meetingTaskId`): Rico asks how it went and schedules what was agreed.
    mode: Literal["tourist", "debrief"] | None = None
    meeting_task_id: Annotated[str, StringConstraints(min_length=1, max_length=40)] | None = None

    @model_validator(mode="after")
    def _meeting(self) -> RooLiveIn:
        if self.mode == "debrief" and not (self.meeting_task_id and self.trip_id):
            raise ValueError("A debrief names its trip and meeting (tripId, meetingTaskId)")
        return self


class RooLiveOut(Api):
    """A pass for one realtime voice session with Rico. The app connects to `url` with `token` as access_token
    and sends a setup naming `model`; Rico's voice, instructions and tools are locked into the pass."""

    token: str
    url: str
    model: str
    expires_at: datetime
    #: Semitones the app raises Rico's voice by, so a grown-up Google voice sounds like a child's (like Ana's).
    pitch: float = 0


class RooIn(PostBody):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    #: The conversation so far, oldest first; the app sends the last few turns.
    history: Annotated[list[RooTurnIn], Field(max_length=12)] = []


class RooActionOut(Api):
    """A change Rico offers. The app asks the traveller before doing it."""

    type: Literal["late", "done", "left", "skip", "move", "duration", "time", "add", "replan", "undo", "why", "summary", "theme"]
    task_id: str | None = None
    minutes: int | None = None
    time: str | None = None
    day: date | None = None
    text: str | None = None
    theme: Literal["light", "dark", "system"] | None = None


class RooOut(Api):
    reply: str
    action: RooActionOut | None = None


# ---------- Roo, the agent ----------


class RooAgentIn(PostBody):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    #: The conversation so far, oldest first; the app sends the last few turns.
    history: Annotated[list[RooTurnIn], Field(max_length=12)] = []
    #: The trip on screen; none before the traveller has one (Roo can start one).
    trip_id: str | None = None
    #: "tourist": the traveller is new in the city and Rico is their local guide, recommending places to see, eat
    #: and do, then offering to plan the day. "debrief": they've just come out of a meeting (`meetingTaskId`) and tell
    #: Rico what happened; his card keeps the notes with it and schedules what was agreed. None: Rico looks after the
    #: day as usual.
    mode: Literal["tourist", "debrief"] | None = None
    meeting_task_id: Annotated[str, StringConstraints(min_length=1, max_length=40)] | None = None
    #: How the traveller is telling Rico, kept with a debrief's notes.
    source: Literal["voice", "chat", "sheet"] | None = None

    @model_validator(mode="after")
    def _meeting(self) -> RooAgentIn:
        if self.mode == "debrief" and not (self.meeting_task_id and self.trip_id):
            raise ValueError("A debrief names its trip and meeting (tripId, meetingTaskId)")
        return self


class RooStepOut(Api):
    """One thing Rico will do when the traveller taps Do all."""

    step_id: str
    tool: str
    #: "server" changes the trip; "phone" is done by the app itself (the theme, the voice, a screen, a message).
    kind: Literal["server", "phone"]
    label: str
    detail: str | None = None
    icon: str
    #: What the app needs for a phone step (the theme, the screen).
    args: dict = {}
    #: Simulated money: what it costs, what comes back, what goes in.
    cost_inr: int | None = None
    refund_inr: int | None = None
    top_up_inr: int | None = None
    #: Added by Roo itself, such as planning the day after adding tasks to it.
    auto: bool = False


class RooProposalOut(Api):
    proposal_id: str
    trip_id: str | None
    steps: list[RooStepOut]
    total_cost_inr: int
    #: What Undo can't take back (money added, a new trip).
    final: list[str] = []
    expires_at: datetime


class RooAskOut(Api):
    question: str
    options: list[str]


class RooPlaceOut(Api):
    """A place Rico shows as the traveller's guide: why go, a photo, and where it is."""

    name: str
    #: Rico's line on why to go.
    why: str
    #: What it is, from OpenStreetMap ("museum", "restaurant, south indian").
    what: str | None = None
    #: Opening hours and entry price, as the city's travel guide gives them.
    hours: str | None = None
    price: str | None = None
    lat: float | None = None
    lng: float | None = None
    #: How far it is from where they're staying, in a straight line.
    km: float | None = None
    #: A photograph of it from Google Maps or Wikimedia Commons, shown with its credit.
    photo: PlacePhotoOut | None = None
    #: Where Rico read about it: "Google Maps", "Wikivoyage", "OpenStreetMap", "Reroute" or "the web".
    source: str
    #: From Google Maps (with a Google Maps key): its rating out of 5 and how many rated it, whether it's open now,
    #: today's opening hours, its page on Google Maps and Google's ID for it (for the way there).
    rating: float | None = None
    ratings: int | None = None
    open_now: bool | None = None
    today_hours: str | None = None
    maps_url: str | None = None
    google_place_id: str | None = None


class RooPlacesOut(Api):
    #: A route to follow in this order (first this, then that), or ideas to choose from.
    route: bool = False
    places: list[RooPlaceOut]


class RooSourceOut(Api):
    """A web page Rico read to answer."""

    title: str
    url: str


class RooAgentOut(Api):
    reply: str
    #: What Roo looked at to answer, in words ("Read your day").
    reads: list[str] = []
    #: A question with answers to tap, when a detail is missing.
    ask: RooAskOut | None = None
    #: The changes Roo proposes, all on one card. Nothing has changed yet.
    proposal: RooProposalOut | None = None
    #: Places Rico shows as cards with photos, as the traveller's guide.
    places: RooPlacesOut | None = None
    #: The web pages Rico read to answer.
    sources: list[RooSourceOut] = []


class RooStepResultOut(Api):
    step_id: str
    status: Literal["done", "failed", "skipped", "phone"]
    message: str = ""


class RooRunOut(Api):
    proposal_id: str
    state: Literal["done", "partial", "failed", "undone"]
    #: The trip the card changed (a new one, if it started one).
    trip_id: str | None
    steps: list[RooStepResultOut]
    #: Steps the app does itself, in order.
    phone: list[RooStepOut] = []
    summary: str
    can_undo: bool = False


class TrainClassOut(Api):
    code: str
    label: str
    fare_inr: int
    status: Literal["available", "rac", "wl"]
    availability: str


class TrainOptionOut(Api):
    train_no: str
    name: str
    origin: str
    destination: str
    departs: Hhmm
    arrives: Hhmm
    #: 1 when it arrives the next day.
    arrives_next_day: int
    duration_min: int
    classes: list[TrainClassOut]
    #: Sample trains for the demo booking; not a real timetable.
    sample: bool = True


class CabOptionOut(Api):
    option_id: str
    #: Invented, simulated partners: RideNow (cars), AutoGo (autos), ZipBike (bikes).
    provider: Literal["ridenow", "autogo", "zipbike"]
    provider_label: str
    vehicle: Literal["bike", "auto", "mini", "sedan"]
    vehicle_label: str
    seats: int
    eta_min: int
    fare_inr: int


class PassengerIn(Api):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    age: int = Field(ge=1, le=120)


class FlightFareOut(Api):
    cabin: Literal["economy", "business"]
    label: str
    fare_inr: int
    seats_left: int


class FlightOptionOut(Api):
    flight_no: str
    airline: str
    origin: str
    destination: str
    origin_city: str
    destination_city: str
    date: date
    departs: str
    arrives: str
    arrives_next_day: int
    duration_min: int
    stops: int
    fares: list[FlightFareOut]


class AirportOut(Api):
    code: str
    city: str
    name: str


class BookingIn(PostBody):
    kind: Literal["train", "cab", "flight", "ticket"]
    #: Train: the task the ticket is for, where to, which train and class, and who travels.
    task_id: str | None = None
    destination: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)] | None = None
    train_no: str | None = None
    travel_class: Literal["SL", "3A", "2A", "1A", "CC"] | None = None
    passengers: list[PassengerIn] = Field(default_factory=list, max_length=6)
    #: Cab: the stop the leg goes to (a task ID, or "end") and the chosen option. Ticket: "entry" or "guided".
    to_id: str | None = None
    option_id: str | None = None
    #: Ticket: entry tickets to a sight (a place in the trip's city), for a day of the trip, for this many people
    #: (one when left out).
    place_id: str | None = None
    visit_date: date | None = None
    visitors: Annotated[int, Field(ge=1, le=10)] | None = None
    #: Flight: airports (IATA codes), the day, the flight and the cabin (plus passengers above).
    origin: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")] | None = None
    flight_to: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")] | None = None
    flight_date: date | None = None
    flight_no: str | None = None
    cabin: Literal["economy", "business"] | None = None


class BookingOut(Api):
    booking_id: str
    trip_id: str
    kind: Literal["train", "cab", "flight", "ticket"]
    task_id: str | None
    to_id: str | None
    provider: str
    status: Literal["confirmed", "cancelled"]
    #: The PNR for a train or a flight, the ride ID for a cab, the ticket number for entry tickets.
    reference: str
    fare_inr: int
    details: dict
    created_at: datetime
    #: Always true: a simulated booking. Nothing real is booked or charged.
    demo: bool = True


class VoiceOut(Api):
    voice_id: str
    label: str


class SpeechWordOut(Api):
    """One spoken word and when it's said, from the start of the clip."""

    text: str
    offset_ms: int
    duration_ms: int


class SpeechTimedOut(Api):
    """A clip and its word timings together, so Rico's mouth can follow the words."""

    #: The MP3, base64-encoded.
    audio: str
    mime: str = "audio/mpeg"
    duration_ms: int
    words: list[SpeechWordOut]


class RoadPathOut(Api):
    #: [lng, lat] pairs along the roads; just the two ends when `source` is "line".
    coords: list[list[float]]
    distance_m: int
    duration_s: int
    source: Literal["road", "line"]


class TaskDraftOut(Api):
    title: str
    place_text: str
    place_id: str | None = None
    #: The place matched to `place_text`, to show; null when nothing matched and the traveller must choose.
    place: PlaceOut | None = None
    duration_min: int
    fixed_start: datetime | None = None
    window: WindowOut | None = None
    priority: Literal[1, 2, 3] = 2
    source: Literal["calendar", "ai_helper"]


class DemoClockIn(PostBody):
    now: datetime

    @model_validator(mode="after")
    def _tz(self) -> DemoClockIn:
        if self.now.tzinfo is None:
            raise ValueError("now needs a UTC offset")
        return self


# ---------- live translation ----------

#: A language Google's translation model speaks, as a BCP-47 code ("hi", "en", "pt-BR", "zh-Hans").
LanguageCode = Annotated[str, StringConstraints(pattern=r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")]


class TranslateLiveIn(PostBody):
    """One direction of a two-way conversation: speech in either language of `pair` is heard, and what isn't
    already in `into` is spoken in `into`. The app asks for both directions."""

    pair: Annotated[list[LanguageCode], Field(min_length=2, max_length=2)]
    into: LanguageCode
    #: Google's resumption handle from the session this one replaces (its connection was moved on, or dropped), so
    #: the conversation carries on where it was.
    resume: Annotated[str, StringConstraints(min_length=1, max_length=512, pattern=r"^[A-Za-z0-9._:/-]+$")] | None = None

    @model_validator(mode="after")
    def _languages(self) -> TranslateLiveIn:
        if self.pair[0] == self.pair[1]:
            raise ValueError("The two languages must differ")
        if self.into not in self.pair:
            raise ValueError("into must be one of the pair")
        return self


class TranslateLiveOut(Api):
    """A pass for one realtime translation session. The app connects to `url` with `token` as access_token and
    sends a setup naming `model`; the languages are locked into the pass."""

    token: str
    url: str
    model: str
    into: str
    expires_at: datetime
