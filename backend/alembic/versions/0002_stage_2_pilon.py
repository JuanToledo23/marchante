"""stage 2 pilón: owner link and rule, per-payer stats, payment snapshot and source

Additive only (SPEC 02 section 5.1): new columns with server defaults, one new
table, no drops, renames or type changes of existing columns. The pilón count
starts when this revision is deployed: existing payments are backfilled into
`payments_total`, `first_paid_at` and `last_paid_at` only.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-10 18:00:00
"""
import secrets

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # --- stalls: owner link and pilón rule -----------------------------------
    op.add_column("stalls", sa.Column("owner_token", sa.String(length=64), nullable=True))
    conn = op.get_bind()
    for (stall_id,) in conn.execute(sa.text("SELECT id FROM stalls WHERE owner_token IS NULL")).all():
        conn.execute(
            sa.text("UPDATE stalls SET owner_token = :t WHERE id = :i"),
            {"t": secrets.token_urlsafe(16), "i": stall_id},  # 128 random bits, URL-safe
        )
    op.alter_column("stalls", "owner_token", nullable=False)
    op.create_unique_constraint("uq_stalls_owner_token", "stalls", ["owner_token"])

    op.add_column("stalls", sa.Column("pilon_enabled", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("stalls", sa.Column("pilon_every", sa.Integer(), server_default="5", nullable=False))
    op.add_column("stalls", sa.Column("pilon_say_progress", sa.Boolean(), server_default=sa.true(), nullable=False))
    op.add_column("stalls", sa.Column("pilon_min_centavos", sa.Integer(), nullable=True))
    op.create_check_constraint("ck_stalls_pilon_every", "stalls", "pilon_every BETWEEN 2 AND 20")
    op.create_check_constraint(
        "ck_stalls_pilon_min_centavos", "stalls", "pilon_min_centavos IS NULL OR pilon_min_centavos > 0"
    )

    # --- payments: snapshot and source ----------------------------------------
    op.add_column("payments", sa.Column("pilon_position", sa.Integer(), nullable=True))
    op.add_column("payments", sa.Column("pilon_every", sa.Integer(), nullable=True))
    op.add_column("payments", sa.Column("pilon_reward", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("payments", sa.Column("source", sa.Text(), server_default="webhook", nullable=False))
    op.create_check_constraint("ck_payments_source", "payments", "source IN ('webhook', 'reconciliation')")
    # Reconciled payments have no webhook event.
    op.alter_column("payments", "webhook_event_id", existing_type=sa.BigInteger(), nullable=True)

    # --- payer_stall_stats ------------------------------------------------------
    op.create_table(
        "payer_stall_stats",
        sa.Column("stall_id", sa.BigInteger(), nullable=False),
        sa.Column("payer_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("payments_total", sa.Integer(), server_default="0", nullable=False),
        sa.Column("count_since_reward", sa.Integer(), server_default="0", nullable=False),
        sa.Column("rewards_total", sa.Integer(), server_default="0", nullable=False),
        sa.Column("first_paid_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_paid_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["stall_id"], ["stalls.id"]),
        sa.PrimaryKeyConstraint("stall_id", "payer_fingerprint", name="pk_payer_stall_stats"),
    )
    # Backfill from stage 1 payments. The pilón count itself starts at 0.
    op.execute(
        """
        INSERT INTO payer_stall_stats
            (stall_id, payer_fingerprint, payments_total, count_since_reward, rewards_total,
             first_paid_at, last_paid_at)
        SELECT stall_id, payer_fingerprint, count(*), 0, 0,
               min(coalesce(paid_at, received_at)), max(coalesce(paid_at, received_at))
        FROM payments
        GROUP BY stall_id, payer_fingerprint
        """
    )


def downgrade() -> None:
    op.drop_table("payer_stall_stats")

    # Stage 1 requires a webhook event on every payment. If reconciliation has
    # stored payments without one, keep the column nullable instead of deleting
    # real payments; stage 1 code reads such rows without trouble.
    conn = op.get_bind()
    if not conn.execute(sa.text("SELECT 1 FROM payments WHERE webhook_event_id IS NULL LIMIT 1")).first():
        op.alter_column("payments", "webhook_event_id", existing_type=sa.BigInteger(), nullable=False)
    op.drop_constraint("ck_payments_source", "payments", type_="check")
    op.drop_column("payments", "source")
    op.drop_column("payments", "pilon_reward")
    op.drop_column("payments", "pilon_every")
    op.drop_column("payments", "pilon_position")

    op.drop_constraint("ck_stalls_pilon_min_centavos", "stalls", type_="check")
    op.drop_constraint("ck_stalls_pilon_every", "stalls", type_="check")
    op.drop_column("stalls", "pilon_min_centavos")
    op.drop_column("stalls", "pilon_say_progress")
    op.drop_column("stalls", "pilon_every")
    op.drop_column("stalls", "pilon_enabled")
    op.drop_constraint("uq_stalls_owner_token", "stalls", type_="unique")
    op.drop_column("stalls", "owner_token")
