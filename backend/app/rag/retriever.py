"""RAG retrieval pipeline.

Query → embed → ChromaDB search → rank → build citations.
Every citation points to real uploaded documents with actual provenance.
"""

import logging
from dataclasses import dataclass, field

from app.core.config import settings
from app.rag.embeddings import generate_single_embedding
from app.rag.vector_store import query_chunks
from app.schemas.documents import Citation

logger = logging.getLogger(__name__)


@dataclass
class RetrievalResult:
    """Result of a RAG retrieval operation."""
    query: str
    citations: list[Citation]
    evidence_texts: list[str]
    total_results: int
    workflow_summary: str


def retrieve_evidence(
    query: str,
    owner_id: str,
    top_k: int | None = None,
    document_ids: list[str] | None = None,
) -> RetrievalResult:
    """Retrieve relevant evidence from ChromaDB for a query.

    Tenant isolation is enforced at the vector-store level: every query is
    filtered by ``owner_id`` so a user can never retrieve another tenant's
    document chunks — even when no explicit ``document_ids`` are provided.

    Args:
        query: The user's question or search query.
        owner_id: The authenticated user's ID (mandatory, used for tenant isolation).
        top_k: Number of results to return. Defaults to config.
        document_ids: Optional list of document IDs to further restrict search.
            Each ID is pre-validated by the caller to belong to ``owner_id``.

    Returns:
        RetrievalResult with citations pointing to real documents.
    """
    if not owner_id:
        raise ValueError("owner_id is required for tenant-isolated retrieval")

    top_k = top_k or settings.rag_top_k

    # 1. Generate query embedding
    logger.info(f"Generating embedding for query: {query[:100]}...")
    query_embedding = generate_single_embedding(query)

    # 2. Build metadata filter — always scope to the authenticated owner.
    #    If the caller also supplies specific document_ids (already validated
    #    to belong to owner_id), add a secondary document_id filter.
    if document_ids:
        if len(document_ids) == 1:
            where_filter: dict = {
                "$and": [
                    {"owner_id": owner_id},
                    {"document_id": document_ids[0]},
                ]
            }
        else:
            where_filter = {
                "$and": [
                    {"owner_id": owner_id},
                    {"document_id": {"$in": document_ids}},
                ]
            }
    else:
        # No document_id restriction — still scope to owner only.
        where_filter = {"owner_id": owner_id}

    # 3. Query ChromaDB
    logger.info(f"Querying ChromaDB for top-{top_k} results (owner={owner_id[:8]}...)")
    results = query_chunks(
        query_embedding=query_embedding,
        n_results=top_k,
        where=where_filter,
    )

    # 4. Build citations from real results
    citations = []
    evidence_texts = []

    if results and results.get("ids") and results["ids"][0]:
        ids = results["ids"][0]
        documents = results["documents"][0]
        metadatas = results["metadatas"][0]
        distances = results["distances"][0]

        for i, (chunk_id, doc_text, metadata, distance) in enumerate(
            zip(ids, documents, metadatas, distances)
        ):
            # ChromaDB cosine distance: 0 = identical, 2 = opposite
            # Convert to similarity: 1 - (distance / 2)
            similarity = 1.0 - (distance / 2.0)

            # Skip results below similarity threshold
            if similarity < settings.rag_similarity_threshold:
                continue

            citation = Citation(
                citation_id=f"[{i + 1}]",
                document_id=metadata.get("document_id", ""),
                document_name=metadata.get("document_name", ""),
                document_type=metadata.get("document_type", ""),
                page_number=metadata.get("page_number") if metadata.get("page_number", 0) > 0 else None,
                sheet_name=metadata.get("sheet_name"),
                row_range=metadata.get("row_range"),
                chunk_id=chunk_id,
                passage_text=doc_text,
                retrieval_score=round(similarity, 4),
            )
            citations.append(citation)
            evidence_texts.append(doc_text)

    total = len(citations)
    summary = f"Retrieved {total} relevant passage{'s' if total != 1 else ''}"
    if document_ids:
        summary += f" from {len(document_ids)} document{'s' if len(document_ids) != 1 else ''}"

    logger.info(summary)

    return RetrievalResult(
        query=query,
        citations=citations,
        evidence_texts=evidence_texts,
        total_results=total,
        workflow_summary=summary,
    )

def retrieve_relevant_chunks(
    query: str,
    owner_id: str,
    top_k: int | None = None,
    document_ids: list[str] | None = None,
) -> list[dict]:
    """Convenient wrapper returning only raw evidence chunks as dicts.

    Delegates to :func:`retrieve_evidence` and extracts the underlying ``Citation``
    objects into plain dictionaries suitable for downstream LangGraph nodes.

    Args:
        query: The user's question or search query.
        owner_id: The authenticated user's ID (mandatory, for tenant isolation).
        top_k: Number of results to return.
        document_ids: Optional list of document IDs to restrict search.
    """
    result = retrieve_evidence(query, owner_id=owner_id, top_k=top_k, document_ids=document_ids)
    chunks = []
    for citation in result.citations:
        # Pydantic v2 uses ``model_dump``; fallback to ``dict`` for older versions.
        if hasattr(citation, "model_dump"):
            chunks.append(citation.model_dump())
        else:
            chunks.append(citation.dict())
    return chunks


def format_evidence_for_llm(citations: list[Citation], max_chars: int = 8000) -> str:
    """Format retrieved evidence into a context string for the LLM.

    Each passage is labeled with its citation ID and source for attribution.

    Args:
        citations: List of Citation objects from retrieval.
        max_chars: Maximum total characters to include.

    Returns:
        Formatted evidence context string.
    """
    if not citations:
        return "No relevant evidence was found in the uploaded documents."

    parts = []
    total_chars = 0

    for citation in citations:
        source_parts = [citation.document_name]
        if citation.page_number:
            source_parts.append(f"Page {citation.page_number}")
        if citation.sheet_name:
            source_parts.append(f"Sheet: {citation.sheet_name}")
        if citation.row_range:
            source_parts.append(citation.row_range)

        source_label = " | ".join(source_parts)
        passage = f"{citation.citation_id} [Source: {source_label}]\n{citation.passage_text}"

        if total_chars + len(passage) > max_chars:
            break

        parts.append(passage)
        total_chars += len(passage)

    return "\n\n".join(parts)
