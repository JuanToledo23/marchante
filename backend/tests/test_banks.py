import pytest

from app.banks import bank_name_for


@pytest.mark.parametrize(
    "code,name",
    [
        ("012", "BBVA"),
        ("002", "Banamex"),
        ("072", "Banorte"),
        ("646", "STP"),
        ("638", "Nu"),
        (12, "BBVA"),
    ],
)
def test_three_digit_codes(code, name):
    assert bank_name_for(code) == name


@pytest.mark.parametrize(
    "code,name",
    [("40012", "BBVA"), (40014, "Santander"), ("90646", "STP"), ("37166", "Banco del Bienestar"), ("90722", "Mercado Pago")],
)
def test_five_digit_codes(code, name):
    assert bank_name_for(code) == name


def test_five_digit_with_known_suffix_and_unknown_prefix():
    assert bank_name_for("99012") == "BBVA"


@pytest.mark.parametrize("code", ["999", "40999", "1234", "123456", "", None, "abc", 1.5, True])
def test_unknown_codes(code):
    assert bank_name_for(code) is None
