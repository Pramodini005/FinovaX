"""Parser registry — routes files to the appropriate format-specific parser."""

from app.ingestion.parsers.pdf_parser import ParsedDocument, parse_pdf
from app.ingestion.parsers.docx_parser import parse_docx
from app.ingestion.parsers.excel_parser import parse_excel
from app.ingestion.parsers.csv_parser import parse_csv
from app.ingestion.parsers.txt_parser import parse_txt

PARSER_REGISTRY = {
    "pdf": parse_pdf,
    "docx": parse_docx,
    "xlsx": parse_excel,
    "csv": parse_csv,
    "txt": parse_txt,
}


def parse_document(file_path: str, extension: str) -> ParsedDocument:
    """Parse a document using the appropriate format-specific parser.

    Args:
        file_path: Path to the saved file.
        extension: File extension (without dot), e.g. 'pdf', 'csv'.

    Returns:
        ParsedDocument with extracted content.

    Raises:
        ValueError: If the extension is unsupported or parsing fails.
    """
    parser = PARSER_REGISTRY.get(extension)
    if parser is None:
        raise ValueError(f"No parser available for .{extension} files")
    return parser(file_path)
