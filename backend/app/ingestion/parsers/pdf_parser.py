"""PDF parser using PyMuPDF.

Extracts text and table content with page-level provenance.
"""

import pymupdf
import logging

from app.ingestion.parsers.models import ParsedDocument, ParsedPage

logger = logging.getLogger(__name__)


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

    pages: list[ParsedPage] = []
    try:
        if doc.page_count == 0:
            raise ValueError("PDF has no pages.")

        for page_idx in range(doc.page_count):
            page = doc[page_idx]
            page_number = page_idx + 1

            # Extract text
            text = page.get_text("text")

            # Extract tables using PyMuPDF's table finder only on pages with numeric content
            tables = []
            if sum(ch.isdigit() for ch in text) >= 8:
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
    finally:
        doc.close()

    if not pages:
        raise ValueError("PDF has no readable text content.")

    return ParsedDocument(
        pages=pages,
        total_pages=len(pages),
        metadata={"format": "pdf"},
    )
