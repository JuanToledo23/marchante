"""Database schema. Amounts are integer centavos; timestamps are timestamptz (UTC)."""

from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    BigInteger,
    DateTime,
    ForeignKey,
    Index,
    Sequence,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Source of the pey `numRef` sent when a stall's QR is created.
stall_numref_seq = Sequence("stall_numref_seq", start=1)

WEBHOOK_STATUSES = ("processed", "duplicate", "unmatched", "ignored_type", "needs_review")


class Base(DeclarativeBase):
    pass


class Stall(Base):
    __tablename__ = "stalls"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    caja_token: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    account_holder_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    pey_qr_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    qr_string: Mapped[str] = mapped_column(Text, nullable=False)
    pey_bank_account_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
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
    webhook_event_id: Mapped[int] = mapped_column(ForeignKey("webhook_events.id"), nullable=False)
    pey_transaction_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    tracking_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    amount_centavos: Mapped[int] = mapped_column(BigInteger, nullable=False)
    bank_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    bank_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    payer_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


Index("ix_payments_stall_received", Payment.stall_id, Payment.received_at.desc())
Index("ix_payments_stall_fingerprint", Payment.stall_id, Payment.payer_fingerprint)
