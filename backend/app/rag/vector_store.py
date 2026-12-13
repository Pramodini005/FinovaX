"""ChromaDB vector store client.

Manages the ChromaDB collection for document chunks — upsert, query, delete.
"""

import logging
from typing import TYPE_CHECKING, Any

from app.core.config import settings

if TYPE_CHECKING:
    import chromadb

logger = logging.getLogger(__name__)

_client: Any = None
_collection: Any = None


def get_chromadb_client():
    """Get or create the ChromaDB client.

    Uses local persistent client with anonymized telemetry disabled to avoid
    spawning background telemetry threads/queues in low-memory environments.
    """
    global _client
    if _client is None:
        import chromadb
        from chromadb.config import Settings as ChromaSettings

        logger.info("Initializing embedded Persistent ChromaDB client at ./chroma_data")
        _client = chromadb.PersistentClient(
            path="./chroma_data",
            settings=ChromaSettings(anonymized_telemetry=False),
        )
    return _client


def get_collection() -> "chromadb.Collection":
    """Get or create the document chunks collection.

    Attempts to use the configured client (HTTP or local persistent). If the HTTP server is unavailable or raises an error during collection creation, falls back to a persistent client and retries.
    """
    global _collection
    if _collection is None:
        import chromadb
        from chromadb.config import Settings as ChromaSettings

        client = get_chromadb_client()
        try:
            _collection = client.get_or_create_collection(
                name=settings.chromadb_collection,
                metadata={"hnsw:space": "cosine"},  # cosine similarity
                embedding_function=None,
            )
        except Exception as exc:
            logger.warning(f"Failed to get/create collection via current client: {exc}. Falling back to local persistent client.")
            # Reset client to local persistent client
            _client = chromadb.PersistentClient(
                path="./chroma_data",
                settings=ChromaSettings(anonymized_telemetry=False),
            )
            _collection = _client.get_or_create_collection(
                name=settings.chromadb_collection,
                metadata={"hnsw:space": "cosine"},
                embedding_function=None,
            )
        logger.info(f"ChromaDB collection '{settings.chromadb_collection}' ready. "
                    f"Current count: {_collection.count()}")
    return _collection


def upsert_chunks(
    ids: list[str],
    embeddings: list[list[float]],
    documents: list[str],
    metadatas: list[dict],
) -> None:
    """Upsert document chunks into ChromaDB.

    Args:
        ids: Unique IDs for each chunk (matches chromadb_id in PostgreSQL).
        embeddings: Embedding vectors for each chunk.
        documents: Text content of each chunk.
        metadatas: Metadata dicts for each chunk (document_id, page, etc.).
    """
    collection = get_collection()

    # ChromaDB has a batch limit; upsert in batches of 100
    batch_size = 100
    for i in range(0, len(ids), batch_size):
        batch_end = min(i + batch_size, len(ids))
        collection.upsert(
            ids=ids[i:batch_end],
            embeddings=embeddings[i:batch_end],
            documents=documents[i:batch_end],
            metadatas=metadatas[i:batch_end],
        )

    logger.info(f"Upserted {len(ids)} chunks to ChromaDB.")


def query_chunks(
    query_embedding: list[float],
    n_results: int | None = None,
    where: dict | None = None,
    where_document: dict | None = None,
) -> dict:
    """Query ChromaDB for similar chunks.

    Args:
        query_embedding: The query vector.
        n_results: Number of results to return. Defaults to config.
        where: Metadata filter conditions.
        where_document: Document content filter conditions.

    Returns:
        ChromaDB query result dict with ids, documents, metadatas, distances.
    """
    collection = get_collection()
    n_results = n_results or settings.rag_top_k

    kwargs = {
        "query_embeddings": [query_embedding],
        "n_results": n_results,
        "include": ["documents", "metadatas", "distances"],
    }

    if where:
        kwargs["where"] = where
    if where_document:
        kwargs["where_document"] = where_document

    results = collection.query(**kwargs)
    return results


def delete_document_chunks(document_id: str) -> None:
    """Delete all chunks belonging to a document from ChromaDB."""
    collection = get_collection()
    collection.delete(where={"document_id": document_id})
    logger.info(f"Deleted chunks for document {document_id} from ChromaDB.")


def get_collection_count() -> int:
    """Return the total number of chunks in the collection."""
    collection = get_collection()
    return collection.count()


def reset_client():
    """Reset the cached client and collection (for testing)."""
    global _client, _collection
    _client = None
    _collection = None
