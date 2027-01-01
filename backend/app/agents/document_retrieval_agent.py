"""Document Retrieval Agent.

Wraps the RAG retriever to perform intelligent evidence gathering.
"""

import asyncio
import logging
from typing import List, Dict, Any

from app.rag.retriever import retrieve_evidence, retrieve_postgres_fallback

logger = logging.getLogger(__name__)


class DocumentRetrievalAgent:
    """Agent responsible for retrieving evidence from the vector store."""

    def __init__(self):
        pass

    async def retrieve(self, queries: List[str], owner_id: str, document_ids: List[str] = None) -> List[dict]:
        """Execute multiple search queries and combine the evidence.

        Args:
            queries: List of search queries to run.
            owner_id: Authenticated user ID — enforces tenant isolation in ChromaDB.
            document_ids: Optional list of document IDs to restrict search to.
        """
        logger.info(f"Document Retrieval Agent running {len(queries)} queries (owner={owner_id[:8]}...)")
        
        all_evidence = []
        seen_chunk_ids = set()
        
        for q in queries:
            try:
                # retrieve_evidence enforces owner-scoped ChromaDB filtering.
                result = await asyncio.to_thread(
                    retrieve_evidence,
                    q,
                    owner_id=owner_id,
                    top_k=5,
                    document_ids=document_ids,
                )
                citations = result.citations

                for c in citations:
                    if c.chunk_id not in seen_chunk_ids:
                        seen_chunk_ids.add(c.chunk_id)
                        all_evidence.append({
                            "chunk_id": c.chunk_id,
                            "document_id": c.document_id,
                            "document_name": c.document_name,
                            "document_type": c.document_type,
                            "page_number": c.page_number,
                            "sheet_name": c.sheet_name,
                            "passage_text": c.passage_text,
                            "retrieval_score": c.retrieval_score,
                        })
            except Exception as e:
                logger.error(f"Error retrieving evidence for query '{q}': {e}")

        # If ChromaDB was empty (e.g. Render ephemeral restart), recover tenant-scoped chunks from PostgreSQL
        if not all_evidence and owner_id:
            try:
                from app.database.connection import async_session_factory

                combined_q = " ".join(q for q in queries if q)
                async with async_session_factory() as db:
                    pg_cits, _ = await retrieve_postgres_fallback(
                        db=db,
                        query=combined_q,
                        owner_id=owner_id,
                        document_ids=document_ids,
                        existing_citations=None,
                        limit=6,
                    )
                    for c in pg_cits:
                        if c.chunk_id not in seen_chunk_ids:
                            seen_chunk_ids.add(c.chunk_id)
                            all_evidence.append({
                                "chunk_id": c.chunk_id,
                                "document_id": c.document_id,
                                "document_name": c.document_name,
                                "document_type": c.document_type,
                                "page_number": c.page_number,
                                "sheet_name": c.sheet_name,
                                "passage_text": c.passage_text,
                                "retrieval_score": c.retrieval_score,
                            })
            except Exception as e:
                logger.warning(f"PostgreSQL fallback retrieval in DocumentRetrievalAgent failed: {e}")

        # Sort by best retrieval score across all queries
        all_evidence.sort(key=lambda x: x["retrieval_score"], reverse=True)
        
        return all_evidence
