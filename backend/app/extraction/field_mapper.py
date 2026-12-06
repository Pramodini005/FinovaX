"""Field mapping: row labels → canonical financial field names.

Strategy (deterministic first, LLM fallback):
  1. Regex patterns cover 95%+ of standard labels.
  2. If no regex matches, an LLM classifies the label (never produces a number).
"""

import re
import logging
from typing import Optional

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Canonical field names
# ---------------------------------------------------------------------------
CANONICAL_FIELDS = [
    "revenue",
    "cost_of_goods_sold",
    "gross_profit",
    "operating_expenses",
    "operating_profit",
    "interest_expense",
    "tax_expense",
    "net_income",
    "total_current_assets",
    "total_current_liabilities",
    "inventory",
    "cash_and_equivalents",
    "accounts_receivable",
    "total_assets",
    "total_liabilities",
    "total_debt",
    "total_equity",
    "depreciation",
    "operating_cash_flow",
    "capital_expenditure",
    "ebit",
    "ebitda",
    "retained_earnings",
    "shares_outstanding",
    "earnings_per_share",
]

# ---------------------------------------------------------------------------
# Rule-based patterns (deterministic)
# ---------------------------------------------------------------------------
FIELD_PATTERNS: dict[str, list[str]] = {
    "revenue": [
        r"(?i)^total\s*revenue",
        r"(?i)^net\s*sales",
        r"(?i)^total\s*sales",
        r"(?i)^revenue(\s*from\s*(operations|contracts\s*with\s*customers))?$",
        r"(?i)^revenue\s*from\s*operations",
        r"(?i)^sales(\s*\&?\s*revenue)?$",
        r"(?i)^turnover$",
        r"(?i)^operating\s*revenue$",
        r"(?i)^sales\s*(and|&)\s*services?$",
        r"(?i)^gross\s*revenue$",
        r"(?i)^revenue\s*\(gross\)$",
        r"(?i)^total\s*income\s*from\s*operations$",
    ],
    "cost_of_goods_sold": [
        r"(?i)^cost\s*of\s*(goods\s*sold|revenue|sales|services?)",
        r"(?i)^cost\s*of\s*materials?\s*consumed",
        r"(?i)^cost\s*of\s*software\s*(&|and)\s*subcontracting",
        r"(?i)^cogs$",
        r"(?i)^direct\s*costs?$",
        r"(?i)^operating\s*costs?$",
    ],
    "gross_profit": [
        r"(?i)^gross\s*profit",
        r"(?i)^gross\s*margin(\s*amount)?$",
        r"(?i)^gross\s*contribution$",
    ],
    "operating_expenses": [
        r"(?i)^(total\s*)?operating\s*exp(enses)?",
        r"(?i)^opex$",
        r"(?i)^selling.*general.*admin",
        r"(?i)^sg&?a$",
        r"(?i)^employee\s*benefit\s*expenses?",
    ],
    "operating_profit": [
        r"(?i)^operating\s*(profit|income|earnings|result)",
        r"(?i)^operating\s*profit\s*\(ebit\)",
        r"(?i)^ebit(\s*\(operating\s*profit\))?$",
        r"(?i)^profit\s*from\s*operations",
        r"(?i)^income\s*from\s*operations",
        r"(?i)^operating\s*(profit|income)\s*(\/|\s*\(loss\))",
        r"(?i)^operating\s*margin\s*\(amount\)",
        r"(?i)^earnings\s*from\s*operations",
    ],
    "interest_expense": [
        r"(?i)^interest\s*(expense|cost|charges?|and\s*finance\s*charges?)",
        r"(?i)^finance\s*(costs?|charges?|expense)",
        r"(?i)^borrowing\s*costs?",
    ],
    "tax_expense": [
        r"(?i)^(income\s*)?tax\s*(expense|provision|charge)",
        r"(?i)^provision\s*for\s*(income\s*)?tax",
        r"(?i)^corporate\s*tax",
        r"(?i)^current\s*tax(\s*expense)?",
    ],
    "net_income": [
        r"(?i)^net\s*(profit|income|earnings)(\s*after\s*tax)?",
        r"(?i)^profit\s*after\s*tax",
        r"(?i)^profit\s*(for|of)\s*the\s*(year|period)",
        r"(?i)^profit\s*attributable\s*to\s*(owners|shareholders|equity\s*holders)",
        r"(?i)^net\s*(profit|income)\s*for\s*the\s*(year|period)",
        r"(?i)^pat$",
        r"(?i)^bottom\s*line$",
        r"(?i)^net\s*earnings$",
    ],
    "total_current_assets": [
        r"(?i)^total\s*current\s*assets\b",
        r"(?i)^current\s*assets(\s*total)?$",
    ],
    "total_current_liabilities": [
        r"(?i)^total\s*current\s*liabilit",
        r"(?i)^current\s*liabilit",
    ],
    "inventory": [
        r"(?i)^inventor(y|ies)(\s*\(?net\)?)?$",
        r"(?i)^stock(\s*in\s*trade)?$",
    ],
    "cash_and_equivalents": [
        r"(?i)^cash(\s*(and|&)\s*(cash\s*)?equivalents?)?$",
        r"(?i)^cash\s*and\s*cash\s*equivalents",
        r"(?i)^cash\s*&\s*cash\s*equivalents",
        r"(?i)^cash\s*and\s*equivalents",
        r"(?i)^cash\s*&\s*equivalents",
        r"(?i)^cash\s*(on\s*hand|at\s*bank)",
        r"(?i)^cash\s*(and|&)\s*bank\s*balances?",
        r"(?i)^bank\s*balances?",
        r"(?i)^cash\s*(and|&)\s*short[- ]term\s*investments?",
        r"(?i)^liquid\s*assets$",
        r"(?i)^cash$",
    ],
    "accounts_receivable": [
        r"(?i)^(trade\s*)?(accounts?\s*)?receivables?$",
        r"(?i)^debtors?(\s*\(?net\)?)?$",
        r"(?i)^sundry\s*debtors?$",
    ],
    "total_assets": [
        r"(?i)^total\s*assets",
        r"(?i)^assets?\s*total$",
    ],
    "total_liabilities": [
        r"(?i)^total\s*liabilit",
        r"(?i)^liabilit\w+\s*total$",
    ],
    "total_debt": [
        r"(?i)^total\s*(financial\s*)?debt",
        r"(?i)^total\s*debt$",
        r"(?i)^total\s*borrowings?",
        r"(?i)^debt$",
        r"(?i)^borrowings?(\s*total)?$",
        r"(?i)^(short[- ]term|long[- ]term)\s*(debt|borrowings?)\s*(\+|and|&)",
        r"(?i)^total\s*loans?\s*(and|&)\s*borrowings?",
        r"(?i)^interest[- ]bearing\s*(loans?\s*(and|&)\s*)?borrowings?",
        r"(?i)^notes\s*payable\s*(and|&)\s*long[- ]term\s*debt",
        r"(?i)^financial\s*debt$",
    ],
    "total_equity": [
        r"(?i)^(total\s*)?(shareholders?'?|stockholders?'?|owners?'?)\s*(equity|funds)",
        r"(?i)^total\s*equity",
        r"(?i)^equity$",
        r"(?i)^net\s*worth$",
        r"(?i)^equity\s*capital(\s*total)?$",
        r"(?i)^share\s*capital\s*(&|and)\s*(other\s*)?reserves",
        r"(?i)^equity\s*attributable\s*to\s*(the\s*)?(owners|shareholders)?",
        r"(?i)^stockholders?'?\s*equity",
        r"(?i)^shareholders?'?\s*equity",
        r"(?i)^members?'?\s*equity",
        r"(?i)^partners?'?\s*capital",
        r"(?i)^total\s*shareholders?'?\s*funds?",
    ],
    "depreciation": [
        r"(?i)^depreciation(\s*(and|&)\s*amortization)?",
        r"(?i)^d&?a$",
        r"(?i)^amortization(\s*(and|&)\s*depreciation)?",
    ],
    "operating_cash_flow": [
        r"(?i)^(net\s*)?cash\s*(flows?\s*)?(provided\s*by|used\s*in|from|generated\s*(from|by))\s*operating\s*(activities|operations)?",
        r"(?i)^cash\s*flows?\s*from\s*operating\s*activities",
        r"(?i)^operating\s*cash\s*flow",
        r"(?i)^cash\s*flow\s*from\s*operations",
        r"(?i)^cash\s*from\s*operations",
        r"(?i)^operating\s*cash\s*flows?",
        r"(?i)^cfo$",
    ],
    "capital_expenditure": [
        r"(?i)^cap(ital\s*)?ex(penditures?)?",
        r"(?i)^capital\s*additions?",
        r"(?i)^purchase\s*of\s*(property|fixed\s*assets?|ppe)",
        r"(?i)^payments?\s*for\s*(property,\s*plant\s*(&|and)\s*equipment|ppe|fixed\s*assets?)",
        r"(?i)^additions?\s*to\s*(ppe|fixed\s*assets?|property)",
        r"(?i)^purchase\s*of\s*property,\s*plant\s*(&|and)\s*equipment",
        r"(?i)^investments?\s*in\s*(property,\s*plant\s*(&|and)\s*equipment|ppe|fixed\s*assets?)",
    ],
    "ebit": [
        r"(?i)^ebit$",
        r"(?i)^earnings\s*before\s*interest\s*(and\s*)?tax",
    ],
    "ebitda": [
        r"(?i)^ebitda$",
        r"(?i)^earnings\s*before\s*interest.*tax.*depreciation",
    ],
    "retained_earnings": [
        r"(?i)^retained\s*earnings?",
        r"(?i)^retained\s*profits?",
        r"(?i)^reserves\s*(and\s*surplus)?$",
    ],
    "shares_outstanding": [
        r"(?i)^(weighted\s*average\s*)?(number\s*of\s*)?shares?\s*(outstanding|issued)",
        r"(?i)^equity\s*shares?\s*outstanding",
    ],
    "earnings_per_share": [
        r"(?i)^(basic\s*)?earnings\s*per\s*share",
        r"(?i)^eps$",
        r"(?i)^net\s*profit\s*per\s*share",
    ],
}

