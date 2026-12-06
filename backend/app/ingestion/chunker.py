"""Semantic text chunking with overlap and provenance tracking.

Splits cleaned text into chunks suitable for embedding and retrieval,
preserving source information (page, sheet, etc.) for every chunk.
"""

from dataclasses import dataclass
from app.core.config import settings


@dataclass
class Chunk:
    """A text chunk with provenance metadata."""
    content: str
    chunk_index: int
    page_number: int | None
    sheet_name: str | None
    row_range: str | None
    source_type: str  # "text", "table"
    content_length: int


def chunk_text(
    text: str,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
    page_number: int | None = None,
    sheet_name: str | None = None,
    source_type: str = "text",
    start_index: int = 0,
) -> list[Chunk]:
    """Split text into semantically meaningful chunks with controlled overlap.

    Strategy:
    1. Split by paragraph boundaries (double newlines) first.
    2. If a paragraph exceeds chunk_size, split by sentences.
    3. If a sentence exceeds chunk_size, split by words.
    4. Apply overlap by including trailing text from the previous chunk.

    Args:
        text: The cleaned text to chunk.
        chunk_size: Maximum characters per chunk. Defaults to config.
        chunk_overlap: Overlap characters between chunks. Defaults to config.
        page_number: Source page for provenance.
        sheet_name: Source sheet for provenance.
        source_type: "text" or "table".
        start_index: Starting chunk index (for multi-page documents).

    Returns:
        List of Chunk objects with provenance metadata.
    """
    if not text or not text.strip():
        return []

    chunk_size = chunk_size or settings.chunk_size
    chunk_overlap = chunk_overlap or settings.chunk_overlap

    # Split into paragraphs
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]

    # If no paragraph breaks, split by single newlines
    if len(paragraphs) <= 1:
        paragraphs = [p.strip() for p in text.split("\n") if p.strip()]

    # Build chunks by accumulating paragraphs
    chunks: list[Chunk] = []
    current_chunk_parts: list[str] = []
    current_length = 0
    chunk_idx = start_index

    for para in paragraphs:
        para_len = len(para)

        # If a single paragraph exceeds chunk_size, split it further
        if para_len > chunk_size:
            # Flush current accumulation
            if current_chunk_parts:
                chunk_text_val = "\n".join(current_chunk_parts)
                chunks.append(Chunk(
                    content=chunk_text_val,
                    chunk_index=chunk_idx,
                    page_number=page_number,
                    sheet_name=sheet_name,
                    row_range=None,
                    source_type=source_type,
                    content_length=len(chunk_text_val),
                ))
                chunk_idx += 1
                current_chunk_parts = []
                current_length = 0

            # Split long paragraph by sentences
            sub_chunks = _split_long_text(para, chunk_size)
            for sc in sub_chunks:
                chunks.append(Chunk(
                    content=sc,
                    chunk_index=chunk_idx,
                    page_number=page_number,
                    sheet_name=sheet_name,
                    row_range=None,
                    source_type=source_type,
                    content_length=len(sc),
                ))
                chunk_idx += 1
            continue

        # Check if adding this paragraph would exceed chunk_size
        new_length = current_length + para_len + (1 if current_chunk_parts else 0)
        if new_length > chunk_size and current_chunk_parts:
            # Flush current chunk
            chunk_text_val = "\n".join(current_chunk_parts)
            chunks.append(Chunk(
                content=chunk_text_val,
                chunk_index=chunk_idx,
                page_number=page_number,
                sheet_name=sheet_name,
                row_range=None,
                source_type=source_type,
                content_length=len(chunk_text_val),
            ))
            chunk_idx += 1

            # Apply overlap: carry the last part of previous chunk
            if chunk_overlap > 0 and current_chunk_parts:
                overlap_text = current_chunk_parts[-1]
                if len(overlap_text) <= chunk_overlap:
                    current_chunk_parts = [overlap_text]
                    current_length = len(overlap_text)
                else:
                    current_chunk_parts = []
                    current_length = 0
            else:
                current_chunk_parts = []
                current_length = 0

        current_chunk_parts.append(para)
        current_length += para_len + (1 if len(current_chunk_parts) > 1 else 0)

    # Flush remaining
    if current_chunk_parts:
        chunk_text_val = "\n".join(current_chunk_parts)
        chunks.append(Chunk(
            content=chunk_text_val,
            chunk_index=chunk_idx,
            page_number=page_number,
            sheet_name=sheet_name,
            row_range=None,
            source_type=source_type,
            content_length=len(chunk_text_val),
        ))

    return chunks


def _split_long_text(text: str, max_size: int) -> list[str]:
    """Split a long text block by sentence boundaries, then by words."""
    import re
    # Split by sentences (period/question/exclamation followed by space)
    sentences = re.split(r'(?<=[.!?])\s+', text)

    chunks = []
    current = ""

    for sentence in sentences:
        if len(sentence) > max_size:
            # Split by words as last resort
            if current:
                chunks.append(current.strip())
                current = ""
            words = sentence.split()
            word_chunk = ""
            for word in words:
                if len(word_chunk) + len(word) + 1 > max_size:
                    if word_chunk:
                        chunks.append(word_chunk.strip())
                    word_chunk = word
                else:
                    word_chunk = (word_chunk + " " + word).strip()
            if word_chunk:
                chunks.append(word_chunk.strip())
            continue

        if len(current) + len(sentence) + 1 > max_size:
            if current:
                chunks.append(current.strip())
            current = sentence
        else:
            current = (current + " " + sentence).strip()

    if current:
        chunks.append(current.strip())

    return chunks


def chunk_table_rows(
    table_data: list[list[str]],
    page_number: int | None = None,
    sheet_name: str | None = None,
    start_index: int = 0,
    rows_per_chunk: int = 10,
) -> list[Chunk]:
    """Chunk table data by groups of rows, preserving header context.

    Args:
        table_data: List of rows (each row is a list of cell strings).
        page_number: Source page.
        sheet_name: Source sheet name.
        start_index: Starting chunk index.
        rows_per_chunk: Number of data rows per chunk.

    Returns:
        List of Chunk objects representing table segments.
    """
    if not table_data or len(table_data) < 2:
        return []

    header = table_data[0]
    data_rows = table_data[1:]
    chunks = []
    chunk_idx = start_index

    for i in range(0, len(data_rows), rows_per_chunk):
        batch = data_rows[i:i + rows_per_chunk]
        # Include header in every chunk for context
        safe_header = [str(c) if c is not None else "" for c in header]
        lines = [" | ".join(safe_header)]
        for row in batch:
            safe_row = [str(c) if c is not None else "" for c in row]
            lines.append(" | ".join(safe_row))

        content = "\n".join(lines)
        row_start = i + 2  # 1-indexed, after header
        row_end = i + len(batch) + 1

        chunks.append(Chunk(
            content=content,
            chunk_index=chunk_idx,
            page_number=page_number,
            sheet_name=sheet_name,
            row_range=f"rows {row_start}-{row_end}",
            source_type="table",
            content_length=len(content),
        ))
        chunk_idx += 1

    return chunks
