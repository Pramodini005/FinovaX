"""Plain text parser.

Simple parser for .txt files.
"""

from app.ingestion.parsers.pdf_parser import ParsedDocument, ParsedPage


def parse_txt(file_path: str) -> ParsedDocument:
    """Parse a plain text file.

    Args:
        file_path: Path to the .txt file.

    Returns:
        ParsedDocument with the text as a single page.

    Raises:
        ValueError: If the file cannot be read or is empty.
    """
    try:
        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            text = f.read()
    except Exception as e:
        raise ValueError(f"Failed to read text file: {e}")

    text = text.strip()
    if not text:
        raise ValueError("Text file is empty.")

    pages = [ParsedPage(
        page_number=1,
        text=text,
        tables=[],
        source_type="text",
    )]

    return ParsedDocument(
        pages=pages,
        total_pages=1,
        metadata={"format": "txt"},
    )
