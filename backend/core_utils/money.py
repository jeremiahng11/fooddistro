from decimal import ROUND_HALF_UP, Decimal

CURRENCIES = (("SGD", "SGD"), ("MYR", "MYR"))
COUNTRIES = (("SG", "Singapore"), ("MY", "Malaysia"))
COUNTRY_CURRENCY = {"SG": "SGD", "MY": "MYR"}
SYMBOL = {"SGD": "S$", "MYR": "RM"}
CENT = Decimal("0.01")


def q(value) -> Decimal:
    """Round to 2dp, half-up (how customers expect money to round)."""
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def fmt(amount, currency) -> str:
    return f"{SYMBOL.get(currency, '')}{q(amount):,.2f}"
