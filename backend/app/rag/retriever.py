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
    soft_candidates: list[tuple[float, str, str, dict]] = []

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
            soft_candidates.append((similarity, chunk_id, doc_text, metadata))

            if similarity < settings.rag_similarity_threshold:
                continue

            citation = Citation(
                citation_id=f"[{len(citations) + 1}]",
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

        # If threshold filtered everything out on a short/tabular query, keep top matches >= 0.12
        if not citations and soft_candidates:
            for similarity, chunk_id, doc_text, metadata in sorted(soft_candidates, key=lambda x: x[0], reverse=True):
                if similarity < 0.12:
                    continue
                citation = Citation(
                    citation_id=f"[{len(citations) + 1}]",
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
                if len(citations) >= min(5, top_k):
                    break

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

    return "\n\n---\n\n".join(parts)


_STOPWORDS = frozenset({
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "to", "of", "in",
    "on", "for", "with", "at", "by", "from", "and", "or", "what", "which", "who",
    "how", "much", "many", "tell", "me", "about", "summarize", "summary", "explain",
    "give", "show", "my", "our", "uploaded", "document", "documents", "file", "files",
    "financial", "report", "data", "this", "that", "it", "its", "they", "their",
})


async def retrieve_postgres_fallback(
    db,
    query: str,
    owner_id: str,
    document_ids: list[str] | None = None,
    existing_citations: list[Citation] | None = None,
    limit: int = 8,
) -> tuple[list[Citation], str]:
    """Recover tenant-scoped citations from PostgreSQL DocumentChunk + FinancialDataRecord.

    Guarantees accurate answers and real citations even after ephemeral ChromaDB resets
    on Render restarts, and enriches LLM context with exact extracted financial metrics.
    """
    import re
    from sqlalchemy import select
    from app.models.document import Document, DocumentChunk, DocumentStatus
    from app.models.financial_data import FinancialDataRecord

    base_cits = list(existing_citations or [])
    seen_chunk_ids = {c.chunk_id for c in base_cits}

    chunk_stmt = (
        select(DocumentChunk, Document)
        .join(Document, DocumentChunk.document_id == Document.id)
        .where(
            Document.owner_id == owner_id,
            Document.status == DocumentStatus.COMPLETED,
        )
    )
    if document_ids:
        chunk_stmt = chunk_stmt.where(Document.id.in_(document_ids))
    chunk_stmt = chunk_stmt.order_by(Document.created_at.desc(), DocumentChunk.chunk_index.asc()).limit(400)

    res = await db.execute(chunk_stmt)
    rows = res.all()

    raw_tokens = re.findall(r"[a-z0-9]+", (query or "").lower())
    keywords = [t for t in raw_tokens if len(t) >= 2 and t not in _STOPWORDS]

    scored: list[tuple[float, DocumentChunk, Document]] = []
    for chunk, doc in rows:
        cid = chunk.chromadb_id or chunk.id
        if cid in seen_chunk_ids:
            continue
        hay = (chunk.content or "").lower()
        doc_hay = f"{doc.original_filename} {doc.entity_name or ''} {doc.reporting_period or ''}".lower()
        score = 0.0
        for kw in keywords:
            if kw in hay:
                score += 2.0 + min(hay.count(kw), 3) * 0.4
            if kw in doc_hay:
                score += 1.2
        if chunk.chunk_index <= 2:
            score += 0.35
        if chunk.source_type == "table":
            score += 0.25
        scored.append((score, chunk, doc))

    scored.sort(key=lambda item: (item[0], -item[1].chunk_index), reverse=True)

    needed = max(0, limit - len(base_cits))
    merged = list(base_cits)
    for score, chunk, doc in scored[:needed]:
        cid = chunk.chromadb_id or chunk.id
        merged.append(
            Citation(
                citation_id=f"[{len(merged) + 1}]",
                document_id=doc.id,
                document_name=doc.original_filename,
                document_type=doc.document_type,
                page_number=chunk.page_number if chunk.page_number and chunk.page_number > 0 else None,
                sheet_name=chunk.sheet_name,
                row_range=chunk.row_range,
                chunk_id=cid,
                passage_text=chunk.content,
                retrieval_score=round(min(0.95, 0.35 + score * 0.08), 4),
            )
        )

    # Renumber citations cleanly [1]..[N]
    for idx, cit in enumerate(merged, start=1):
        cit.citation_id = f"[{idx}]"

    # Fetch structured FinancialDataRecord rows (strictly owner-scoped) for exact metrics
    fin_stmt = (
        select(FinancialDataRecord, Document)
        .join(Document, FinancialDataRecord.document_id == Document.id)
        .where(Document.owner_id == owner_id)
    )
    if document_ids:
        fin_stmt = fin_stmt.where(Document.id.in_(document_ids))
    fin_stmt = fin_stmt.order_by(FinancialDataRecord.period_label.desc(), FinancialDataRecord.field_name.asc()).limit(60)
    fin_res = await db.execute(fin_stmt)
    fin_rows = fin_res.all()

    metrics_block = ""
    if fin_rows:
        lines = []
        for rec, doc in fin_rows:
            loc = doc.original_filename
            if rec.source_sheet:
                loc += f" | Sheet: {rec.source_sheet}"
            elif rec.source_page:
                loc += f" | Page {rec.source_page}"
            lines.append(
                f"- {rec.entity_name} ({rec.period_label}) | {rec.field_name}: "
                f"{rec.value:,.2f} {rec.unit} [Source: {loc}]"
            )
        metrics_block = "[S1] [Structured Extracted Financial Metrics]\n" + "\n".join(lines)

    return merged, metrics_block