# Pre-compile patterns for performance
_COMPILED_PATTERNS: dict[str, list[re.Pattern]] = {
    field: [re.compile(pat) for pat in pats]
    for field, pats in FIELD_PATTERNS.items()
}


def map_label_to_field(label: str) -> Optional[str]:
    """Map a raw row label to a canonical field name.

    Returns the canonical field name if matched, or None if no match found.
    The caller should use LLM fallback when this returns None.
    """
    cleaned = label.strip()

    for field, patterns in _COMPILED_PATTERNS.items():
        for pattern in patterns:
            if pattern.search(cleaned):
                logger.debug("Mapped '%s' → '%s' (rule-based)", cleaned, field)
                return field

    logger.debug("No rule match for label: '%s'", cleaned)
    return None


async def map_label_to_field_llm(label: str, llm_service) -> Optional[str]:
    """LLM fallback: classify label when regex fails.

    The LLM classifies only — it never produces a numeric value.
    Returns a canonical field name or 'unknown'.
    """
    options = ", ".join(CANONICAL_FIELDS)
    prompt = (
        f"You are a financial data classification assistant.\n"
        f"Given the row label: '{label}'\n"
        f"Which canonical financial field does it most closely represent?\n"
        f"Options: {options}, unknown\n"
        f"Respond with ONLY the canonical field name (one word/phrase from the options list).\n"
        f"If none match, respond with 'unknown'."
    )

    try:
        result = await llm_service.generate_text(prompt)
        candidate = result.strip().lower().replace(" ", "_")
        if candidate in CANONICAL_FIELDS:
            logger.info("LLM mapped '%s' → '%s'", label, candidate)
            return candidate
        logger.warning("LLM returned unknown field '%s' for label '%s'", candidate, label)
        return None
    except Exception as exc:
        logger.error("LLM field mapping failed for '%s': %s", label, exc)
        return None
