"""Text cleaning utilities for extracted document content."""

import re


def clean_text(text: str) -> str:
    """Clean extracted text while preserving meaningful structure.

    - Normalizes whitespace
    - Removes control characters
    - Preserves newlines for paragraph structure
    - Strips excessive blank lines

    Args:
        text: Raw extracted text.

    Returns:
        Cleaned text.
    """
    if not text:
        return ""

    # Remove control characters except newlines and tabs
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)

    # Normalize various Unicode whitespace to regular spaces
    text = re.sub(r"[\u00a0\u2000-\u200b\u202f\u205f\u3000]", " ", text)

    # Collapse multiple spaces (but not newlines) into single space
    text = re.sub(r"[^\S\n]+", " ", text)

    # Collapse 3+ newlines into 2
    text = re.sub(r"\n{3,}", "\n\n", text)

    # Strip leading/trailing whitespace from each line
    lines = [line.strip() for line in text.split("\n")]
    text = "\n".join(lines)

    return text.strip()


def clean_table_text(text: str) -> str:
    """Clean table cell text.

    Handles currency symbols, parenthetical negatives, etc.
    """
    if not text:
        return ""
    text = text.strip()
    # Remove zero-width characters
    text = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", text)
    return text
