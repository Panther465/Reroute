"""Reroute tables (public schema). Raasta's tables live in their own schema and are never read from here."""

from __future__ import annotations

import secrets
from datetime import date, datetime

from geoalchemy2 import Geography
from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

JsonB = JSON().with_variant(JSONB(), "postgresql")


def new_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(6)}"


class User(Base):
    __tablename__ = "users"

    user_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("usr"))
    google_sub: Mapped[str | None] = mapped_column(String(255), unique=True)
    email: Mapped[str] = mapped_column(String(320))
    name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(20), default="traveller")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    #: A scrypt hash (app.security.hash_password), for an account made with email and password.
    password_hash: Mapped[str | None] = mapped_column(Text)
    #: When the traveller proved they own the email (a link we sent, or Google saying so). Null until then.
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: The last password change or reset: access tokens issued before it are refused, so it signs out everywhere.
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EmailToken(Base):
    """A link we emailed: to verify an address or to reset a password. Only its hash is kept, and it works once."""

    __tablename__ = "email_tokens"

    token_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("eml"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    #: "verify" or "reset".
    purpose: Mapped[str] = mapped_column(String(10))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    #: The address it went to: a link for an old address verifies nothing once the account's email changes.
    email: Mapped[str] = mapped_column(String(320))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PushDevice(Base):
    """A phone that gets the traveller's alerts as push notifications (the Android app, through Firebase).

    One row per Firebase token: the phone belongs to whoever registered it last, so after someone else signs
    in on it, the earlier traveller's alerts stop arriving there.
    """

    __tablename__ = "push_devices"

    #: The SHA-256 of the token, which the app can work out for itself to remove the phone again.
    device_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    #: The sign-in that registered it (refresh token family): when that ends, so do the phone's pushes.
    family_id: Mapped[str | None] = mapped_column(String(40), index=True)
    token: Mapped[str] = mapped_column(Text)
    platform: Mapped[str] = mapped_column(String(12))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WalletEntry(Base):
    """Simulated money in or out of a traveller's wallet. The balance is the sum of the entries."""

    __tablename__ = "wallet_entries"

    entry_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("wal"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    amount_inr: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(12))
    label: Mapped[str] = mapped_column(String(200))
    booking_id: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    token_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("rt"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    family_id: Mapped[str] = mapped_column(String(40), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CityRow(Base):
    """A city or town beyond the built-in ones, kept the first time someone picks it (app/cities.py)."""

    __tablename__ = "cities"

    slug: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    state: Mapped[str | None] = mapped_column(String(80))
    utc_offset: Mapped[str] = mapped_column(String(6), default="+05:30")
    #: The area place search and trips stay inside: OpenStreetMap's outline of the city, with a margin.
    west: Mapped[float] = mapped_column(Float)
    south: Mapped[float] = mapped_column(Float)
    east: Mapped[float] = mapped_column(Float)
    north: Mapped[float] = mapped_column(Float)
    osm_id: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Place(Base):
    """A place to plan with: a sample place, one found on OpenStreetMap, or one a traveller added.

    A traveller's own place (`owner_id`) is theirs alone until they share it and a moderator approves it;
    then everyone can find it, though never its note. Deleted while a trip still goes there, it stays for
    that trip only (status "deleted").
    """

    __tablename__ = "places"
    #: The moderators' queue: shared places waiting for a decision, oldest first.
    __table_args__ = (Index("ix_places_waiting", "created_at", postgresql_where=text("status = 'pending'")),)

    place_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    city_slug: Mapped[str] = mapped_column(String(40), index=True)
    name: Mapped[str] = mapped_column(String(200))
    area: Mapped[str] = mapped_column(String(120))
    location: Mapped[object] = mapped_column(Geography(geometry_type="POINT", srid=4326))
    lng: Mapped[float] = mapped_column(Float)
    lat: Mapped[float] = mapped_column(Float)
    osm_id: Mapped[str | None] = mapped_column(String(40))
    sample: Mapped[bool] = mapped_column(Boolean, default=False)
    #: Who added it; null for every other place, and for one that outlived its owner in other travellers' trips.
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    #: food, stay, sight, shop, transit or other: set for every place a traveller added, and only for those.
    category: Mapped[str | None] = mapped_column(String(10))
    #: The owner's own note. Nobody else sees it, moderators included.
    note: Mapped[str | None] = mapped_column(String(280))
    #: private, pending (shared, waiting for a moderator), approved (everyone sees it), rejected (still the
    #: owner's) or deleted (kept only for the trips that go there). Null for every other place.
    status: Mapped[str | None] = mapped_column(String(10))
    reject_reason: Mapped[str | None] = mapped_column(String(200))
    reviewed_by: Mapped[str | None] = mapped_column(ForeignKey("users.user_id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Trip(Base):
    __tablename__ = "trips"

    trip_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("trip"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.user_id", ondelete="CASCADE"), index=True)
    city_slug: Mapped[str] = mapped_column(String(40))
    city_name: Mapped[str] = mapped_column(String(80))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    utc_offset: Mapped[str] = mapped_column(String(6), default="+05:30")
    stay_place_id: Mapped[str] = mapped_column(ForeignKey("places.place_id"))
    stay_label: Mapped[str] = mapped_column(String(200))
    sample: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    tasks: Mapped[list[Task]] = relationship(back_populates="trip", order_by="Task.created_at", cascade="all, delete-orphan")


class Task(Base):
    __tablename__ = "tasks"

    task_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("task"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    place_id: Mapped[str] = mapped_column(ForeignKey("places.place_id"))
    duration_min: Mapped[int] = mapped_column(Integer)
    fixed_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opens_at: Mapped[str | None] = mapped_column(String(5))
    closes_at: Mapped[str | None] = mapped_column(String(5))
    #: The trip day the task is planned for now. A moved task gets the next day.
    day: Mapped[date] = mapped_column(Date)
    #: The day the traveller asked for, so an Undo can bring a moved task back.
    planned_day: Mapped[date] = mapped_column(Date)
    #: The plan that moved or skipped this task, if any.
    changed_by_plan_id: Mapped[str | None] = mapped_column(String(40))
    priority: Mapped[int] = mapped_column(Integer, default=2)
    state: Mapped[str] = mapped_column(String(20), default="planned")
    hours_unknown: Mapped[bool] = mapped_column(Boolean, default=False)
    #: What was said and agreed at a meeting (services/meetings.py): a summary, action items and the follow-ups
    #: scheduled from it, as the API sends them (camelCase). None until saved.
    notes: Mapped[dict | None] = mapped_column(JsonB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    trip: Mapped[Trip] = relationship(back_populates="tasks")
    place: Mapped[Place] = relationship(lazy="joined")


class Plan(Base):
    """An immutable plan version. Only `status` (and `activated_at`) may change; a trigger enforces it."""

    __tablename__ = "plans"
    __table_args__ = (
        UniqueConstraint("trip_id", "version", name="uq_plans_trip_version"),
        Index("uq_plans_one_active", "trip_id", unique=True, postgresql_where=text("status = 'active'")),
    )

    plan_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("plan"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    #: Null while proposed; set when the plan becomes active.
    version: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20))
    trigger: Mapped[str] = mapped_column(String(20))
    checkin_id: Mapped[str | None] = mapped_column(String(40))
    inputs_hash: Mapped[str] = mapped_column(String(64))
    rule_version: Mapped[str] = mapped_column(String(10))
    travel_time_snapshot_id: Mapped[str] = mapped_column(String(80))
    inputs: Mapped[dict] = mapped_column(JsonB)
    legs: Mapped[list] = mapped_column(JsonB)
    #: Legs already travelled before this version began, carried over for the timeline and summary.
    done_legs: Mapped[list] = mapped_column(JsonB, default=list)
    moved: Mapped[list] = mapped_column(JsonB, default=list)
    travel_min: Mapped[int] = mapped_column(Integer)
    fare_inr: Mapped[int] = mapped_column(Integer)
    wait_min: Mapped[int] = mapped_column(Integer)
    cost: Mapped[float] = mapped_column(Float)
    reason_codes: Mapped[list[str]] = mapped_column(ARRAY(String(40)).with_variant(JSON(), "sqlite"))
    explanation: Mapped[str] = mapped_column(Text)
    approximate: Mapped[bool] = mapped_column(Boolean, default=False)
    #: Proposed plans are re-plan options: their option fields and the open option set they belong to.
    option_set_id: Mapped[str | None] = mapped_column(String(40), index=True)
    option_id: Mapped[str | None] = mapped_column(String(20))
    option: Mapped[dict | None] = mapped_column(JsonB)
    #: Why this plan: the leg choices and the other days the planner weighed (planner/insight.py), saved
    #: with the plan so the API only reads it.
    insight: Mapped[dict | None] = mapped_column(JsonB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlanLeg(Base):
    """Legs of a plan, one row each, for querying and the summary. Written once with the plan."""

    __tablename__ = "plan_legs"

    plan_id: Mapped[str] = mapped_column(ForeignKey("plans.plan_id", ondelete="CASCADE"), primary_key=True)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[str | None] = mapped_column(String(40))
    mode: Mapped[str] = mapped_column(String(20))
    label: Mapped[str] = mapped_column(String(80))
    leave_by: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    arrive_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    travel_min: Mapped[int] = mapped_column(Integer)
    wait_min: Mapped[int] = mapped_column(Integer)
    fare_inr: Mapped[int] = mapped_column(Integer)
    transit_ref: Mapped[dict | None] = mapped_column(JsonB)


class Checkin(Base):
    __tablename__ = "checkins"
    __table_args__ = (UniqueConstraint("trip_id", "idempotency_key", name="uq_checkins_idempotency"),)

    checkin_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("chk"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(10))
    delay_min: Mapped[int | None] = mapped_column(Integer)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    idempotency_key: Mapped[str] = mapped_column(String(128))
    result: Mapped[dict | None] = mapped_column(JsonB)


class Booking(Base):
    """A simulated train ticket, flight or cab ride (a demo: nothing real is booked; the wallet's simulated money pays)."""

    __tablename__ = "bookings"

    booking_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("bkg"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    #: The task a train ticket is for, or the stop a cab ride goes to (a task ID, or "end").
    task_id: Mapped[str | None] = mapped_column(String(40))
    to_id: Mapped[str | None] = mapped_column(String(40))
    provider: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(12), default="confirmed")
    reference: Mapped[str] = mapped_column(String(20))
    fare_inr: Mapped[int] = mapped_column(Integer)
    details: Mapped[dict] = mapped_column(JsonB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ShareLink(Base):
    __tablename__ = "share_links"

    share_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("shr"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RerouteLog(Base):
    __tablename__ = "reroute_log"

    log_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("log"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(String(20))
    text: Mapped[str] = mapped_column(Text)
    automatic: Mapped[bool] = mapped_column(Boolean, default=False)
    plan_id: Mapped[str | None] = mapped_column(String(40))
    previous_plan_id: Mapped[str | None] = mapped_column(String(40))
    reason_codes: Mapped[list[str]] = mapped_column(ARRAY(String(40)).with_variant(JSON(), "sqlite"), default=list)
    undone_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExpenseClaim(Base):
    """A claim for reimbursement: the expenses sent to the office together, then marked paid back."""

    __tablename__ = "expense_claims"

    claim_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("clm"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    #: Short and readable, for the office: "RR-7Q4K2M".
    reference: Mapped[str] = mapped_column(String(20), unique=True)
    #: submitted, then reimbursed.
    status: Mapped[str] = mapped_column(String(12), default="submitted")
    total_paise: Mapped[int] = mapped_column(Integer)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reimbursed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Expense(Base):
    """Money spent on a trip. Amounts are in paise, as on a receipt (the rest of the API rounds to rupees).

    A traveller adds one by hand, from a typed line or a receipt; others come by themselves (`source`): a
    booking (exact, paid from the wallet) and each leg's fare in the plan (an estimate until confirmed).
    Those stay in step with the trip until the traveller changes one (`edited`) or puts it aside (`dismissed`).
    """

    __tablename__ = "expenses"
    __table_args__ = (Index("uq_expenses_source", "trip_id", "source_ref", unique=True, postgresql_where=text("source_ref IS NOT NULL")),)

    expense_id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("exp"))
    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    #: transport, stay, food, tickets, communication, office, client or other.
    category: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(120))
    merchant: Mapped[str | None] = mapped_column(String(80))
    note: Mapped[str | None] = mapped_column(String(500))
    amount_paise: Mapped[int] = mapped_column(Integer)
    #: GST included in the amount, and the seller's GSTIN, for the office's input tax credit.
    tax_paise: Mapped[int | None] = mapped_column(Integer)
    gstin: Mapped[str | None] = mapped_column(String(15))
    #: cash, card, upi, wallet (Reroute's) or company (paid by the office directly).
    payment: Mapped[str] = mapped_column(String(10))
    #: Claimed back from the office. Off for something personal, or paid by the company.
    reimbursable: Mapped[bool] = mapped_column(Boolean, default=True)
    #: manual, receipt, booking or plan.
    source: Mapped[str] = mapped_column(String(10), default="manual")
    source_ref: Mapped[str | None] = mapped_column(String(160))
    #: A plan's fare, not yet confirmed as what was paid.
    estimate: Mapped[bool] = mapped_column(Boolean, default=False)
    edited: Mapped[bool] = mapped_column(Boolean, default=False)
    dismissed: Mapped[bool] = mapped_column(Boolean, default=False)
    claim_id: Mapped[str | None] = mapped_column(ForeignKey("expense_claims.claim_id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ExpenseReceipt(Base):
    """The photo of a receipt, kept with its expense (at most a few hundred kilobytes once the phone shrinks it)."""

    __tablename__ = "expense_receipts"

    expense_id: Mapped[str] = mapped_column(ForeignKey("expenses.expense_id", ondelete="CASCADE"), primary_key=True)
    content_type: Mapped[str] = mapped_column(String(20))
    data: Mapped[bytes] = mapped_column(LargeBinary)
    size: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ExpenseBudget(Base):
    """A trip's budget and the office's rules: amounts in paise, each optional."""

    __tablename__ = "expense_budgets"

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.trip_id", ondelete="CASCADE"), primary_key=True)
    total_paise: Mapped[int | None] = mapped_column(Integer)
    daily_paise: Mapped[int | None] = mapped_column(Integer)
    #: The most a day for some categories ({"food": 80000}), as many offices set for meals.
    category_daily_paise: Mapped[dict] = mapped_column(JsonB, default=dict)
    #: Receipts are needed above this (₹500 unless changed).
    receipt_over_paise: Mapped[int] = mapped_column(Integer, default=50000)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
