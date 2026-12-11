"""stage 3 panel: the moment each payment belongs to, indexed for the owner's summary

Additive only (SPEC 03 section 4.2): one new column and two new indexes; no
drops, renames or type changes of existing columns.

`payments.booked_at` is the same reference timestamp the Caja's age rule uses
(`app.serializers.age_reference_at`): `received_at` for a webhook payment,
`coalesce(paid_at, received_at)` for a recovered one. It is a STORED generated
column, so Postgres fills it for existing rows when it is added (the backfill)
and for every new row, whatever inserts it; it can never disagree with its
inputs.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-10 22:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

BOOKED_AT_SQL = (
    "CASE WHEN source = 'reconciliation' THEN coalesce(paid_at, received_at) ELSE received_at END"
)


def upgrade() -> None:
    op.add_column(
        "payments",
        sa.Column(
            "booked_at",
            sa.DateTime(timezone=True),
            sa.Computed(BOOKED_AT_SQL, persisted=True),
            nullable=False,
        ),
    )
    # Totals and breakdowns of one stall over a time range. INCLUDE lets Postgres
    # answer them from the index alone once the visibility map is set.
    op.create_index(
        "ix_payments_stall_booked",
        "payments",
        ["stall_id", "booked_at"],
        postgresql_include=["amount_centavos", "pilon_reward", "payer_fingerprint"],
    )
    # "Did this payer pay at this stall before the period started?" is one probe.
    op.create_index(
        "ix_payments_stall_payer_booked", "payments", ["stall_id", "payer_fingerprint", "booked_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_payments_stall_payer_booked", table_name="payments")
    op.drop_index("ix_payments_stall_booked", table_name="payments")
    op.drop_column("payments", "booked_at")
