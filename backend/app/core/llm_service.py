"""LLM service abstraction.

Wraps LangChain's ChatModel interface. Default: Google Gemini.
Can be swapped via LLM_PROVIDER env var.
"""

import logging
from typing import TYPE_CHECKING, Any

from app.core.config import settings

if TYPE_CHECKING:
    from langchain_core.language_models.chat_models import BaseChatModel

logger = logging.getLogger(__name__)

_llm: Any = None


def get_llm() -> "BaseChatModel":
    """Get or create the LLM instance based on configuration."""
    global _llm
    if _llm is not None:
        return _llm

    provider = settings.llm_provider.lower()
    logger.info(f"Initializing LLM: provider={provider}, model={settings.llm_model}")

    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI
        _llm = ChatGoogleGenerativeAI(
            model=settings.llm_model,
            google_api_key=settings.google_api_key,
            temperature=0.1,
            max_output_tokens=4096,
            request_timeout=180,  # 3-minute timeout per LLM call
        )
    elif provider == "openai":
        from langchain_openai import ChatOpenAI
        _llm = ChatOpenAI(
            model=settings.llm_model,
            api_key=settings.google_api_key,  # reuse the key field
            temperature=0.1,
            max_tokens=4096,
        )
    else:
        raise ValueError(f"Unsupported LLM provider: {provider}")

    logger.info("LLM initialized successfully.")
    return _llm


async def generate_answer(
    query: str,
    evidence_context: str,
    system_prompt: str | None = None,
) -> str:
    """Generate an answer grounded in retrieved evidence.

    The LLM is instructed to base its response ONLY on the provided evidence
    and to clearly indicate when evidence is insufficient.

    Retries up to 3 times with exponential back-off on overload / 503 errors.

    Args:
        query: The user's question.
        evidence_context: Formatted evidence passages with citations.
        system_prompt: Optional custom system prompt.

    Returns:
        The LLM's response text.

    Raises:
        RuntimeError: If the LLM call fails after all retries.
    """
    import asyncio
    from langchain_core.messages import HumanMessage, SystemMessage

    if not system_prompt:
        system_prompt = (
            "You are FinovaX, an evidence-grounded financial intelligence assistant. "
            "You MUST base your answers ONLY on the provided evidence passages. "
            "Reference citations using their IDs (e.g., [1], [2]) when making claims. "
            "If the evidence is insufficient to answer the question, explicitly state: "
            "'The available evidence is insufficient to fully answer this question.' "
            "Do NOT make up information, numbers, or sources. "
            "Do NOT use knowledge outside the provided evidence."
        )

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=(
            f"Evidence from uploaded documents:\n\n{evidence_context}\n\n"
            f"---\n\nUser question: {query}\n\n"
            f"Provide a grounded answer using ONLY the evidence above. "
            f"Cite sources using their citation IDs."
        )),
    ]

    # Retry-able error keywords that indicate transient overload
    RETRY_KEYWORDS = ("overloaded", "503", "resource_exhausted", "rate limit", "quota", "deadline_exceeded", "504")
    MAX_RETRIES = 4
    BACKOFF_SECONDS = [3, 10, 30, 60]  # wait before each retry attempt

    last_error: Exception | None = None
    for attempt in range(MAX_RETRIES):
        try:
            llm = get_llm()
            response = await llm.ainvoke(messages)
            return response.content
        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            is_transient = any(kw in err_str for kw in RETRY_KEYWORDS)

            if is_transient and attempt < MAX_RETRIES - 1:
                wait = BACKOFF_SECONDS[attempt]
                logger.warning(
                    f"LLM overloaded (attempt {attempt + 1}/{MAX_RETRIES}). "
                    f"Retrying in {wait}s... Error: {e}"
                )
                await asyncio.sleep(wait)
                # Reset cached instance so next attempt gets a fresh client
                reset_llm()
            else:
                # Non-transient error or last retry — bail out
                break

    logger.error(f"LLM generation failed after {MAX_RETRIES} attempts: {last_error}", exc_info=True)
    reset_llm()  # Ensure stale client is cleared for future requests
    raise RuntimeError(f"LLM generation failed: {last_error}")


def reset_llm():
    """Reset the cached LLM instance (for testing)."""
    global _llm
    _llm = None
