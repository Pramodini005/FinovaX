"""Embedding service using SentenceTransformers.

Wraps the embedding model behind an interface that can be swapped
to API-based embeddings later.
"""

import logging
from typing import TYPE_CHECKING, Any

from app.core.config import settings

if TYPE_CHECKING:
    from sentence_transformers import SentenceTransformer

logger = logging.getLogger(__name__)

# Module-level singleton — loaded once, reused
_model: Any = None


def get_embedding_model() -> "SentenceTransformer":
    """Get or lazily load the sentence-transformer embedding model."""
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer

        logger.info(f"Loading embedding model: {settings.embedding_model}")
        _model = SentenceTransformer(settings.embedding_model)
        logger.info("Embedding model loaded successfully.")
    return _model


def generate_embeddings(texts: list[str]) -> list[list[float]]:
    """Generate embeddings for a list of texts.

    Args:
        texts: List of text strings to embed.

    Returns:
        List of embedding vectors (each a list of floats).

    Raises:
        RuntimeError: If embedding generation fails.
    """
    if not texts:
        return []

    try:
        model = get_embedding_model()
        embeddings = model.encode(texts, show_progress_bar=False, convert_to_numpy=True)
        return embeddings.tolist()
    except Exception as e:
        logger.error(f"Embedding generation failed: {e}")
        raise RuntimeError(f"Failed to generate embeddings: {e}")


def generate_single_embedding(text: str) -> list[float]:
    """Generate embedding for a single text string."""
    results = generate_embeddings([text])
    if not results:
        raise RuntimeError("Failed to generate embedding for text")
    return results[0]
