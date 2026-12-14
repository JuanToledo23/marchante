"""stage 9 owner login: cell phone and SMS code

Additive only (SPEC 09): three new tables and one nullable column. Every
existing stall keeps `owner_id` null, so every owner link already handed out
keeps working until the admin links a phone to its stall. The downgrade drops
exactly what this revision adds.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-14 10:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "owners",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("phone_e164", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("phone_e164"),
    )
    op.create_table(
        "owner_sessions",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("owner_id", sa.BigInteger(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["owner_id"], ["owners.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_table(
        "login_code_requests",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("phone_e164", sa.String(length=16), nullable=False),
        sa.Column("ip", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_login_code_requests_phone_created", "login_code_requests", ["phone_e164", "created_at"])
    op.create_index("ix_login_code_requests_ip_created", "login_code_requests", ["ip", "created_at"])
    op.add_column("stalls", sa.Column("owner_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key("fk_stalls_owner_id", "stalls", "owners", ["owner_id"], ["id"])
    op.create_index("ix_stalls_owner_id", "stalls", ["owner_id"])


def downgrade() -> None:
    op.drop_index("ix_stalls_owner_id", table_name="stalls")
    op.drop_constraint("fk_stalls_owner_id", "stalls", type_="foreignkey")
    op.drop_column("stalls", "owner_id")
    op.drop_index("ix_login_code_requests_ip_created", table_name="login_code_requests")
    op.drop_index("ix_login_code_requests_phone_created", table_name="login_code_requests")
    op.drop_table("login_code_requests")
    op.drop_table("owner_sessions")
    op.drop_table("owners")
