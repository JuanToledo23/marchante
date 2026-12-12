"""stage 6 devices: one Caja link per worker's phone

Additive only (SPEC 06 section 2.1): one new table; nothing existing is dropped,
renamed or retyped. Every existing stall gets its device 1 whose token is its
current `stalls.caja_token`, so every Caja link already handed out (the demo's
included) keeps working unchanged. `stalls.caja_token` stays and new stalls
still fill it with their first device's token, but access is checked through
this table only.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-11 10:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "devices",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("stall_id", sa.BigInteger(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("token", sa.String(length=64), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["stall_id"], ["stalls.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token"),
        sa.UniqueConstraint("stall_id", "number", name="uq_devices_stall_number"),
        sa.CheckConstraint("number >= 1", name="ck_devices_number"),
    )
    # Backfill: each stall's existing Caja link becomes its device 1, active.
    op.execute(
        "INSERT INTO devices (stall_id, number, token, active, created_at) "
        "SELECT id, 1, caja_token, true, created_at FROM stalls"
    )


def downgrade() -> None:
    op.drop_table("devices")
