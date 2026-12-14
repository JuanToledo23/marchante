"""stage 10 self-service signup and the merchant's bank account

Additive (SPEC 10): new nullable columns on `stalls`, plus `pey_qr_id` and
`qr_string` become nullable, because a self-registered stall has no QR until
pey says its bank account is ACTIVE. `bank_status` defaults to "legacy", so
every stall that exists now (and every stall the admin creates, which charges
through the API key's default account) is "legacy" and is never touched by the
bank account code. No column ever holds a full CLABE: only its last 4 digits.

Downgrade: drops exactly what this revision adds. The stalls that have no QR
(self-registered, not yet active: no payments, no devices) cannot satisfy the
old NOT NULL columns, so they are deleted first.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-14 12:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

BANK_STATUSES = ("none", "pending", "processing", "active", "error", "legacy")


def upgrade() -> None:
    op.add_column("stalls", sa.Column("bank_status", sa.String(length=16), server_default="legacy", nullable=True))
    op.add_column("stalls", sa.Column("clabe_last4", sa.String(length=4), nullable=True))
    op.add_column("stalls", sa.Column("bank_name", sa.Text(), nullable=True))
    op.add_column("stalls", sa.Column("bank_error_message", sa.Text(), nullable=True))
    op.add_column("stalls", sa.Column("bank_submitted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("stalls", sa.Column("bank_activated_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("stalls", sa.Column("bank_checked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("stalls", sa.Column("bank_consent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("stalls", sa.Column("bank_consent_version", sa.String(length=32), nullable=True))
    op.add_column("stalls", sa.Column("cartel_opened_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("stalls", sa.Column("pilon_saved_at", sa.DateTime(timezone=True), nullable=True))
    # Postgres fills existing rows with the default; said again for clarity.
    op.execute("UPDATE stalls SET bank_status = 'legacy' WHERE bank_status IS NULL")
    op.create_check_constraint(
        "ck_stalls_bank_status",
        "stalls",
        "bank_status IS NULL OR bank_status IN (" + ", ".join(f"'{s}'" for s in BANK_STATUSES) + ")",
    )
    op.create_check_constraint("ck_stalls_clabe_last4", "stalls", "clabe_last4 IS NULL OR clabe_last4 ~ '^[0-9]{4}$'")
    op.alter_column("stalls", "pey_qr_id", existing_type=sa.String(length=128), nullable=True)
    op.alter_column("stalls", "qr_string", existing_type=sa.Text(), nullable=True)
    op.create_index(
        "ix_stalls_bank_pending",
        "stalls",
        ["id"],
        postgresql_where=sa.text("bank_status IN ('pending', 'processing')"),
    )


def downgrade() -> None:
    op.drop_index("ix_stalls_bank_pending", table_name="stalls")
    op.execute("DELETE FROM devices WHERE stall_id IN (SELECT id FROM stalls WHERE pey_qr_id IS NULL)")
    op.execute("DELETE FROM stalls WHERE pey_qr_id IS NULL OR qr_string IS NULL")
    op.alter_column("stalls", "qr_string", existing_type=sa.Text(), nullable=False)
    op.alter_column("stalls", "pey_qr_id", existing_type=sa.String(length=128), nullable=False)
    op.drop_constraint("ck_stalls_clabe_last4", "stalls", type_="check")
    op.drop_constraint("ck_stalls_bank_status", "stalls", type_="check")
    for column in (
        "pilon_saved_at",
        "cartel_opened_at",
        "bank_consent_version",
        "bank_consent_at",
        "bank_checked_at",
        "bank_activated_at",
        "bank_submitted_at",
        "bank_error_message",
        "bank_name",
        "clabe_last4",
        "bank_status",
    ):
        op.drop_column("stalls", column)
