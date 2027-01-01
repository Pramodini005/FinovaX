"""Document ingestion processor.

Orchestrates the complete pipeline:
validate → parse → clean → chunk → embed → store in ChromaDB + PostgreSQL.
"""

import asyncio
import gc
import uuid
import logging
import os
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.ingestion.parsers import parse_document
from app.ingestion.cleaner import clean_text
from app.ingestion.chunker import chunk_text, chunk_table_rows, Chunk
from app.rag.embeddings import generate_embeddings
from app.rag.vector_store import upsert_chunks
from app.models.document import Document, DocumentChunk, DocumentStatus

logger = logging.getLogger(__name__)

# Directory for uploaded files
UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


async def save_upload_file(content: bytes, filename: str, document_id: str) -> str:
    """Save uploaded file content to disk.

    Args:
        content: File bytes.
        filename: Original filename (sanitized).
        document_id: UUID for the document.

    Returns:
        Path to the saved file.
    """
    doc_dir = UPLOAD_DIR / document_id
    doc_dir.mkdir(parents=True, exist_ok=True)
    file_path = doc_dir / filename
    with open(file_path, "wb") as f:
        f.write(content)
    return str(file_path)


async def process_document(
    document_id: str,
    file_path: str,
    extension: str,
    db: AsyncSession,
) -> Document:
    """Process a document through the complete ingestion pipeline.

    Pipeline: parse → clean → chunk → embed → store (ChromaDB + PostgreSQL).

    Args:
        document_id: UUID of the document record.
        file_path: Path to the file on disk.
        extension: File type (pdf, docx, xlsx, csv, txt).
        db: Database session.

    Returns:
        Updated Document model with status and chunk count.
    """
    from sqlalchemy import select

    # Get the document record
    result = await db.execute(select(Document).where(Document.id == document_id))
    document = result.scalar_one_or_none()
    if not document:
        raise ValueError(f"Document {document_id} not found")

    try:
        # Update status to processing and commit immediately so lock is released
        document.status = DocumentStatus.PROCESSING
        await db.commit()
        await db.refresh(document)

        # 1. Parse (offloaded to worker thread so event loop stays responsive)
        logger.info(f"Parsing document {document_id} ({extension})")
        parsed = await asyncio.to_thread(parse_document, file_path, extension)
        document.total_pages = parsed.total_pages
        
        # 1.5 Extract structured metadata and financial data
        import re as _re
        filename_lower = document.original_filename.lower()
        filename_stem = _re.sub(r'\.[^.]+$', '', document.original_filename)  # strip extension

        # --- Universal Entity Detection ---
        # Strategy 1: Look for explicit company name patterns in filename
        # e.g. "TCS_FY2024.csv", "Infosys-Annual-2023.pdf", "Reliance_Q2_2024.xlsx"
        entity_name = "Unknown Entity"
        # Step 1: Replace underscores/dashes with spaces first
        #         (necessary so \b word boundaries work in next step)
        stem_clean = _re.sub(r'[_\-]+', ' ', filename_stem)
        # Step 2: Strip period/finance keywords using word boundaries
        stem_clean = _re.sub(
            r'(?i)\b(fy|q[1-4]) ?\d{4}\b|\b\d{4} ?\d{2}\b'
            r'|\bannual report\b|\bfinancial statement\b'
            r'|\bbalance sheet\b|\bincome statement\b|\bprofit loss\b'
            r'|\bcanonical\b|\bmaster\b|\bmonthly\b|\bquarterly\b|\bsegments?\b'
            r'|\boperational\b|\bgeography\b|\bgeographic\b|\btransaction\b|\bevidence\b'
            r'|\breport\b|\bstatement\b|\bfinancials?\b|\bdata\b|\bar\b|\bfy\b|\bq[1-4]\b|\b\d{4}\b',
            ' ', stem_clean
        )
        # Step 3: Collapse extra whitespace
        stem_clean = _re.sub(r'\s+', ' ', stem_clean).strip()
        # If we got something meaningful (at least 2 chars), use it as entity hint
        if len(stem_clean) >= 2:
            # Title-case it as the entity name
            entity_name = stem_clean.title()

        # Strategy 2: If document already has entity_name set (user-provided), keep it
        if document.entity_name and document.entity_name not in ("Unknown Entity", "", None):
            entity_name = document.entity_name

        # Strategy 3: Scan first page text for company name patterns
        if entity_name == "Unknown Entity" and parsed.pages:
            first_text = (parsed.pages[0].text or "")[:2000]
            # Look for "X Limited", "X Corp", "X Inc", "X Ltd", "X Technologies", "X Industries"
            company_pattern = _re.search(
                r'\b([A-Z][A-Za-z\s&]{2,50}?)\s+(?:Limited|Ltd\.?|Corp\.?|Corporation|Inc\.?|Incorporated|PLC|LLP|Industries|Technologies|Infosystems|Services|Solutions|Group|Holdings)\b',
                first_text
            )
            if company_pattern:
                entity_name = company_pattern.group(0).strip()

        # --- Universal Period Detection ---
        period_label = "Unknown Period"
        # Scan filename for FY/Q patterns with years 2015-2030
        fy_match = _re.search(r'(?i)fy[_\-]?(20[1-3]\d)', filename_lower)
        q_match = _re.search(r'(?i)(q[1-4])[_\-]?(20[1-3]\d)', filename_lower)
        yr_match = _re.search(r'(?i)(?<![\d])(20[1-3]\d)(?![\d])', filename_lower)

        if fy_match:
            period_label = f"FY{fy_match.group(1)}"
        elif q_match:
            period_label = f"{q_match.group(1).upper()} {q_match.group(2)}"
        elif yr_match:
            period_label = f"FY{yr_match.group(1)}"

        # Strategy 2: Scan first page text for period patterns if filename didn't yield result
        if period_label == "Unknown Period" and parsed.pages:
            first_text = (parsed.pages[0].text or "")[:2000]
            fy_text = _re.search(r'(?i)(?:financial year|fy|for the year)\s*(?:ended|ending)?\s*(?:march|april|june|dec|jan|sep|31|30)?\s*(?:20[1-3]\d)', first_text)
            if fy_text:
                yr_in_text = _re.search(r'20[1-3]\d', fy_text.group(0))
                if yr_in_text:
                    period_label = f"FY{yr_in_text.group(0)}"

        document.entity_name = entity_name
        document.reporting_period = period_label
        
        from app.extraction.normalizer import FinancialDataNormalizer
        from app.models.financial_data import FinancialDataRecord
        normalizer = FinancialDataNormalizer()
        
        extracted_records = []
        if extension == "csv":
            from app.ingestion.parsers.csv_parser import read_csv_resilient
            from app.extraction.value_parser import detect_unit_from_header
            try:
                df = await asyncio.to_thread(read_csv_resilient, file_path, None)
                rows = df.to_dict(orient="records")
                # Detect unit hint from column headers (e.g., "Amount (₹ in Crores)")
                unit_hint = None
                for col in df.columns:
                    unit_hint = detect_unit_from_header(str(col))
                    if unit_hint:
                        break
                extracted_records = await normalizer.extract_from_csv(
                    rows=rows,
                    document_id=document_id,
                    entity_name=entity_name,
                    period_label=period_label,
                    unit_hint=unit_hint,
                )
            except Exception as e:
                logger.warning(f"Failed to extract structured data from CSV {document_id}: {e}")

                
        elif extension == "xlsx":
            import pandas as pd
            try:
                sheets = await asyncio.to_thread(pd.read_excel, file_path, sheet_name=None, header=None, keep_default_na=False)
                sheets_data = {s: df.values.tolist() for s, df in sheets.items()}
                extracted_records = await normalizer.extract_from_excel(
                    sheets=sheets_data,
                    document_id=document_id,
                    entity_name=entity_name,
                    period_label=period_label
                )
            except Exception as e:
                logger.warning(f"Failed to extract structured data from Excel {document_id}: {e}")

        elif extension == "docx":
            try:
                # Gather tables and paragraphs from parsed document
                doc_tables = []
                for p in parsed.pages:
                    doc_tables.extend(p.tables)
                paragraphs = [line for line in parsed.pages[0].text.split("\n") if line.strip() and not line.startswith("[TABLE DATA]")] if parsed.pages else []
                extracted_records = await normalizer.extract_from_docx(
                    tables=doc_tables,
                    paragraphs=paragraphs,
                    document_id=document_id,
                    entity_name=entity_name,
                    period_label=period_label,
                )
            except Exception as e:
                logger.warning(f"Failed to extract structured data from DOCX {document_id}: {e}")

        elif extension in ("txt", "pdf"):
            try:
                full_text = "\n".join([page.text for page in parsed.pages if page.text])
                pdf_tables = []
                for p in parsed.pages:
                    pdf_tables.extend(p.tables)
                if full_text.strip():
                    extracted_records = await normalizer.extract_from_text(
                        text_content=full_text,
                        document_id=document_id,
                        entity_name=entity_name,
                        period_label=period_label,
                        tables=pdf_tables if pdf_tables else None,
                    )
            except Exception as e:
                logger.warning(f"Failed to extract structured data from {extension} {document_id}: {e}")

        field_names = sorted(list(set(r.field_name for r in extracted_records)))
        logger.info(
            f"{extension.upper()} extraction: {len(extracted_records)} records, "
            f"entity='{entity_name}', period='{period_label}', doc_id='{document_id}', "
            f"fields={field_names}"
        )

        financial_records = []
        for result in extracted_records:
            record = FinancialDataRecord(
                id=result.id,
                document_id=result.document_id,
                chunk_id=result.chunk_id,
                entity_name=result.entity_name,
                period_label=result.period_label,
                field_name=result.field_name,
                value=result.value,
                unit=result.unit,
                source_page=result.source_page,
                source_sheet=result.source_sheet,
                source_row=result.source_row,
                extraction_method=result.extraction_method,
                confidence=result.confidence,
            )
            financial_records.append(record)

        # 2. Clean + Chunk
        logger.info(f"Chunking document {document_id}")
        all_chunks: list[Chunk] = []
        chunk_offset = 0

        for page in parsed.pages:
            # Clean text
            cleaned = clean_text(page.text)

            # Determine sheet name from the text if it's an Excel file
            sheet_name = None
            if extension == "xlsx" and "[Sheet:" in page.text:
                import re
                match = re.search(r"\[Sheet:\s*(.+?)\]", page.text)
                if match:
                    sheet_name = match.group(1)

            # Chunk the text content (skip duplicate raw-text dump for CSV/XLSX since tables preserve headers cleanly)
            if cleaned and not (extension in ("csv", "xlsx") and page.tables):
                text_chunks = chunk_text(
                    cleaned,
                    page_number=page.page_number,
                    sheet_name=sheet_name,
                    source_type=page.source_type,
                    start_index=chunk_offset,
                )
                all_chunks.extend(text_chunks)
                chunk_offset += len(text_chunks)

            # Chunk tables separately if present, scaling batch size for large spreadsheets
            for table in page.tables:
                row_count = max(0, len(table) - 1)
                rows_per_chunk = 40 if row_count > 600 else (25 if row_count > 150 else 10)
                table_chunks = chunk_table_rows(
                    table,
                    page_number=page.page_number,
                    sheet_name=sheet_name,
                    start_index=chunk_offset,
                    rows_per_chunk=rows_per_chunk,
                )
                all_chunks.extend(table_chunks)
                chunk_offset += len(table_chunks)

        if not all_chunks:
            document.status = DocumentStatus.FAILED
            document.error_message = "No content could be extracted from the document."
            await db.flush()
            return document

        logger.info(f"Generated {len(all_chunks)} chunks for document {document_id}")

        # 3. Generate embeddings (offloaded to worker thread)
        logger.info(f"Generating embeddings for {len(all_chunks)} chunks")
        chunk_texts = [c.content for c in all_chunks]
        embeddings = await asyncio.to_thread(generate_embeddings, chunk_texts)

        # 4. Prepare ChromaDB metadata and IDs
        chromadb_ids = []
        chromadb_metadatas = []
        db_chunks = []

        for chunk, embedding in zip(all_chunks, embeddings):
            chromadb_id = f"{document_id}_chunk_{chunk.chunk_index}"
            chromadb_ids.append(chromadb_id)

            # Metadata stored in ChromaDB for filtering.
            # owner_id is stored here so tenant isolation can be enforced at
            # the vector-store query level, independently of PostgreSQL.
            metadata = {
                "document_id": document_id,
                "owner_id": document.owner_id,  # tenant isolation
                "document_name": document.original_filename,
                "document_type": extension,
                "page_number": chunk.page_number or 0,
                "chunk_index": chunk.chunk_index,
                "source_type": chunk.source_type,
            }
            if chunk.sheet_name:
                metadata["sheet_name"] = chunk.sheet_name
            if chunk.row_range:
                metadata["row_range"] = chunk.row_range

            chromadb_metadatas.append(metadata)

            # PostgreSQL chunk record
            db_chunk = DocumentChunk(
                id=str(uuid.uuid4()),
                document_id=document_id,
                chunk_index=chunk.chunk_index,
                content=chunk.content,
                content_length=chunk.content_length,
                page_number=chunk.page_number,
                sheet_name=chunk.sheet_name,
                row_range=chunk.row_range,
                source_type=chunk.source_type,
                chromadb_id=chromadb_id,
                embedding_model=settings.embedding_model,
            )
            db_chunks.append(db_chunk)

        # 5. Store in ChromaDB (offloaded to worker thread)
        logger.info(f"Storing {len(chromadb_ids)} chunks in ChromaDB")
        await asyncio.to_thread(
            upsert_chunks,
            ids=chromadb_ids,
            embeddings=embeddings,
            documents=chunk_texts,
            metadatas=chromadb_metadatas,
        )

        # 6. Store chunk metadata and financial records in Database
        logger.info(f"Storing {len(db_chunks)} chunk records and {len(financial_records)} financial records in Database")
        from sqlalchemy import delete
        await db.execute(delete(FinancialDataRecord).where(FinancialDataRecord.document_id == document_id))
        for record in financial_records:
            db.add(record)
        for db_chunk in db_chunks:
            db.add(db_chunk)

        # Update document status and commit
        document.total_pages = parsed.total_pages
        document.entity_name = entity_name
        document.reporting_period = period_label
        document.status = DocumentStatus.COMPLETED
        document.total_chunks = len(all_chunks)
        await db.commit()
        await db.refresh(document)

        logger.info(f"Document {document_id} processed successfully: {len(all_chunks)} chunks")
        return document

    except Exception as e:
        logger.error(f"Document processing failed for {document_id}: {e}", exc_info=True)
        await db.rollback()
        try:
            res = await db.execute(select(Document).where(Document.id == document_id))
            doc = res.scalar_one_or_none()
            if doc:
                doc.status = DocumentStatus.FAILED
                doc.error_message = str(e)[:500]
                await db.commit()
                return doc
        except Exception as inner_e:
            logger.error(f"Failed to persist failure status for {document_id}: {inner_e}")
        return document
    finally:
        gc.collect()


