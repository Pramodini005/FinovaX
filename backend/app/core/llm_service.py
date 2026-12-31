"""LLM service abstraction.

Wraps LangChain's ChatModel interface. Default: Google Gemini.
Can be swapped via LLM_PROVIDER env var.
"""

import asyncio
import logging
import time
from typing import TYPE_CHECKING, Any

from app.core.config import settings

if TYPE_CHECKING:
    from langchain_core.language_models.chat_models import BaseChatModel

logger = logging.getLogger(__name__)

_llm: Any = None
_llm_loop_id: int | None = None
_llm_cooldown_until: float = 0.0
_llm_cooldown_reason: str = ""

_PERMANENT_FAILURE_KEYWORDS = (
    "generaterequestsperday",
    "free_tier",
    "daily",
    "api_key_invalid",
    "api key not valid",
    "invalid api key",
)
_NETWORK_FAILURE_KEYWORDS = (
    "getaddrinfo",
    "name resolution",
    "connecterror",
    "connection refused",
    "timed out",
    "deadline_exceeded",
)


def is_llm_in_cooldown() -> str | None:
    """Return failure reason if LLM circuit breaker cooldown is active, else None."""
    if _llm_cooldown_until > time.monotonic():
        return _llm_cooldown_reason
    return None


def record_llm_failure(exc: Exception) -> None:
    """Trip short circuit-breaker cooldown on quota, auth, or network failure."""
    global _llm_cooldown_until, _llm_cooldown_reason
    err = f"{type(exc).__name__}: {exc}".lower()
    if any(kw in err for kw in _PERMANENT_FAILURE_KEYWORDS):
        _llm_cooldown_until = time.monotonic() + 300.0
        _llm_cooldown_reason = f"LLM quota/credential error ({type(exc).__name__})"
    elif isinstance(exc, asyncio.TimeoutError) or isinstance(exc, TimeoutError) or any(
        kw in err for kw in _NETWORK_FAILURE_KEYWORDS
    ):
        _llm_cooldown_until = time.monotonic() + 60.0
        _llm_cooldown_reason = f"LLM unreachable/timeout ({type(exc).__name__})"


def clear_llm_cooldown() -> None:
    """Clear active cooldown after a successful call or explicit reset."""
    global _llm_cooldown_until, _llm_cooldown_reason
    _llm_cooldown_until = 0.0
    _llm_cooldown_reason = ""


async def safe_ainvoke_structured(runnable: Any, prompt: Any, timeout: float = 15.0) -> Any:
    """Invoke a structured/chat LLM runnable with shared timeout and fast-fail cooldown."""
    is_mock = "unittest.mock" in type(runnable).__module__
    if not is_mock:
        reason = is_llm_in_cooldown()
        if reason:
            raise RuntimeError(f"LLM skipped during circuit-breaker cooldown: {reason}")
    try:
        result = await asyncio.wait_for(runnable.ainvoke(prompt), timeout=timeout)
        if not is_mock:
            clear_llm_cooldown()
        return result
    except Exception as exc:
        if not is_mock:
            record_llm_failure(exc)
        raise


def get_llm() -> "BaseChatModel":
    """Get or create the LLM instance bound to the active asyncio loop."""
    global _llm, _llm_loop_id
    try:
        current_loop_id = id(asyncio.get_running_loop())
    except RuntimeError:
        current_loop_id = None

    if _llm is not None and (_llm_loop_id is None or _llm_loop_id == current_loop_id):
        return _llm
    if _llm is not None and _llm_loop_id != current_loop_id:
        _llm = None

    provider = settings.llm_provider.lower()
    logger.info(f"Initializing LLM: provider={provider}, model={settings.llm_model}")

    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI
        _llm = ChatGoogleGenerativeAI(
            model=settings.llm_model,
            google_api_key=settings.google_api_key,
            temperature=0.1,
            max_output_tokens=4096,
            timeout=20,
            max_retries=0,
            transport="rest",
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

    _llm_loop_id = current_loop_id
    logger.info("LLM initialized successfully.")
    return _llm


async def generate_answer(
    query: str,
    evidence_context: str,
    system_prompt: str | None = None,
    conversation_history: list[dict] | None = None,
) -> str:
    """Generate an answer grounded in retrieved evidence.

    The LLM is instructed to base its response ONLY on the provided evidence
    and to clearly indicate when evidence is insufficient.

    Retries up to 3 times with exponential back-off on overload / 503 errors.

    Args:
        query: The user's question.
        evidence_context: Formatted evidence passages with citations.
        system_prompt: Optional custom system prompt.
        conversation_history: Optional prior turns [{role, content}, ...] for follow-up context.

    Returns:
        The LLM's response text.

    Raises:
        RuntimeError: If the LLM call fails after all retries.
    """
    import asyncio
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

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

    messages = [SystemMessage(content=system_prompt)]

    if conversation_history:
        for turn in conversation_history[-6:]:
            role = (turn.get("role") or "").lower()
            content = (turn.get("content") or "").strip()
            if not content:
                continue
            if role == "assistant":
                messages.append(AIMessage(content=content[:1500]))
            elif role == "user":
                messages.append(HumanMessage(content=content[:1000]))

    messages.append(
        HumanMessage(content=(
            f"Evidence from uploaded documents:\n\n{evidence_context}\n\n"
            f"---\n\nUser question: {query}\n\n"
            f"Provide a grounded answer using ONLY the evidence above. "
            f"Cite sources using their citation IDs."
        ))
    )

    # Retry-able error keywords that indicate transient overload (exclude daily/free-tier quota exhaustion & local timeouts/DNS failures)
    HARD_QUOTA_KEYWORDS = (
        "generaterequestsperday", "free_tier", "daily", "api_key_invalid", "invalid api key",
        "getaddrinfo", "name resolution", "connecterror", "connection refused",
    )
    RETRY_KEYWORDS = ("overloaded", "503", "resource_exhausted", "rate limit", "504")
    MAX_RETRIES = 2
    BACKOFF_SECONDS = [2]  # fast retry once before returning graceful evidence fallback

    cooldown_reason = is_llm_in_cooldown()
    if cooldown_reason:
        raise RuntimeError(f"LLM generation skipped during cooldown: {cooldown_reason}")

    last_error: Exception | None = None
    for attempt in range(MAX_RETRIES):
        try:
            llm = get_llm()
            response = await asyncio.wait_for(llm.ainvoke(messages), timeout=15.0)
            clear_llm_cooldown()
            return response.content
        except asyncio.TimeoutError as e:
            last_error = TimeoutError("LLM request timed out after 15s")
            record_llm_failure(last_error)
            break
        except Exception as e:
            last_error = e
            record_llm_failure(e)
            err_str = str(e).lower()
            is_hard_quota = any(kw in err_str for kw in HARD_QUOTA_KEYWORDS)
            is_transient = (not is_hard_quota) and any(kw in err_str for kw in RETRY_KEYWORDS)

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
    reset_llm(clear_cooldown=False)  # Clear stale client without erasing cooldown state
    raise RuntimeError(f"LLM generation failed: {last_error}")


def reset_llm(clear_cooldown: bool = True):
    """Reset the cached LLM instance (for testing)."""
    global _llm, _llm_loop_id
    _llm = None
    _llm_loop_id = None
    if clear_cooldown:
        clear_llm_cooldown()
    _llm = None
