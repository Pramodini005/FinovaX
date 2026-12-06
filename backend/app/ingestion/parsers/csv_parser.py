"""CSV parser using pandas.

Extracts tabular data from CSV files with row-level provenance.
"""

import pandas as pd
from app.ingestion.parsers.pdf_parser import ParsedDocument, ParsedPage


def parse_csv(file_path: str) -> ParsedDocument:
    """Parse a CSV file into structured tabular content.

    Args:
        file_path: Path to the CSV file.

    Returns:
        ParsedDocument with the CSV content as a single page.

    Raises:
        ValueError: If the CSV cannot be read or is empty.
    """
    try:
        df = pd.read_csv(file_path, dtype=str, keep_default_na=False)
    except Exception as e:
        raise ValueError(f"Failed to read CSV: {e}")

    if df.empty:
        raise ValueError("CSV file is empty.")

    # Build text representation for semantic search
    lines = []
    header = " | ".join(df.columns.tolist())
    lines.append(f"[Header] {header}")

    table_data = [df.columns.tolist()]  # Header as first row

    for idx, row in df.iterrows():
        row_values = row.tolist()
        row_text = " | ".join(str(v) for v in row_values)
        lines.append(f"[Row {idx + 1}] {row_text}")
        table_data.append([str(v) for v in row_values])

    text = "\n".join(lines)

    pages = [ParsedPage(
        page_number=1,
        text=text,
        tables=[table_data],
        source_type="table",
    )]

    return ParsedDocument(
        pages=pages,
        total_pages=1,
        metadata={
            "format": "csv",
            "columns": df.columns.tolist(),
            "row_count": len(df),
        },
    )
