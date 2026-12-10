from datetime import UTC, datetime

import pytest

from app.payload import amount_to_centavos, parse_paid_at, parse_payment
from tests.helpers import TEST_CLABE, qr_payment_body


@pytest.mark.parametrize(
    "value,expected",
    [(0.01, 1), (187, 18700), (187.5, 18750), ("1000.00", 100000), (150.0, 15000), (19.99, 1999)],
)
def test_amount_to_centavos(value, expected):
    assert amount_to_centavos(value) == expected


@pytest.mark.parametrize("value", [None, 0, -1, "x", "", True, "NaN", "Infinity", 0.001, {}, 1e17, "1000000000"])
def test_amount_to_centavos_rejects(value):
    assert amount_to_centavos(value) is None


def test_amount_upper_bound():
    assert amount_to_centavos("999999999.99") == 99_999_999_999
    assert amount_to_centavos("1000000000.00") is None


def test_paid_at_formats():
    assert parse_paid_at(1790724818) == datetime.fromtimestamp(1790724818, tz=UTC)
    assert parse_paid_at(1790724818000) == datetime.fromtimestamp(1790724818, tz=UTC)
    assert parse_paid_at("2026-12-09T18:00:00Z") == datetime(2026, 12, 9, 18, tzinfo=UTC)
    assert parse_paid_at("garbage") is None


def test_parse_documented_shape():
    p = parse_payment(qr_payment_body("QR1", stall_public_id="pub1", transaction_id="TX1"))
    assert p.event_type == "codi.qr.payment_received"
    assert p.qr_id == "QR1"
    assert p.transaction_id == "TX1"
    assert p.amount_centavos == 18700
    assert p.bank_code_raw == 40012
    assert p.clabe_raw == TEST_CLABE
    assert p.tracking_key.startswith("CODI")
    assert p.stall_public_id == "pub1"


def test_top_level_wins_over_nested():
    body = {"type": "codi.qr.payment_received", "amount": 5, "data": {"amount": 9}}
    assert parse_payment(body).amount_centavos == 500
