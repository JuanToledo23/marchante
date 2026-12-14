"""stage 12 amount charges from the Caja

Additive (SPEC 12 Part A): a new table `amount_charges`, one row per QR for an
exact amount that a Caja showed on its screen, and a nullable
`payments.amount_charge_id` that ties a payment to the charge whose QR was paid
(the Caja uses it to show "Cobrado"). Every existing payment keeps NULL there.

Downgrade: drops exactly what this revision adds. Payments to amount QRs stay
as ordinary payments of their stall.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-14 18:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "amount_charges",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("stall_id", sa.BigInteger(), nullable=False),
        sa.Column("device_id", sa.BigInteger(), nullable=False),
        # Null only between the local insert and pey's answer.
        sa.Column("pey_qr_id", sa.String(length=128), nullable=True),
        sa.Column("amount_centavos", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("first_paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payments_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["stall_id"], ["stalls.id"], name="fk_amount_charges_stall"),
        sa.ForeignKeyConstraint(["device_id"], ["devices.id"], name="fk_amount_charges_device"),
        sa.PrimaryKeyConstraint("id", name="pk_amount_charges"),
        sa.UniqueConstraint("pey_qr_id", name="uq_amount_charges_pey_qr_id"),
        sa.CheckConstraint(
            "amount_centavos BETWEEN 100 AND 9999999", name="ck_amount_charges_amount"
        ),
        sa.CheckConstraint("payments_count >= 0", name="ck_amount_charges_payments_count"),
    )
    op.create_index("ix_amount_charges_stall_created", "amount_charges", ["stall_id", "created_at"])
    op.add_column("payments", sa.Column("amount_charge_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_payments_amount_charge", "payments", "amount_charges", ["amount_charge_id"], ["id"]
    )


def downgrade() -> None:
    op.drop_constraint("fk_payments_amount_charge", "payments", type_="foreignkey")
    op.drop_column("payments", "amount_charge_id")
    op.drop_index("ix_amount_charges_stall_created", table_name="amount_charges")
    op.drop_table("amount_charges")
