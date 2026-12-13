"""Shared dataclass models for parsed document output."""

from dataclasses import dataclass, field


@dataclass
class ParsedPage:
    """Parsed content from a single page or logical sheet of a document."""
    page_number: int  # 1-indexed
    text: str
    tables: list[list[list[str]]] = field(default_factory=list)
    source_type: str = "text"


@dataclass
class ParsedDocument:
    """Full parsed output from a document."""
    pages: list[ParsedPage]
    total_pages: int
    metadata: dict = field(default_factory=dict)
