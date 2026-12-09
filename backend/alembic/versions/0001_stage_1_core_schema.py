"""stage 1 core schema

Revision ID: 0001
Revises: 
Create Date: 2026-12-09 14:38:11.703647
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(sa.schema.CreateSequence(sa.Sequence('stall_numref_seq', start=1)))
    op.create_table('stalls',
    sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
    sa.Column('public_id', sa.String(length=32), nullable=False),
    sa.Column('caja_token', sa.String(length=64), nullable=False),
    sa.Column('name', sa.Text(), nullable=False),
    sa.Column('account_holder_name', sa.Text(), nullable=True),
    sa.Column('pey_qr_id', sa.String(length=128), nullable=False),
    sa.Column('qr_string', sa.Text(), nullable=False),
    sa.Column('pey_bank_account_id', sa.String(length=64), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('caja_token'),
    sa.UniqueConstraint('pey_qr_id'),
    sa.UniqueConstraint('public_id')
    )
    op.create_table('webhook_events',
    sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
    sa.Column('webhook_id', sa.String(length=255), nullable=False),
    sa.Column('event_type', sa.String(length=128), nullable=True),
    sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('payload_redacted', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('header_names', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('status', sa.String(length=32), nullable=False),
    sa.CheckConstraint("status IN ('processed', 'duplicate', 'unmatched', 'ignored_type', 'needs_review')", name='ck_webhook_events_status'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('webhook_id')
    )
    op.create_table('webhook_rejections',
    sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('reason', sa.Text(), nullable=False),
    sa.Column('remote_ip', sa.String(length=64), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('payments',
    sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
    sa.Column('stall_id', sa.BigInteger(), nullable=False),
    sa.Column('webhook_event_id', sa.BigInteger(), nullable=False),
    sa.Column('pey_transaction_id', sa.String(length=128), nullable=True),
    sa.Column('tracking_key', sa.String(length=128), nullable=True),
    sa.Column('amount_centavos', sa.BigInteger(), nullable=False),
    sa.Column('bank_code', sa.String(length=16), nullable=True),
    sa.Column('bank_name', sa.Text(), nullable=True),
    sa.Column('payer_fingerprint', sa.String(length=64), nullable=False),
    sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['stall_id'], ['stalls.id'], ),
    sa.ForeignKeyConstraint(['webhook_event_id'], ['webhook_events.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('pey_transaction_id')
    )
    op.create_index('ix_payments_stall_fingerprint', 'payments', ['stall_id', 'payer_fingerprint'], unique=False)
    op.create_index('ix_payments_stall_received', 'payments', ['stall_id', sa.literal_column('received_at DESC')], unique=False)


def downgrade() -> None:
    op.drop_index('ix_payments_stall_received', table_name='payments')
    op.drop_index('ix_payments_stall_fingerprint', table_name='payments')
    op.drop_table('payments')
    op.drop_table('webhook_rejections')
    op.drop_table('webhook_events')
    op.drop_table('stalls')
    op.execute(sa.schema.DropSequence(sa.Sequence('stall_numref_seq')))
