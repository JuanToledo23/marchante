"""Revision 0002 on a database that already holds stage 1 rows, and its downgrade."""

import asyncio
import os
from datetime import UTC, datetime, timedelta

from alembic import command
from alembic.config import Config
from sqlalchemy import text

from app.db import get_engine
from tests.conftest import BACKEND_DIR

CFG = Config(os.path.join(BACKEND_DIR, "alembic.ini"))


async def migrate(direction: str, revision: str) -> None:
    # env.py calls asyncio.run(), so it needs a thread without a running loop.
    await get_engine().dispose()
    await asyncio.to_thread(getattr(command, direction), CFG, revision)


async def columns(table: str) -> set[str]:
    async with get_engine().connect() as conn:
        rows = await conn.execute(
            text("SELECT column_name FROM information_schema.columns WHERE table_name = :t"), {"t": table}
        )
        return {r[0] for r in rows}


async def insert_stage_1_rows() -> None:
    """The stage 1 shape: no owner token, no pilón columns, every payment has an event."""
    paid = datetime(2026, 12, 10, 18, 0, tzinfo=UTC)
    async with get_engine().begin() as conn:
        for i, public_id in enumerate(("stageOne", "stageTwo"), start=1):
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, name, pey_qr_id, qr_string) "
                    "VALUES (:i, :p, :t, 'Puesto', :q, 's')"
                ),
                {"i": i, "p": public_id, "t": f"caja-{i}", "q": f"QR{i}"},
            )
        await conn.execute(
            text(
                "INSERT INTO webhook_events (id, webhook_id, event_type, received_at, status) "
                "VALUES (1, 'msg_s1', 'codi.qr.payment_received', now(), 'processed')"
            )
        )
        payments = [
            # stall, fingerprint, paid_at offset in minutes (None: no paid_at)
            (1, "fpA", 0),
            (1, "fpA", 10),
            (1, "fpA", None),
            (1, "fpB", 5),
            (2, "fpA", 3),
        ]
        for n, (stall, fp, minutes) in enumerate(payments, start=1):
            paid_at = paid + timedelta(minutes=minutes) if minutes is not None else None
            await conn.execute(
                text(
                    "INSERT INTO payments (stall_id, webhook_event_id, pey_transaction_id, amount_centavos, "
                    "payer_fingerprint, paid_at, received_at) VALUES (:s, 1, :tx, 100, :fp, :pa, :ra)"
                ),
                {"s": stall, "tx": f"TX{n}", "fp": fp, "pa": paid_at, "ra": paid + timedelta(minutes=30)},
            )


