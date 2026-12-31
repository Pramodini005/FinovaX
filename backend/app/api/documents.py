"""Document management API — upload, list, detail, delete, processing status."""

import os
import shutil
import uuid
import logging

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, func

from app.database.connection import get_db
from app.core.security import get_current_user
from app.models.document import Document, DocumentChunk, DocumentStatus
from app.models.financial_data import FinancialDataRecord
from app.schemas.documents import DocumentResponse, DocumentListResponse
from app.ingestion.validators import (
    validate_file_extension, validate_file_size,
    validate_file_content_bytes, sanitize_filename,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/documents", tags=["Documents"])


@router.post("/upload", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Upload a financial document for processing.

    Supported formats: PDF, DOCX, XLSX, CSV, TXT.
    The document will be parsed, chunked, embedded, and stored.
    """

    # Validate
    original_filename = sanitize_filename(file.filename or "unknown")
    extension = validate_file_extension(original_filename)

    content = await file.read()
    file_size = len(content)
    validate_file_size(file_size)
    validate_file_content_bytes(content, extension)

    # Lazy import heavy parsers/embeddings/ChromaDB so FastAPI binds port fast on boot
    from app.ingestion.processor import save_upload_file, process_document

    # Create document record
    document_id = str(uuid.uuid4())
    stored_filename = f"{document_id}.{extension}"

    file_path = await save_upload_file(content, stored_filename, document_id)
    del content  # Free uploaded bytes buffer before parsing/chunking/embedding

    document = Document(
        id=document_id,
        owner_id=user_id,
        filename=stored_filename,
        original_filename=original_filename,
        document_type=extension,
        file_size=file_size,
        file_path=file_path,
        status=DocumentStatus.PENDING,
    )
    db.add(document)
    await db.commit()
    await db.refresh(document)

    # Process document (synchronous for M1 — can be made async with task queue later)
    try:
        document = await process_document(document_id, file_path, extension, db)
    except Exception as e:
        logger.error(f"Processing failed for {document_id}: {e}", exc_info=True)
        try:
            document.status = DocumentStatus.FAILED
            document.error_message = str(e)[:500]
            await db.commit()
        except Exception:
            pass

    return DocumentResponse.model_validate(document)


@router.get("/", response_model=DocumentListResponse)
async def list_documents(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all documents uploaded by the current user."""
    result = await db.execute(
        select(Document)
        .where(Document.owner_id == user_id)
        .order_by(Document.created_at.desc())
    )
    documents = result.scalars().all()

    return DocumentListResponse(
        documents=[DocumentResponse.model_validate(d) for d in documents],
        total=len(documents),
    )


@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document(
    document_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get details of a specific document."""
    result = await db.execute(
        select(Document).where(
            Document.id == document_id,
            Document.owner_id == user_id,
        )
    )
    document = result.scalar_one_or_none()

    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    return DocumentResponse.model_validate(document)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    document_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a document and its associated chunks, financial records, and stored file."""
    result = await db.execute(
        select(Document).where(
            Document.id == document_id,
            Document.owner_id == user_id,
        )
    )
    document = result.scalar_one_or_none()

    if not document:
        raise HTTPException(status_code=404, detail="Document not found")

    file_path = document.file_path

    # Delete from ChromaDB
    try:
        from app.rag.vector_store import delete_document_chunks
        delete_document_chunks(document_id)
    except Exception as e:
        logger.warning(f"Failed to delete ChromaDB chunks for {document_id}: {e}")

    # Explicitly remove extracted financial data records (safe even if DB cascades are off)
    await db.execute(
        delete(FinancialDataRecord).where(FinancialDataRecord.document_id == document_id)
    )

    # Delete from database (cascade deletes chunks)
    await db.delete(document)
    await db.commit()

    # Remove uploaded file and its parent directory on disk
    if file_path and os.path.exists(file_path):
        try:
            parent_dir = os.path.dirname(file_path)
            os.remove(file_path)
            if os.path.isdir(parent_dir) and not os.listdir(parent_dir):
                shutil.rmtree(parent_dir, ignore_errors=True)
        except Exception as e:
            logger.warning(f"Failed to remove physical file for {document_id}: {e}")


