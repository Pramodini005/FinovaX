"""DOCX parser using python-docx.

Extracts paragraphs and tables from Word documents.
"""

from docx import Document as DocxDocument
from app.ingestion.parsers.pdf_parser import ParsedDocument, ParsedPage


def parse_docx(file_path: str) -> ParsedDocument:
    """Parse a DOCX file, extracting paragraphs and tables.

    Args:
        file_path: Path to the DOCX file.

    Returns:
        ParsedDocument with content as a single logical page.

    Raises:
        ValueError: If the file cannot be opened or is empty.
    """
    try:
        doc = DocxDocument(file_path)
    except Exception as e:
        raise ValueError(f"Failed to open DOCX: {e}")

    # Extract paragraphs
    paragraphs = []
    for para in doc.paragraphs:
        text = para.text.strip()
        if text:
            paragraphs.append(text)

    # Extract tables
    tables = []
    for table in doc.tables:
        table_data = []
        for row in table.rows:
            row_data = [cell.text.strip() for cell in row.cells]
            table_data.append(row_data)
        if table_data:
            tables.append(table_data)

    full_text = "\n".join(paragraphs)

    if not full_text.strip() and not tables:
        raise ValueError("DOCX has no readable content.")

    # Add table content as text for searchability
    table_texts = []
    for table in tables:
        for row in table:
            table_texts.append(" | ".join(row))

    if table_texts:
        full_text = full_text + "\n\n[TABLE DATA]\n" + "\n".join(table_texts)

    pages = [ParsedPage(
        page_number=1,
        text=full_text,
        tables=tables,
        source_type="text" if paragraphs else "table",
    )]

    return ParsedDocument(
        pages=pages,
        total_pages=1,
        metadata={"format": "docx"},
    )
