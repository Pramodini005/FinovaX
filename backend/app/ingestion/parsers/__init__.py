"""Parser registry — lazily routes files to the appropriate format-specific parser."""

from app.ingestion.parsers.models import ParsedDocument, ParsedPage


def parse_document(file_path: str, extension: str) -> ParsedDocument:
    """Parse a document using the appropriate format-specific parser.

    Lazy-imports only the parser needed for ``extension`` so unused C/XML/PDF
    libraries are not loaded into RAM unnecessarily.
    """
    ext = (extension or "").lower().lstrip(".")
    if ext == "pdf":
        from app.ingestion.parsers.pdf_parser import parse_pdf
        return parse_pdf(file_path)
    if ext == "docx":
        from app.ingestion.parsers.docx_parser import parse_docx
        return parse_docx(file_path)
    if ext == "xlsx":
        from app.ingestion.parsers.excel_parser import parse_excel
        return parse_excel(file_path)
    if ext == "csv":
        from app.ingestion.parsers.csv_parser import parse_csv
        return parse_csv(file_path)
    if ext == "txt":
        from app.ingestion.parsers.txt_parser import parse_txt
        return parse_txt(file_path)
    raise ValueError(f"No parser available for .{extension} files")


__all__ = ["ParsedDocument", "ParsedPage", "parse_document"]
