"""Database schema. Amounts are integer centavos; timestamps are timestamptz (UTC)."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    PrimaryKeyConstraint,
    Sequence,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Source of the pey `numRef` sent when a stall's QR is created.
stall_numref_seq = Sequence("stall_numref_seq", start=1)

WEBHOOK_STATUSES = ("processed", "duplicate", "unmatched", "ignored_type", "needs_review")
PAYMENT_SOURCES = ("webhook", "reconciliation")

# Pilón rule limits (SPEC 02 section 5.1 and 5.6). The database enforces the
# structural ones; the owner API enforces the full ranges.
PILON_EVERY_MIN = 2
PILON_EVERY_MAX = 20
PILON_EVERY_DEFAULT = 5

# Webhook payments belong to the moment we received them; recovered ones to the
# moment pey says they were paid (migration 0003).
BOOKED_AT_SQL = "CASE WHEN source = 'reconciliation' THEN coalesce(paid_at, received_at) ELSE received_at END"


# A stall's bank account status (SPEC 10). "legacy": created before stage 10 or
# by the admin; charges through the API key's default account, never touched.
BANK_NONE = "none"
BANK_PENDING = "pending"
BANK_PROCESSING = "processing"
BANK_ACTIVE = "active"
BANK_ERROR = "error"
BANK_LEGACY = "legacy"
BANK_IN_REVIEW = (BANK_PENDING, BANK_PROCESSING)


def can_charge(stall: "Stall") -> bool:
    """Only an active or legacy stall with a QR has a cartel, a QR page and a Caja."""
    return (stall.bank_status or BANK_LEGACY) in (BANK_ACTIVE, BANK_LEGACY) and bool(stall.qr_string)


class Base(DeclarativeBase):
    pass


class Stall(Base):
    __tablename__ = "stalls"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    caja_token: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    account_holder_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Null only for a self-registered stall whose bank account is not ACTIVE yet
    # (SPEC 10): it cannot charge until then.
    pey_qr_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    qr_string: Mapped[str | None] = mapped_column(Text, nullable=True)
    # The merchant's own account registered with pey (SPEC 10). Null for "legacy"
    # stalls, which charge through the API key's default account.
    pey_bank_account_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # Private link of the stall's owner (/dueno/{owner_token}), 128 random bits.
    owner_token: Mapped[str] = mapped_column(String(64), nullable=False)
    # Pilón rule. Changes apply to payments inserted afterwards (snapshot on payments).
    pilon_enabled: Mapped[bool] = mapped_column(Boolean, server_default="true", nullable=False)
    pilon_every: Mapped[int] = mapped_column(Integer, server_default=str(PILON_EVERY_DEFAULT), nullable=False)
    pilon_say_progress: Mapped[bool] = mapped_column(Boolean, server_default="true", nullable=False)
    # Null: every purchase counts. Otherwise the minimum amount, in centavos.
    pilon_min_centavos: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The owner who logs in with a cell phone (SPEC 09). Null: the owner link
    # (/dueno/{owner_token}) still opens the panel, as before.
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("owners.id"), nullable=True)
    # Bank account (SPEC 10, migration 0006). `account_holder_name` holds the
    # holder; never a full CLABE, only its last 4 digits.
    bank_status: Mapped[str | None] = mapped_column(String(16), server_default=BANK_LEGACY, nullable=True)
    clabe_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    bank_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    # pey's errorMessage, for the admin only.
    bank_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    bank_submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    bank_activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    bank_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    bank_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    bank_consent_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # "Para empezar" checklist (SPEC 10 section 5).
    cartel_opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    pilon_saved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("owner_token", name="uq_stalls_owner_token"),
        CheckConstraint(
            "bank_status IS NULL OR bank_status IN ('none', 'pending', 'processing', 'active', 'error', 'legacy')",
            name="ck_stalls_bank_status",
        ),
        CheckConstraint("clabe_last4 IS NULL OR clabe_last4 ~ '^[0-9]{4}$'", name="ck_stalls_clabe_last4"),
        CheckConstraint(
            f"pilon_every BETWEEN {PILON_EVERY_MIN} AND {PILON_EVERY_MAX}", name="ck_stalls_pilon_every"
        ),
        CheckConstraint(
            "pilon_min_centavos IS NULL OR pilon_min_centavos > 0", name="ck_stalls_pilon_min_centavos"
        ),
    )


class Owner(Base):
    """A stall owner who logs in with a cell phone and an SMS code (SPEC 09).

    One owner can own several stalls; a stall has at most one owner.
    """

    __tablename__ = "owners"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    # "+52" and 10 digits.
    phone_e164: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OwnerSession(Base):
    """A logged-in phone. Only the SHA-256 of the cookie's token is stored."""

    __tablename__ = "owner_sessions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("owners.id"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LoginCodeRequest(Base):
    """One "Mandarme el código", kept for the rate limits (SPEC 09)."""

    __tablename__ = "login_code_requests"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    phone_e164: Mapped[str] = mapped_column(String(16), nullable=False)
    ip: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


# Caja links per stall (SPEC 06 section 2.1): one row per worker's phone.
DEVICES_MAX = 5


