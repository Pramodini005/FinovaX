"""Pydantic schemas for document and chat endpoints."""

from datetime import datetime
from pydantic import BaseModel, Field


# --- Document Schemas ---

class DocumentResponse(BaseModel):
    id: str
    filename: str
    original_filename: str
    document_type: str
    file_size: int
    status: str
    total_chunks: int
    total_pages: int | None
    entity_name: str | None
    reporting_period: str | None
    error_message: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class DocumentListResponse(BaseModel):
    documents: list[DocumentResponse]
    total: int


# --- Citation Schema ---

class Citation(BaseModel):
    """A citation pointing to a real source location in an uploaded document."""
    citation_id: str = Field(..., description="e.g. '[1]'")
    document_id: str = Field(..., description="UUID of the uploaded document")
    document_name: str = Field(..., description="Original filename")
    document_type: str = Field(..., description="pdf, xlsx, csv, etc.")
    page_number: int | None = Field(None, description="PDF page (1-indexed)")
    sheet_name: str | None = Field(None, description="Excel sheet name")
    row_range: str | None = Field(None, description="e.g. 'rows 15-22'")
    chunk_id: str = Field(..., description="Chunk ID in ChromaDB")
    passage_text: str = Field(..., description="The actual text passage")
    retrieval_score: float = Field(..., description="ChromaDB similarity score")


# --- Chat Schemas ---

class ChatRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=5000)
    conversation_id: str | None = None
    document_ids: list[str] | None = Field(None, description="Limit search to specific documents")


class ChatResponse(BaseModel):
    answer: str
    citations: list[Citation]
    conversation_id: str
    message_id: str
    agents_involved: list[str]
    workflow_summary: list[str] = Field(
        default_factory=list,
        description="User-facing reasoning summaries like 'Retrieved 5 relevant passages'"
    )


# --- Chunk Detail Schema ---

class ChunkDetail(BaseModel):
    chunk_id: str
    document_id: str
    document_name: str
    content: str
    page_number: int | None
    sheet_name: str | None
    row_range: str | None
    source_type: str | None
    chunk_index: int

    model_config = {"from_attributes": True}
