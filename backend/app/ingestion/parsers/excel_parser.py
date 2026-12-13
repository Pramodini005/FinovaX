"""Excel parser using openpyxl.

Extracts data from each sheet with sheet-name provenance.
"""

import openpyxl
from app.ingestion.parsers.models import ParsedDocument, ParsedPage


def parse_excel(file_path: str) -> ParsedDocument:
    """Parse an Excel file, extracting data from each sheet.

    Each sheet becomes a logical 'page' with sheet_name preserved
    for citation provenance.

    Args:
        file_path: Path to the .xlsx file.

    Returns:
        ParsedDocument with one ParsedPage per sheet.

    Raises:
        ValueError: If the file cannot be opened or is empty.
    """
    try:
        wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
    except Exception as e:
        raise ValueError(f"Failed to open Excel file: {e}")

    pages: list[ParsedPage] = []
    sheet_names: list[str] = []
    try:
        sheet_names = list(wb.sheetnames)
        for sheet_idx, sheet_name in enumerate(sheet_names):
            sheet = wb[sheet_name]
            rows = []
            table_data = []

            for row in sheet.iter_rows(values_only=True):
                # Convert cell values to strings
                str_row = [str(cell) if cell is not None else "" for cell in row]
                if any(cell.strip() for cell in str_row):
                    rows.append(" | ".join(str_row))
                    table_data.append(str_row)

            if rows:
                text = f"[Sheet: {sheet_name}]\n" + "\n".join(rows)
                pages.append(ParsedPage(
                    page_number=sheet_idx + 1,
                    text=text,
                    tables=[table_data] if table_data else [],
                    source_type="table",
                ))
    finally:
        wb.close()

    if not pages:
        raise ValueError("Excel file has no readable content.")

    return ParsedDocument(
        pages=pages,
        total_pages=len(pages),
        metadata={"format": "xlsx", "sheet_names": sheet_names},
    )
