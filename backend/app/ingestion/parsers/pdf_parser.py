"""PDF parser using PyMuPDF.

Extracts text and table content with page-level provenance.
"""

from dataclasses import dataclass, field
import pymupdf
import logging

logger = logging.getLogger(__name__)


@dataclass
class ParsedPage:
    """Parsed content from a single page of a document."""
    page_number: int  # 1-indexed
    text: str
    tables: list[list[list[str]]] = field(default_factory=list)  # list of tables, each = list of rows
    source_type: str = "text"


@dataclass
class ParsedDocument:
    """Full parsed output from a document."""
    pages: list[ParsedPage]
    total_pages: int
    metadata: dict = field(default_factory=dict)


def parse_pdf(file_path: str) -> ParsedDocument:
    """Parse a PDF file, extracting text and tables from each page.

    Args:
        file_path: Path to the PDF file.

    Returns:
        ParsedDocument with per-page text and table content.

    Raises:
        ValueError: If the PDF cannot be opened or has no readable content.
    """
    try:
        doc = pymupdf.open(file_path)
    except Exception as e:
        raise ValueError(f"Failed to open PDF: {e}")

    if doc.page_count == 0:
        raise ValueError("PDF has no pages.")

    pages: list[ParsedPage] = []

    for page_idx in range(doc.page_count):
        page = doc[page_idx]
        page_number = page_idx + 1

        # Extract text
        text = page.get_text("text")

        # Extract tables using PyMuPDF's table finder
        tables = []
        try:
            table_finder = page.find_tables()
            for table in table_finder.tables:
                table_data = table.extract()
                if table_data and any(any(cell for cell in row) for row in table_data):
                    tables.append(table_data)
        except Exception as e:
            logger.warning(f"Failed to extract tables on page {page_number}: {e}")

        if text.strip() or tables:
            pages.append(ParsedPage(
                page_number=page_number,
                text=text.strip(),
                tables=tables,
                source_type="table" if tables and not text.strip() else "text",
            ))

    doc.close()

    if not pages:
        raise ValueError("PDF has no readable text content.")

    return ParsedDocument(
        pages=pages,
        total_pages=len(pages),
        metadata={"format": "pdf"},
    )
