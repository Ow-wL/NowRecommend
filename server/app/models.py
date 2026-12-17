import uuid
from datetime import datetime

from pgvector.sqlalchemy import Vector
from datetime import date

from sqlalchemy import ARRAY, JSON, BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Identity, Index, Integer, Text, Uuid, false, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Fixed by the migration (vector(768)); settings.embedding_dim must match.
EMBEDDING_DIM = 768
# Tables migrations create for operations, not for the app, so they have no model: autogenerate and `alembic check`
# (server-ci.yml) skip them instead of proposing to drop them (alembic/env.py). items_price_backup: the price values
# 0003 removed, kept so `app.cli.migrate --downgrade 0002` can restore them.
UNMANAGED_TABLES = frozenset({"items_price_backup"})


class Base(DeclarativeBase):
    pass


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (
        CheckConstraint("category IN ('food','music')", name="items_category"),
        CheckConstraint("status IN ('draft','reviewed','rejected')", name="items_status"),
        CheckConstraint("source IN ('seed','ai_draft','user_request','open_data')", name="items_source"),
        Index("items_unique_name", "category", text("lower(name)"), text("coalesce(lower(artist), '')"), unique=True),
        Index("items_ingredients", "ingredients", postgresql_using="gin"),
        Index("items_tags", "tags", postgresql_using="gin"),
        Index("items_release_year", "category", "release_year"),
    )

    # Existing ids (f01, m01…) are kept so browser-stored tastes and history keep matching.
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    category: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    artist: Mapped[str | None] = mapped_column(Text)
    subtitle: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text))
    ingredients: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    emoji: Mapped[str] = mapped_column(Text)
    color: Mapped[str] = mapped_column(Text)
    release_year: Mapped[int | None] = mapped_column(Integer)  # music: earliest year the store lists
    parent_id: Mapped[str | None] = mapped_column(Text)  # food: the general dish a detail menu belongs to (뿌링클 → 치킨)
    status: Mapped[str] = mapped_column(Text, server_default="draft")
    source: Mapped[str] = mapped_column(Text)
    ai_fields: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    review_notes: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")  # warnings for the reviewer
    embedding: Mapped[list[float] | None] = mapped_column(Vector(EMBEDDING_DIM))
    embedding_model: Mapped[str | None] = mapped_column(Text)
    embedding_hash: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # An admin took it out of recommendations (2026-11-26; status is kept); the catalog, retrieval and AI picks skip it.
    hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class NewSong(Base):
    """A new Korean song (app/new_songs.py). `state`: new (nobody listened), ready (an admin did; `tags` say how it sounds),
    skip (never recommended). `established`: the artist had earlier releases when it came out."""
    __tablename__ = "new_songs"
    __table_args__ = (
        CheckConstraint("state IN ('new','ready','skip')", name="new_songs_state"),
        CheckConstraint("source IN ('musicbrainz','own')", name="new_songs_source"),
        Index("new_songs_unique_name", text("lower(title)"), text("lower(artist)"), unique=True),
        Index("new_songs_state_released", "state", "released"),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    artist: Mapped[str] = mapped_column(Text)
    released: Mapped[date] = mapped_column(Date)
    established: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    state: Mapped[str] = mapped_column(Text, server_default="new")
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    source: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Notice(Base):
    """A notice the operator posts from the admin console (2026-12-18, migration 0016). `state`: draft (only admins see it) or
    published (everyone, from `show_from` on). `banner`: a line for the home screen, shown until `banner_until` (none: as
    long as the notice shows); `pinned` puts it first."""
    __tablename__ = "notices"
    __table_args__ = (
        CheckConstraint("state IN ('draft','published')", name="notices_state"),
        Index("notices_state_show_from", "state", "show_from"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    banner: Mapped[str] = mapped_column(Text, server_default="")
    state: Mapped[str] = mapped_column(Text, server_default="draft")
    pinned: Mapped[bool] = mapped_column(Boolean, server_default=false())
    show_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    banner_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class RecommendationLog(Base):
    __tablename__ = "recommendation_logs"
    __table_args__ = (CheckConstraint("mode IN ('rag','retrieval_only')", name="logs_mode"), Index("recommendation_logs_created_at", "created_at"))

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    category: Mapped[str] = mapped_column(Text)
    raw_text: Mapped[str | None] = mapped_column(Text)
    conditions: Mapped[dict] = mapped_column(JSONB)
    params: Mapped[dict] = mapped_column(JSONB)
    candidate_ids: Mapped[list[str]] = mapped_column(ARRAY(Text))
    candidate_scores: Mapped[dict] = mapped_column(JSONB)
    result_ids: Mapped[list[str]] = mapped_column(ARRAY(Text))
    mode: Mapped[str] = mapped_column(Text)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)


class User(Base):
    """An account (2026-11-02). `store` is the browser store (src/domain.ts Store) as the client last uploaded it, so
    tastes, favourites, history and presets follow the account across devices; the server only checks its size.
    JSON on SQLite so the auth routes can be tested without PostgreSQL (tests/test_auth.py)."""
    __tablename__ = "users"
    __table_args__ = (Index("users_email", "email", unique=True), Index("users_created_at", "created_at"))

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(Text)  # normalized: trimmed, lower case
    name: Mapped[str] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text)
    store: Mapped[dict | None] = mapped_column(JSONB().with_variant(JSON(), "sqlite"))
    store_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # +1 on every saved upload. An upload names the version it was built on, so a device that missed another's save is
    # refused instead of overwriting it (routes/auth.py write_store).
    store_version: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_admin: Mapped[bool] = mapped_column(Boolean, server_default=false())  # set only by app.cli.admin
    # Every session token carries this number; raising it (a new password, "sign out everywhere") ends the tokens before.
    token_version: Mapped[int] = mapped_column(Integer, server_default="0")
    # Which version of the terms and privacy policy the person agreed to at sign-up, and when (src/legal.ts LEGAL_VERSION).
    # NULL for accounts made before 2026-11-17.
    terms_version: Mapped[str | None] = mapped_column(Text)
    terms_agreed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # When the address was shown to be this person's: the link of the confirmation mail was opened, or a reset link was
    # used (2026-11-18). NULL: not confirmed, and with EMAIL_VERIFICATION on, the account does not sign in.
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # An admin stopped the account (terms: 이용 제한, 2026-11-26): no token is accepted, no sign-in or reset (routes/auth.py).
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suspended_reason: Mapped[str | None] = mapped_column(Text)


class UsageDaily(Base):
    """One counter per day and bucket (app/budget.py): the service's model calls, one caller's requests, one address's sign-ups."""
    __tablename__ = "usage_daily"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    bucket: Mapped[str] = mapped_column(Text, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, server_default="0")


class Report(Base):
    """An error someone flagged on a card (routes/reports.py). The name is kept as it was, as an AI pick's row may go away."""
    __tablename__ = "reports"
    __table_args__ = (
        CheckConstraint("kind IN ('wrong_image','wrong_info','not_exist','other')", name="reports_kind"),
        CheckConstraint("status IN ('open','resolved','dismissed')", name="reports_status"),
        Index("reports_status_created", "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    item_id: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    item_name: Mapped[str] = mapped_column(Text)
    item_subtitle: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, server_default="")
    status: Mapped[str] = mapped_column(Text, server_default="open")
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Feedback(Base):
    """What someone told the service from its "의견 보내기" (routes/feedback.py, 2026-11-18). Kept a year (retention.py).
    Not tied to an account: the only way back to the person is the address they chose to write, if any."""
    __tablename__ = "feedback"
    __table_args__ = (
        CheckConstraint("kind IN ('praise','problem','idea','other')", name="feedback_kind"),
        CheckConstraint("status IN ('new','done')", name="feedback_status"),
        Index("feedback_created", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    kind: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    contact: Mapped[str | None] = mapped_column(Text)  # an address to answer to, only if the person gave one
    page: Mapped[str] = mapped_column(Text, server_default="")
    app_version: Mapped[str] = mapped_column(Text, server_default="")
    # Whether an admin dealt with it, and a note only admins read (2026-11-26, migration 0014).
    status: Mapped[str] = mapped_column(Text, server_default="new")
    handled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str] = mapped_column(Text, server_default="")


class AccessLog(Base):
    """An address and when it came in (2026-11-24, migration 0013): a visit, sign-up, login or recommendation. Kept 30
    days (retention.py) for looking into abuse and failures, as the privacy policy's 접속 기록 says; not linked to an account."""
    __tablename__ = "access_log"
    __table_args__ = (Index("access_log_at", "at"), Index("access_log_address", "address", "at"))
    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), Identity(), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    address: Mapped[str] = mapped_column(Text)
    event: Mapped[str] = mapped_column(Text)


class StatsDaily(Base):
    """How many times a day something happened (stats.py, 2026-11-23): a feature used, a browser's first visit of the day.
    Counts only; nothing names a person, a browser or an address."""
    __tablename__ = "stats_daily"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    name: Mapped[str] = mapped_column(Text, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, server_default="0")


class AdminAudit(Base):
    """What an admin did from the admin console (2026-11-26, migration 0014): suspending an account, ending its sign-ins,
    hiding an item, settling feedback, and each look at one member or one address. Kept two years (retention.py). The actor's address is copied so the record still says
    who acted after that account is gone."""
    __tablename__ = "admin_audit"
    __table_args__ = (Index("admin_audit_at", "at"), Index("admin_audit_target", "target_type", "target_id"))

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), Identity(), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    actor_email: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)
    target_type: Mapped[str] = mapped_column(Text)
    target_id: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text, server_default="")
    detail: Mapped[dict] = mapped_column(JSONB().with_variant(JSON(), "sqlite"), server_default=text("'{}'"))
