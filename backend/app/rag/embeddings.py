"""Embedding service supporting SentenceTransformers and low-memory Gemini API embeddings.

Uses local SentenceTransformer models by default, and automatically switches to
lightweight Google Gemini 384-d embeddings when running on memory-constrained
Render instances (RENDER=true) or when EMBEDDING_PROVIDER=google is set.
"""

import logging
import math
import os
from typing import TYPE_CHECKING, Any

from app.core.config import settings

if TYPE_CHECKING:
    from sentence_transformers import SentenceTransformer

logger = logging.getLogger(__name__)

# Module-level singleton — loaded once, reused
_model: Any = None


def _should_use_gemini_embeddings() -> bool:
    """Use Gemini HTTP embeddings on Render (512 MB RAM) or when explicitly configured."""
    provider = os.getenv("EMBEDDING_PROVIDER", "").strip().lower()
    if provider == "google":
        return True
    if provider == "local":
        return False
    return (
        os.getenv("RENDER", "").strip().lower() == "true"
        and bool(settings.google_api_key)
        and settings.google_api_key != "test_key"
    )


def _l2_normalize(vec: list[float]) -> list[float]:
    """Normalize embedding vector to unit L2 norm for cosine similarity."""
    norm = math.sqrt(sum(x * x for x in vec))
    if norm <= 0.0:
        return vec
    return [x / norm for x in vec]


def _generate_gemini_embeddings(texts: list[str], dimensions: int = 384) -> list[list[float]]:
    """Generate unit-normalized embeddings via Gemini batchEmbedContents with retries."""
    import time
    import httpx

    url = (
        "https://generativelanguage.googleapis.com/v1beta/"
        "models/gemini-embedding-001:batchEmbedContents"
    )
    headers = {"x-goog-api-key": settings.google_api_key}
    all_vectors: list[list[float]] = []
    batch_size = 35
    backoffs = (1.0, 2.0, 4.0)

    with httpx.Client(timeout=35.0) as client:
        for start in range(0, len(texts), batch_size):
            batch = texts[start : start + batch_size]
            payload = {
                "requests": [
                    {
                        "model": "models/gemini-embedding-001",
                        "content": {"parts": [{"text": text[:6000]}]},
                        "outputDimensionality": dimensions,
                    }
                    for text in batch
                ]
            }
            resp = None
            last_exc: Exception | None = None
            for attempt in range(len(backoffs) + 1):
                try:
                    resp = client.post(url, json=payload, headers=headers)
                    if resp.status_code == 200:
                        break
                    if resp.status_code in (429, 500, 502, 503, 504) and attempt < len(backoffs):
                        time.sleep(backoffs[attempt])
                        continue
                    raise RuntimeError(f"Gemini embedding API error {resp.status_code}: {resp.text[:300]}")
                except httpx.HTTPError as exc:
                    last_exc = exc
                    if attempt < len(backoffs):
                        time.sleep(backoffs[attempt])
                        continue
                    raise RuntimeError(f"Gemini embedding network error: {exc}") from exc

            if resp is None or resp.status_code != 200:
                raise RuntimeError(f"Gemini embedding failed: {last_exc or 'unknown error'}")

            data = resp.json()
            for emb in data.get("embeddings", []):
                all_vectors.append(_l2_normalize(emb["values"]))

    return all_vectors


def get_embedding_model() -> "SentenceTransformer":
    """Get or lazily load the sentence-transformer embedding model.

    Tries loading strictly from local HuggingFace cache first to prevent slow
    network retry stalls in offline or restricted environments, then falls back
    to standard download if not cached.
    """
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer

        logger.info(f"Loading embedding model: {settings.embedding_model}")
        try:
            _model = SentenceTransformer(settings.embedding_model, local_files_only=True)
        except Exception:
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
        if _should_use_gemini_embeddings():
            return _generate_gemini_embeddings(texts, dimensions=384)
        model = get_embedding_model()
        embeddings = model.encode(texts, batch_size=32, show_progress_bar=False, convert_to_numpy=True)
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