async def test_upgrade_on_stage_1_rows_then_downgrade():
    try:
        await migrate("downgrade", "0001")
        await insert_stage_1_rows()
        await migrate("upgrade", "head")

        async with get_engine().connect() as conn:
            stalls = (
                await conn.execute(
                    text(
                        "SELECT owner_token, pilon_enabled, pilon_every, pilon_say_progress, pilon_min_centavos "
                        "FROM stalls ORDER BY id"
                    )
                )
            ).all()
            payments = (
                await conn.execute(
                    text("SELECT pilon_position, pilon_every, pilon_reward, source FROM payments ORDER BY id")
                )
            ).all()
            stats = (
                await conn.execute(
                    text(
                        "SELECT stall_id, payer_fingerprint, payments_total, count_since_reward, rewards_total, "
                        "first_paid_at, last_paid_at FROM payer_stall_stats ORDER BY stall_id, payer_fingerprint"
                    )
                )
            ).all()
            nullable = (
                await conn.execute(
                    text(
                        "SELECT is_nullable FROM information_schema.columns "
                        "WHERE table_name = 'payments' AND column_name = 'webhook_event_id'"
                    )
                )
            ).scalar_one()

        # SPEC 10 (0006): every existing stall is "legacy"; no CLABE column exists.
        async with get_engine().connect() as conn:
            statuses = (await conn.execute(text("SELECT bank_status FROM stalls ORDER BY id"))).scalars().all()
        assert statuses == ["legacy", "legacy"]
        assert not any("clabe" in c and c != "clabe_last4" for c in await columns("stalls"))

        # Every existing stall got its own 128-bit owner token and the default rule.
        tokens = [s.owner_token for s in stalls]
        assert len(set(tokens)) == 2 and all(len(t) >= 22 for t in tokens)
        assert [tuple(s)[1:] for s in stalls] == [(True, 5, True, None)] * 2
        # Existing payments: not counted, source webhook.
        assert [tuple(p) for p in payments] == [(None, None, False, "webhook")] * 5
        assert nullable == "YES"
        # Backfill: totals and dates from existing payments; the pilón count starts at 0.
        paid = datetime(2026, 12, 10, 18, 0, tzinfo=UTC)
        assert [tuple(s) for s in stats] == [
            (1, "fpA", 3, 0, 0, paid, paid + timedelta(minutes=30)),  # the row without paid_at uses received_at
            (1, "fpB", 1, 0, 0, paid + timedelta(minutes=5), paid + timedelta(minutes=5)),
            (2, "fpA", 1, 0, 0, paid + timedelta(minutes=3), paid + timedelta(minutes=3)),
        ]

        # 0006 downgrades: a stall without a QR (self-registered) is removed, the rest stay.
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, owner_token, name, bank_status) "
                    "VALUES (3, 'selfReg1', 'caja-3', 'owner-3', 'Nuevo', 'none')"
                )
            )
        await migrate("downgrade", "0005")
        assert "bank_status" not in await columns("stalls")
        async with get_engine().connect() as conn:
            assert (await conn.execute(text("SELECT count(*) FROM stalls"))).scalar_one() == 2

        # Downgrade restores the stage 1 schema and keeps the stage 1 rows.
        await migrate("downgrade", "0001")
        assert "owner_token" not in await columns("stalls")
        assert not {"pilon_position", "pilon_every", "pilon_reward", "source"} & await columns("payments")
        assert await columns("payer_stall_stats") == set()
        async with get_engine().connect() as conn:
            assert (await conn.execute(text("SELECT count(*) FROM payments"))).scalar_one() == 5
            assert (
                await conn.execute(
                    text(
                        "SELECT is_nullable FROM information_schema.columns "
                        "WHERE table_name = 'payments' AND column_name = 'webhook_event_id'"
                    )
                )
            ).scalar_one() == "NO"
    finally:
        await migrate("upgrade", "head")


async def test_downgrade_keeps_recovered_payments():
    """A payment recovered without a webhook event survives a downgrade."""
    try:
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES (1, 'p', 'c', 'o', 'Puesto', 'QR', 's')"
                )
            )
            await conn.execute(
                text(
                    "INSERT INTO payments (stall_id, pey_transaction_id, amount_centavos, payer_fingerprint, "
                    "received_at, source) VALUES (1, 'TXR', 100, 'fp', now(), 'reconciliation')"
                )
            )
        await migrate("downgrade", "0001")
        async with get_engine().connect() as conn:
            assert (await conn.execute(text("SELECT count(*) FROM payments"))).scalar_one() == 1
    finally:
        await migrate("upgrade", "head")


async def indexes(table: str) -> set[str]:
    async with get_engine().connect() as conn:
        rows = await conn.execute(text("SELECT indexname FROM pg_indexes WHERE tablename = :t"), {"t": table})
        return {r[0] for r in rows}