class Device(Base):
    """One Caja link of a stall. Deleting is soft: the row keeps its number and
    token, so the number is never handed out again and the token never works again.
    """

    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    stall_id: Mapped[int] = mapped_column(ForeignKey("stalls.id"), nullable=False)
    # "Caja N": 1, 2, 3… per stall, never reused (the next is the highest ever + 1).
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    # The Caja link's key (/caja/{token}), 128 random bits like stalls.caja_token.
    token: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, server_default="true", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # When its live stream last connected (and at most once a minute while it stays).
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("stall_id", "number", name="uq_devices_stall_number"),
        CheckConstraint("number >= 1", name="ck_devices_number"),
    )


class WebhookEvent(Base):
    __tablename__ = "webhook_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    webhook_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    event_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payload_redacted: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    # Names only, never values (for the payload investigation in SPEC 8.4).
    header_names: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False)

    __table_args__ = (
        CheckConstraint(
            "status IN ('processed', 'duplicate', 'unmatched', 'ignored_type', 'needs_review')",
            name="ck_webhook_events_status",
        ),
    )


class WebhookRejection(Base):
    __tablename__ = "webhook_rejections"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    remote_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    stall_id: Mapped[int] = mapped_column(ForeignKey("stalls.id"), nullable=False)
    # Null for payments recovered by reconciliation (no webhook arrived).
    webhook_event_id: Mapped[int | None] = mapped_column(ForeignKey("webhook_events.id"), nullable=True)
    pey_transaction_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    tracking_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    amount_centavos: Mapped[int] = mapped_column(BigInteger, nullable=False)
    bank_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    bank_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    payer_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Pilón snapshot taken when the payment is inserted; never recomputed (ADR-12).
    # pilon_position and pilon_every are null when the payment was not counted.
    pilon_position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pilon_every: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pilon_reward: Mapped[bool] = mapped_column(Boolean, server_default="false", nullable=False)
    source: Mapped[str] = mapped_column(Text, server_default="webhook", nullable=False)
    # The moment the payment belongs to, for the owner's summary (SPEC 03 section
    # 4.2). Generated by Postgres from the same rule as the Caja's age rule
    # (`app.serializers.age_reference_at`); never written by the app.
    booked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), Computed(BOOKED_AT_SQL, persisted=True), nullable=False
    )
    # The amount charge whose QR was paid (SPEC 12, migration 0007); null for the
    # stall's fixed QR. Only for the Caja's "Cobrado": the payment is ordinary.
    amount_charge_id: Mapped[int | None] = mapped_column(ForeignKey("amount_charges.id"), nullable=True)

    __table_args__ = (
        CheckConstraint("source IN ('webhook', 'reconciliation')", name="ck_payments_source"),
    )


# Amount charges (SPEC 12 Part A): limits in centavos, the QR's life at pey and
# on the Caja, and how many a stall may create per hour.
AMOUNT_MIN_CENTAVOS = 100
AMOUNT_MAX_CENTAVOS = 9_999_999
AMOUNT_CHARGE_SECONDS = 600
AMOUNT_CHARGES_PER_HOUR = 60


class AmountCharge(Base):
    """A QR for an exact amount, created from a Caja and shown on its screen.

    pey has no cancel: `cancelled_at` is local only, and any payment to the QR
    is recorded like every other payment (`payments_count` counts them all).
    """

    __tablename__ = "amount_charges"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    stall_id: Mapped[int] = mapped_column(ForeignKey("stalls.id"), nullable=False)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id"), nullable=False)
    # Null only between the local insert and pey's answer.
    pey_qr_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    amount_centavos: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    first_paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payments_count: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint(
            f"amount_centavos BETWEEN {AMOUNT_MIN_CENTAVOS} AND {AMOUNT_MAX_CENTAVOS}",
            name="ck_amount_charges_amount",
        ),
        CheckConstraint("payments_count >= 0", name="ck_amount_charges_payments_count"),
    )


class PayerStallStats(Base):
    """One row per payer per stall (ADR-11). Updated in the payment's transaction."""

    __tablename__ = "payer_stall_stats"

    stall_id: Mapped[int] = mapped_column(ForeignKey("stalls.id"), nullable=False)
    payer_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    # Every payment, counted for the pilón or not (stage 3: new vs returning).
    payments_total: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    # Counted purchases toward the next pilón.
    count_since_reward: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    rewards_total: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    first_paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (PrimaryKeyConstraint("stall_id", "payer_fingerprint", name="pk_payer_stall_stats"),)


Index("ix_amount_charges_stall_created", AmountCharge.stall_id, AmountCharge.created_at)
Index("ix_login_code_requests_phone_created", LoginCodeRequest.phone_e164, LoginCodeRequest.created_at)
Index("ix_login_code_requests_ip_created", LoginCodeRequest.ip, LoginCodeRequest.created_at)
Index("ix_stalls_owner_id", Stall.owner_id)
Index("ix_stalls_bank_pending", Stall.id, postgresql_where=Stall.bank_status.in_(BANK_IN_REVIEW))
Index("ix_payments_stall_received", Payment.stall_id, Payment.received_at.desc())
Index("ix_payments_stall_fingerprint", Payment.stall_id, Payment.payer_fingerprint)
Index(
    "ix_payments_stall_booked",
    Payment.stall_id,
    Payment.booked_at,
    postgresql_include=["amount_centavos", "pilon_reward", "payer_fingerprint"],
)
Index("ix_payments_stall_payer_booked", Payment.stall_id, Payment.payer_fingerprint, Payment.booked_at)
