"""scripts/voice_catalog.py: the Chalán's phrase catalog (SPEC 05 section 4)."""

import importlib.util
import json
import os
import re

import pytest

from tests.conftest import BACKEND_DIR

ROOT = os.path.dirname(BACKEND_DIR)
_spec = importlib.util.spec_from_file_location("voice_catalog", os.path.join(ROOT, "scripts", "voice_catalog.py"))
vc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(vc)

with open(os.path.join(ROOT, "scripts", "voice", "composition_cases.json"), encoding="utf-8") as f:
    CASES = json.load(f)

CATALOG = vc.catalog()
IDS = vc.by_id(CATALOG)


@pytest.mark.parametrize(
    "n,full,short",
    [
        (1, "uno", "un"),
        (16, "dieciséis", "dieciséis"),
        (21, "veintiuno", "veintiún"),
        (22, "veintidós", "veintidós"),
        (30, "treinta", "treinta"),
        (31, "treinta y uno", "treinta y un"),
        (100, "cien", "cien"),
        (101, "ciento uno", "ciento un"),
        (121, "ciento veintiuno", "ciento veintiún"),
        (500, "quinientos", "quinientos"),
        (700, "setecientos", "setecientos"),
        (900, "novecientos", "novecientos"),
        (999, "novecientos noventa y nueve", "novecientos noventa y nueve"),
        (1000, "mil", "mil"),
    ],
)
def test_number_words(n, full, short):
    assert vc.number_words(n) == full
    assert vc.number_words(n, apocope=True) == short


@pytest.mark.parametrize("n", [0, -1, 1001, 1.5, True])
def test_number_words_rejects_out_of_range(n):
    with pytest.raises(ValueError):
        vc.number_words(n)


@pytest.mark.parametrize(
    "clip_id,text",
    [
        ("rec-p-001", "Recibiste un peso."),
        ("rec-p-021", "Recibiste veintiún pesos."),
        ("rec-p-187", "Recibiste ciento ochenta y siete pesos."),
        ("rec-c-01", "Recibiste un centavo."),
        ("rec-c-31", "Recibiste treinta y un centavos."),
        ("rec-mil-pesos-01", "Recibiste mil pesos."),
        ("rec-mil-pesos-21", "Recibiste veintiún mil pesos."),
        ("rec-mil-01", "Recibiste mil"),
        ("rec-mil-31", "Recibiste treinta y un mil"),
        ("p-001", "un pesos."),
        ("p-101", "ciento un pesos."),
        ("con-c-01", "Con un centavo."),
        ("con-c-50", "Con cincuenta centavos."),
        ("lleva-3-de-5", "Lleva tres de cinco."),
        ("lleva-1-de-2", "Lleva una de dos."),
        ("lleva-19-de-20", "Lleva diecinueve de veinte."),
        ("pilon", "Le toca su pilón."),
        ("sin-conexion", "Sin conexión."),
        ("conexion-recuperada", "Conexión recuperada."),
        ("saludo", "Ya llegó su Chalán. Yo le aviso cada pago."),
        ("banco-40072", "De Banorte."),
        ("banco-40012", "De BBVA."),
        ("banco-40151", "De Dondé."),
        ("banco-90728", "De Spin."),
        ("banco-40638", "De Nu."),
    ],
)
def test_clip_texts(clip_id, text):
    assert IDS[clip_id].text == text


def test_ids_are_unique_and_counts_match_the_spec():
    assert len(IDS) == len(CATALOG)
    totals = vc.totals(CATALOG)
    assert totals["amounts"][0] == 999 + 99 + 99 + 99 + 999 + 99
    assert totals["pilon"][0] == 190
    assert {c.id for c in CATALOG if c.group == "fixed"} == set(vc.FIXED_TEXTS)


def test_every_clip_is_a_sentence_in_words():
    for clip in CATALOG:
        assert not re.search(r"\d", clip.text), clip
        if not clip.id.startswith("rec-mil-") or clip.id.startswith("rec-mil-pesos-"):
            assert clip.text.endswith("."), clip
    assert not any(c.text.endswith(".") for c in CATALOG if re.fullmatch(r"rec-mil-\d\d", c.id))
    assert not any(" uno " in f" {c.text[:-1]} " or "veintiuno" in c.text for c in CATALOG)


@pytest.mark.parametrize("case", CASES["amounts"], ids=lambda c: str(c["centavos"]))
def test_amount_composition_matches_the_shared_fixture(case):
    assert vc.compose_amount(case["centavos"]) == case["clips"]


@pytest.mark.parametrize("case", CASES["pilon"], ids=lambda c: f"{c['position']}-{c['every']}-{c['reward']}")
def test_pilon_composition_matches_the_shared_fixture(case):
    got = vc.compose_pilon(case["position"], case["every"], case["reward"], case["say_progress"])
    assert got == case["clips"]


@pytest.mark.parametrize("value", [float("nan"), float("inf"), -0.5, None, "100"])
def test_unusable_amounts_have_no_clips(value):
    assert vc.compose_amount(value) is None


def test_every_in_range_amount_maps_to_existing_clips():
    """Every whole-peso amount and every centavo value, with and without the other part."""
    for pesos in range(0, vc.MAX_PESOS_IN_CLIPS + 1):
        for cents in (0, 1, 99) if pesos else range(1, 100):
            ids = vc.compose_amount(pesos * 100 + cents)
            assert ids and all(i in IDS for i in ids), (pesos, cents, ids)


def test_pilon_clips_cover_every_rule_from_2_to_20():
    for n in range(2, 21):
        for k in range(1, n):
            assert vc.compose_pilon(k, n, False, True) == [f"lleva-{k}-de-{n}"]
            assert f"lleva-{k}-de-{n}" in IDS
    assert "lleva-1-de-21" not in IDS and "lleva-0-de-5" not in IDS


def test_every_bank_the_app_knows_has_a_clip_and_codi_participants_are_marked(tmp_path):
    from app.banks import _BANXICO_INSTITUTIONS

    banks = vc.load_banks()
    codes = [b.code for b in banks]
    assert len(codes) == len(set(codes))
    assert set(codes) == set(_BANXICO_INSTITUTIONS)  # the whole catalog, nothing invented
    assert sum(b.codi for b in banks) == 38  # Banxico's CoDi table
    by_code = {b.code: b for b in banks}
    assert all(by_code[c].codi for c in ("40072", "40012", "40127", "40151", "90728"))
    assert not by_code["40638"].codi  # Nu: known to the app, not in the CoDi table
    assert all(b.codi_name for b in banks if b.codi)
    assert (by_code["40151"].spoken_name, by_code["90728"].spoken_name) == ("Dondé", "Spin")
    # A spoken name overrides the display name without touching code.
    custom = tmp_path / "banks.json"
    custom.write_text(json.dumps({"banks": [{"code": "40012", "codi": True, "spoken_name": "be be uve a"}]}))
    (bbva,) = vc.load_banks(custom)
    assert (bbva.display_name, bbva.spoken_name) == ("BBVA", "be be uve a")
    assert vc.bank_clips([bbva])[0].text == "De be be uve a."


def test_an_unknown_bank_code_is_refused(tmp_path):
    custom = tmp_path / "banks.json"
    custom.write_text(json.dumps({"banks": [{"code": "40999"}]}))
    with pytest.raises(ValueError):
        vc.load_banks(custom)
