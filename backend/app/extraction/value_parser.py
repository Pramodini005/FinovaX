"""Deterministic numeric value parser for financial cells.

Handles: currency symbols, thousands separators, parenthetical negatives,
         percentage signs, unit multipliers (millions, Cr, Lakh, K).
NO LLM involvement — all parsing is pure Python.
"""

import re
import logging
from decimal import Decimal, InvalidOperation
from typing import Optional, Tuple

logger = logging.getLogger(__name__)

# Unit multipliers
UNIT_MULTIPLIERS: dict[str, Decimal] = {
    "crores":    Decimal("10000000"),
    "crore":     Decimal("10000000"),
    "cr":        Decimal("10000000"),
    "lakhs":     Decimal("100000"),
    "lakh":      Decimal("100000"),
    "lacs":      Decimal("100000"),
    "lac":       Decimal("100000"),
    "millions":  Decimal("1000000"),
    "million":   Decimal("1000000"),
    "mn":        Decimal("1000000"),
    "m":         Decimal("1000000"),
    "billions":  Decimal("1000000000"),
    "billion":   Decimal("1000000000"),
    "bn":        Decimal("1000000000"),
    "thousands": Decimal("1000"),
    "thousand":  Decimal("1000"),
    "k":         Decimal("1000"),
}

# Currency symbols to strip
CURRENCY_PATTERN = re.compile(r"[$€£¥₹₩₺₦\u20AC]")

# Parenthetical negative: (1,234.56) → -1234.56
PARENS_PATTERN = re.compile(r"^\(([^)]+)\)$")

# Percentage
PERCENT_PATTERN = re.compile(r"%\s*$")

# Multiplier suffix in cell text: "1,234 Cr", "Amount_INR_Crores"
MULTIPLIER_SUFFIX_PATTERN = re.compile(
    r"(?i)(?:^|[\s_(\[])(crores?|cr|lakhs?|lac|millions?|mn|billions?|bn|thousands?|k)(?:$|[\s_)\]])"
)


def parse_numeric_value(
    raw: str,
    unit_hint: Optional[str] = None,
) -> Tuple[Optional[Decimal], str, float]:
    """Parse a raw cell string into a Decimal value.

    Args:
        raw: Raw cell text, e.g. "₹1,234.56 Cr", "(456.0)", "12%"
        unit_hint: Explicit unit from column header, e.g. "millions"

    Returns:
        (value, unit_label, confidence)
        - value: Decimal or None if parsing fails
        - unit_label: detected unit string (e.g. "Cr", "millions", "USD")
        - confidence: 1.0 for clean parse, 0.8 for partial, 0.0 for failure
    """
    if raw is None:
        return None, "", 0.0

    text = str(raw).strip()

    if not text or text in (
        "-", "—", "–", "N/A", "n/a", "NA", "na", "nil", "Nil", "NIL",
        "nan", "NaN", "NAN", "not available", "Not Available", "N.A.", "n.a.",
        "#N/A", "#NA", "none", "None", "NONE", ".", "..", "...", "*", "**",
    ):
        return None, "", 0.0

    # Detect and strip percentage
    is_percent = bool(PERCENT_PATTERN.search(text))
    text = PERCENT_PATTERN.sub("", text)

    # Detect parenthetical negative
    is_negative = False
    m = PARENS_PATTERN.match(text.strip())
    if m:
        is_negative = True
        text = m.group(1)

    # Strip leading minus
    if text.strip().startswith("-"):
        is_negative = True
        text = text.strip().lstrip("-")

    # Strip currency symbols
    text = CURRENCY_PATTERN.sub("", text)

    # Detect multiplier suffix
    multiplier = Decimal("1")
    unit_label = unit_hint or ""

    mult_match = MULTIPLIER_SUFFIX_PATTERN.search(text)
    if mult_match:
        suffix = mult_match.group(1).lower()
        multiplier = UNIT_MULTIPLIERS.get(suffix, Decimal("1"))
        unit_label = mult_match.group(1)
        text = MULTIPLIER_SUFFIX_PATTERN.sub("", text)

    # Apply unit_hint multiplier if provided and no suffix found
    if unit_hint and not mult_match:
        hint_lower = unit_hint.lower()
        for key, mult in UNIT_MULTIPLIERS.items():
            if key in hint_lower:
                multiplier = mult
                unit_label = unit_hint
                break

    # Remove thousands separators (commas)
    text = text.replace(",", "").strip()

    if not text:
        return None, unit_label, 0.0

    try:
        value = Decimal(text) * multiplier
        if is_negative:
            value = -value
        if is_percent:
            unit_label = unit_label or "%"
        return value, unit_label, 1.0
    except InvalidOperation:
        logger.debug("Could not parse numeric value from: '%s'", raw)
        return None, unit_label, 0.0


def detect_unit_from_header(header_text: str) -> Optional[str]:
    """Try to detect a unit multiplier from a column or section header.

    Example: "Amount (₹ in Crores)" → "Cr"
    """
    m = MULTIPLIER_SUFFIX_PATTERN.search(header_text)
    if m:
        return m.group(1)
    return None
