from app.privacy import REDACTED, clabe_digits, payer_fingerprint, redact
from tests.helpers import OTHER_CLABE, TEST_CLABE


def test_fingerprint_stable_for_same_clabe():
    assert payer_fingerprint(TEST_CLABE, "p") == payer_fingerprint(TEST_CLABE, "p")


def test_fingerprint_differs_across_clabes_and_peppers():
    assert payer_fingerprint(TEST_CLABE, "p") != payer_fingerprint(OTHER_CLABE, "p")
    assert payer_fingerprint(TEST_CLABE, "p") != payer_fingerprint(TEST_CLABE, "q")


def test_fingerprint_is_hex_sha256_and_not_the_clabe():
    fp = payer_fingerprint(TEST_CLABE, "p")
    assert len(fp) == 64 and int(fp, 16) >= 0
    assert TEST_CLABE not in fp


def test_clabe_digits_normalizes():
    assert clabe_digits(f" {TEST_CLABE[:6]}-{TEST_CLABE[6:]} ") == TEST_CLABE
    assert clabe_digits(int(TEST_CLABE)) == TEST_CLABE
    assert clabe_digits(None) == ""
    assert clabe_digits(True) == ""


def test_redact_removes_every_occurrence():
    body = {
        "clabe": TEST_CLABE,
        "amount": 10,
        "concept": f"ref {TEST_CLABE}",
        "nested": [{"n": int(TEST_CLABE)}, {"other": f"x{OTHER_CLABE}y"}],
        "payerClabe": "anything",
    }
    out = redact(body, TEST_CLABE)
    text = repr(out)
    assert TEST_CLABE not in text and OTHER_CLABE not in text
    assert out["clabe"] == REDACTED
    assert out["amount"] == 10
    assert out["concept"] == f"ref {REDACTED}"
    assert out["nested"][0]["n"] == REDACTED
    assert out["payerClabe"] == REDACTED
    assert body["clabe"] == TEST_CLABE  # input not mutated


def test_redact_keeps_non_clabe_numbers():
    body = {"datePaid": 1790724818, "trackingKey": "MBAN01002512090012345678901", "bankCode": 40012}
    assert redact(body, TEST_CLABE) == body


def test_database_url_normalization():
    from app.config import Settings

    s = Settings(database_url="postgres://u:p@h:5432/db?sslmode=require")
    assert s.async_database_url == "postgresql+asyncpg://u:p@h:5432/db?ssl=require"
    s = Settings(database_url="postgresql+asyncpg://u:p@h/db")
    assert s.async_database_url == "postgresql+asyncpg://u:p@h/db"