async def test_0003_upgrade_on_stage_2_rows_then_downgrade():
    """booked_at is filled for existing rows by the rule the age rule uses, and goes away cleanly."""
    received = datetime(2026, 12, 10, 18, 0, tzinfo=UTC)
    paid = received - timedelta(hours=3)
    try:
        await migrate("downgrade", "0002")
        assert "booked_at" not in await columns("payments")
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES (1, 'p', 'c', 'o', 'Puesto', 'QR', 's')"
                )
            )
            await conn.execute(
                text(
                    "INSERT INTO webhook_events (id, webhook_id, event_type, received_at, status) "
                    "VALUES (1, 'msg_s2', 'codi.qr.payment_received', now(), 'processed')"
                )
            )
            rows = [
                # transaction, source, paid_at, webhook event
                ("TXW", "webhook", paid, 1),  # webhook: belongs to received_at
                ("TXR", "reconciliation", paid, None),  # recovered: belongs to paid_at
                ("TXN", "reconciliation", None, None),  # recovered without paid_at: received_at
            ]
            for tx, source, paid_at, event in rows:
                await conn.execute(
                    text(
                        "INSERT INTO payments (stall_id, webhook_event_id, pey_transaction_id, amount_centavos, "
                        "payer_fingerprint, paid_at, received_at, source, pilon_position, pilon_every, pilon_reward) "
                        "VALUES (1, :e, :tx, 100, 'fp', :pa, :ra, :src, 1, 5, false)"
                    ),
                    {"e": event, "tx": tx, "pa": paid_at, "ra": received, "src": source},
                )

        await migrate("upgrade", "head")
        async with get_engine().connect() as conn:
            booked = (
                await conn.execute(text("SELECT pey_transaction_id, booked_at FROM payments ORDER BY id"))
            ).all()
        assert [tuple(r) for r in booked] == [("TXW", received), ("TXR", paid), ("TXN", received)]
        assert {"ix_payments_stall_booked", "ix_payments_stall_payer_booked"} <= await indexes("payments")

        # A row inserted after the upgrade gets it too, whatever inserts it.
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO payments (stall_id, pey_transaction_id, amount_centavos, payer_fingerprint, "
                    "paid_at, received_at, source) VALUES (1, 'TXNEW', 100, 'fp', :pa, :ra, 'reconciliation')"
                ),
                {"pa": paid, "ra": received},
            )
            assert (
                await conn.execute(text("SELECT booked_at FROM payments WHERE pey_transaction_id = 'TXNEW'"))
            ).scalar_one() == paid

        await migrate("downgrade", "0002")
        assert "booked_at" not in await columns("payments")
        assert not {"ix_payments_stall_booked", "ix_payments_stall_payer_booked"} & await indexes("payments")
        async with get_engine().connect() as conn:
            kept = (await conn.execute(text("SELECT count(*) FROM payments"))).scalar_one()
        assert kept == 4
    finally:
        await migrate("upgrade", "head")


async def test_0007_amount_charges_upgrade_and_downgrade():
    """SPEC 12: 0007 adds the amount charges table and payments.amount_charge_id;
    the downgrade removes both and keeps the payments as ordinary payments."""
    try:
        await migrate("downgrade", "0006")
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO stalls (id, public_id, caja_token, owner_token, name, pey_qr_id, qr_string) "
                    "VALUES (1, 'pub7', 'caja-7', 'owner-7', 'Puesto', 'QR7', 's')"
                )
            )
            await conn.execute(text("INSERT INTO devices (id, stall_id, number, token) VALUES (1, 1, 1, 'caja-7')"))
        await migrate("upgrade", "0007")
        assert "amount_charge_id" in await columns("payments")
        assert {"id", "stall_id", "device_id", "pey_qr_id", "amount_centavos", "created_at", "expires_at",
                "first_paid_at", "payments_count", "cancelled_at"} == await columns("amount_charges")
        async with get_engine().begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO amount_charges (id, stall_id, device_id, pey_qr_id, amount_centavos, expires_at) "
                    "VALUES (1, 1, 1, 'QRA', 8500, now())"
                )
            )
            await conn.execute(
                text(
                    "INSERT INTO payments (stall_id, pey_transaction_id, amount_centavos, payer_fingerprint, "
                    "received_at, amount_charge_id) VALUES (1, 'TXA', 8500, 'fp', now(), 1)"
                )
            )
        await migrate("downgrade", "0006")
        assert "amount_charge_id" not in await columns("payments")
        assert await columns("amount_charges") == set()
        async with get_engine().connect() as conn:
            assert (await conn.execute(text("SELECT count(*) FROM payments"))).scalar_one() == 1
    finally:
        await migrate("upgrade", "head")
        async with get_engine().begin() as conn:
            await conn.execute(text("TRUNCATE payments, devices, stalls RESTART IDENTITY CASCADE"))
