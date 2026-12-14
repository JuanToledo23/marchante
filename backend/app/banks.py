"""Mexican bank names by SPEI institution code.

Source: Banco de México, "Listado de instituciones financieras" (participants of
SPEI / CEP), https://www.banxico.org.mx/cep-scl/listaInstituciones.do
retrieved 2026-12-09. Banxico publishes 5-digit codes (e.g. 40012); the last
three digits are the bank code used as the first three digits of a CLABE.

Names are shortened only where the official short name is not how people say
it out loud (the spoken announcement reads this value).
"""

# 5-digit Banxico code -> display/spoken name.
_BANXICO_INSTITUTIONS: dict[str, str] = {
    "40133": "Actinver",
    "40062": "Afirme",
    "90721": "albo",
    "90660": "Altor",
    "90706": "Arcus",
    "90659": "ASP Integra",
    "40127": "Banco Azteca",
    "37166": "Banco del Bienestar",
    "40030": "BanBajío",
    "40002": "Banamex",
    "40154": "Banco Covalto",
    "37006": "Bancomext",
    "40137": "BanCoppel",
    "40160": "Banco S3",
    "40152": "Bancrea",
    "37019": "Banjército",
    "40147": "Bankaool",
    "40106": "Bank of America",
    "40159": "Bank of China",
    "37009": "Banobras",
    "40072": "Banorte",
    "40058": "Banregio",
    "40060": "Bansi",
    "40129": "Barclays",
    "40145": "Banco Base",
    "40012": "BBVA",
    "40112": "Banco Monex",
    "90677": "Caja Popular Mexicana",
    "90683": "Caja Telefonistas",
    "90715": "Cashi",
    "40124": "Citi México",
    "90730": "Clip",
    "90901": "CLS",
    "90903": "CoDi Valida",
    "40130": "Compartamos",
    "40140": "Consubanco",
    "90725": "Coopdesarrollo",
    "90652": "Credicapital",
    "90688": "Crediclub",
    "90680": "Cristóbal Colón",
    "90723": "Cuenca",
    "90729": "Dep y Pag Dig",
    "40151": "Donde",
    "90616": "Finamex",
    "90634": "Fincomún",
    "90734": "Finco Pay",
    "90738": "Fintoc",
    "90699": "Fondeadora",
    "90685": "FIRA",
    "90601": "GBM",
    "40167": "Hey Banco",
    "37168": "Hipotecaria Federal",
    "40021": "HSBC",
    "40155": "ICBC",
    "40036": "Inbursa",
    "90902": "Indeval",
    "40150": "Banco Inmobiliario",
    "40136": "Intercam",
    "40059": "Invex",
    "40110": "JP Morgan",
    "40128": "Kapital",
    "90661": "Klar",
    "90653": "Kuspit",
    "90670": "Libertad",
    "90602": "Masari",
    "90722": "Mercado Pago",
    "90720": "MexPago",
    "40042": "Mifel",
    "40158": "Mizuho",
    "90600": "Monex",
    "40108": "MUFG",
    "40132": "Multiva",
    "37135": "Nafin",
    "40638": "Nu",
    "90710": "NVIO",
    "40148": "PagaTodo",
    "90732": "Peibo",
    "90714": "PPBalance",
    "90620": "Profuturo",
    "40170": "Revolut",
    "40156": "Sabadell",
    "40014": "Santander",
    "40044": "Scotiabank",
    "40157": "Shinhan",
    "90728": "Spin by OXXO",
    "90646": "STP",
    "90703": "Tesored",
    "90684": "Transfer",
    "90727": "Transfer Directo",
    "90631": "TRF",
    "40138": "Ualá",
    "90656": "Unagra",
    "90617": "Valmex",
    "90605": "Value",
    "40113": "Ve por Más",
    "40141": "Volkswagen Bank",
}

# Institutions in Banco de México's table of CoDi participants: "Avances
# detallados de las instituciones financieras en la implantación de CoDi",
# table 1 (33 obligated + 5 voluntary participants),
# https://www.banxico.org.mx/sistemas-de-pago/codi-avances-banco-mexico.html,
# updated 2026-07-10, retrieved 2026-12-11. The table names institutions
# without codes; they were matched by name (DECISIONS.md H.2). The same 38
# codes are marked `codi: true` in scripts/voice/banks.json, and a test keeps
# the two equal. The table can lag behind reality: pey decides, this only warns.
_CODI_PARTICIPANTS: frozenset[str] = frozenset(
    {
        "37019", "37166", "40002", "40012", "40014", "40021", "40030", "40036",
        "40042", "40044", "40058", "40059", "40060", "40062", "40072", "40112",
        "40113", "40127", "40128", "40130", "40132", "40133", "40136", "40137",
        "40138", "40140", "40145", "40147", "40148", "40150", "40151", "40152",
        "40156", "90634", "90646", "90659", "90721", "90728",
    }
)  # fmt: skip
assert _CODI_PARTICIPANTS <= _BANXICO_INSTITUTIONS.keys(), "every CoDi participant must be in the catalog"

# 3-digit CLABE code -> name. Built from the list above; the 3-digit suffixes are unique.
_BY_THREE_DIGITS: dict[str, str] = {code[-3:]: name for code, name in _BANXICO_INSTITUTIONS.items()}
assert len(_BY_THREE_DIGITS) == len(_BANXICO_INSTITUTIONS), "3-digit bank codes must be unique"
_FULL_BY_THREE_DIGITS: dict[str, str] = {code[-3:]: code for code in _BANXICO_INSTITUTIONS}


def normalize_bank_code(code: object) -> str | None:
    """Return the code as a digit string (3 or 5 digits) or None when unusable."""
    if code is None or isinstance(code, bool):
        return None
    if isinstance(code, float):
        if not code.is_integer():
            return None
        code = int(code)
    text = str(code).strip()
    if not text.isdigit():
        return None
    if len(text) <= 3:
        return text.zfill(3)
    if len(text) == 5:
        return text
    return None


def bank_name_for(code: object) -> str | None:
    """Bank name for a 3-digit CLABE code or a 5-digit Banxico code; None if unknown."""
    normalized = normalize_bank_code(code)
    if normalized is None:
        return None
    if len(normalized) == 5:
        return _BANXICO_INSTITUTIONS.get(normalized) or _BY_THREE_DIGITS.get(normalized[-3:])
    return _BY_THREE_DIGITS.get(normalized)


def codi_participant_codes() -> frozenset[str]:
    """5-digit Banxico codes of the institutions in Banxico's CoDi table."""
    return _CODI_PARTICIPANTS


def is_codi_participant(code: object) -> bool | None:
    """True/False for a bank the catalog knows (3-digit CLABE code or 5-digit
    Banxico code); None when the code is unknown."""
    normalized = normalize_bank_code(code)
    if normalized is None:
        return None
    if len(normalized) == 5 and normalized in _BANXICO_INSTITUTIONS:
        return normalized in _CODI_PARTICIPANTS
    full = _FULL_BY_THREE_DIGITS.get(normalized[-3:])
    return None if full is None else full in _CODI_PARTICIPANTS


def clabe_prefix_table() -> dict[str, dict[str, str | bool]]:
    """3-digit CLABE prefix -> {"name", "codi"}, for the public banks endpoint."""
    return {
        prefix: {"name": _BANXICO_INSTITUTIONS[full], "codi": full in _CODI_PARTICIPANTS}
        for prefix, full in sorted(_FULL_BY_THREE_DIGITS.items())
    }
