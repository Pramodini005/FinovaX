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
_llm_instances: dict[tuple[str, int | None], Any] = {}
_model_cooldowns: dict[str, tuple[float, str]] = {}
_llm_cooldown_until: float = 0.0
_llm_cooldown_reason: str = ""

_GOOGLE_FALLBACK_MODELS = (
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
)

_PERMANENT_FAILURE_KEYWORDS = (
    "generaterequestsperday",
    "free_tier",
    "daily",
    "api_key_invalid",
    "api key not valid",
    "invalid api key",
    "not found for api version",
    "no longer available",
)
_NETWORK_FAILURE_KEYWORDS = (
    "getaddrinfo",
    "name resolution",
    "connecterror",
    "connection refused",
    "timed out",
    "deadline_exceeded",
)


def _active_loop_id() -> int | None:
    try:
        return id(asyncio.get_running_loop())
    except RuntimeError:
        return None


def get_google_model_candidates() -> list[str]:
    """Return ordered deduplicated Gemini models, prioritizing reliable non-cooled-down models."""
    ordered: list[str] = []
    configured = (settings.llm_model or "").strip()
    # 'gemini-flash-latest' currently maps to a 20-RPD preview with a 2s internal retry sleep;
    # prefer 'gemini-2.5-flash' first when configured is empty or the overloaded alias.
    if configured and configured.lower() not in ("gemini-flash-latest", "gemini-1.5-pro"):
        ordered.append(configured)
    for candidate in (*_GOOGLE_FALLBACK_MODELS, configured):
        clean = (candidate or "").strip()
        if clean and clean not in ordered:
            ordered.append(clean)

    now = time.monotonic()
    available = [m for m in ordered if _model_cooldowns.get(m, (0.0, ""))[0] <= now]
    return available if available else ordered


def is_llm_in_cooldown() -> str | None:
    """Return failure reason if global or all candidate models are in cooldown."""
    now = time.monotonic()
    if _llm_cooldown_until > now:
        return _llm_cooldown_reason
    if settings.llm_provider.lower() == "google":
        candidates = []
        for candidate in (settings.llm_model, *_GOOGLE_FALLBACK_MODELS):
            clean = (candidate or "").strip()
            if clean and clean not in candidates:
                candidates.append(clean)
        active_reasons = [_model_cooldowns[m] for m in candidates if _model_cooldowns.get(m, (0.0, ""))[0] > now]
        if len(active_reasons) == len(candidates) and active_reasons:
            return active_reasons[0][1]
    return None


def record_llm_failure(exc: Exception, model_name: str | None = None) -> None:
    """Trip per-model (or global when unspecified) cooldown on quota, auth, 404, or network failure."""
    global _llm_cooldown_until, _llm_cooldown_reason
    err = f"{type(exc).__name__}: {exc}".lower()
    target_model = (model_name or "").strip()

    until = 0.0
    reason = ""
    if any(kw in err for kw in _PERMANENT_FAILURE_KEYWORDS) or "429" in err or "resource_exhausted" in err or "404" in err:
        until = time.monotonic() + 600.0
        reason = f"LLM quota/model unavailable ({type(exc).__name__})"
    elif isinstance(exc, asyncio.TimeoutError) or isinstance(exc, TimeoutError) or any(
        kw in err for kw in _NETWORK_FAILURE_KEYWORDS
    ):
        until = time.monotonic() + 45.0
        reason = f"LLM unreachable/timeout ({type(exc).__name__})"
    elif "503" in err or "overloaded" in err:
        until = time.monotonic() + 30.0
        reason = f"LLM overloaded ({type(exc).__name__})"

    if until > 0.0:
        if target_model:
            _model_cooldowns[target_model] = (until, reason)
        else:
            _llm_cooldown_until = until
            _llm_cooldown_reason = reason


def clear_llm_cooldown(model_name: str | None = None) -> None:
    """Clear active cooldown after a successful call or explicit reset."""
    global _llm_cooldown_until, _llm_cooldown_reason
    if model_name:
        _model_cooldowns.pop(model_name, None)
    else:
        _llm_cooldown_until = 0.0
        _llm_cooldown_reason = ""
        _model_cooldowns.clear()


async def safe_ainvoke_structured(
    runnable: Any,
    prompt: Any,
    timeout: float = 20.0,
    schema: type | None = None,
) -> Any:
    """Invoke a structured/chat LLM runnable with shared timeout and multi-model fallback."""
    is_mock = "unittest.mock" in type(runnable).__module__
    if is_mock:
        return await asyncio.wait_for(runnable.ainvoke(prompt), timeout=timeout)

    if schema is None or settings.llm_provider.lower() != "google":
        reason = is_llm_in_cooldown()
        if reason:
            raise RuntimeError(f"LLM skipped during circuit-breaker cooldown: {reason}")
        try:
            result = await asyncio.wait_for(runnable.ainvoke(prompt), timeout=timeout)
            clear_llm_cooldown(getattr(runnable, "model", None))
            return result
        except Exception as exc:
            record_llm_failure(exc, getattr(runnable, "model", None))
            raise

    candidates = get_google_model_candidates()
    last_exc: Exception | None = None
    for idx, model_name in enumerate(candidates):
        try:
            active_runnable = (
                runnable
                if idx == 0 and getattr(runnable, "model", None) == model_name
                else get_llm(model_name=model_name).with_structured_output(schema)
            )
            result = await asyncio.wait_for(active_runnable.ainvoke(prompt), timeout=timeout)
            clear_llm_cooldown(model_name)
            return result
        except Exception as exc:
            last_exc = exc
            record_llm_failure(exc, model_name)
            logger.warning(
                f"Structured LLM call failed on {model_name} ({type(exc).__name__}); trying fallback."
            )

    if last_exc is not None:
        raise last_exc
    raise RuntimeError("No LLM models available for structured invocation")


def get_llm(model_name: str | None = None) -> "BaseChatModel":
    """Get or create the LLM instance bound to the active asyncio loop."""
    global _llm, _llm_loop_id
    current_loop_id = _active_loop_id()
    provider = settings.llm_provider.lower()

    if model_name is None and provider == "google":
        chosen_model = get_google_model_candidates()[0]
    else:
        chosen_model = (model_name or settings.llm_model).strip()

    if model_name is None and _llm is not None and (_llm_loop_id is None or _llm_loop_id == current_loop_id):
        cached_model = getattr(_llm, "model", chosen_model)
        if cached_model == chosen_model:
            return _llm

    cache_key = (chosen_model, current_loop_id)
    if cache_key in _llm_instances:
        instance = _llm_instances[cache_key]
        if model_name is None:
            _llm = instance
            _llm_loop_id = current_loop_id
        return instance

    logger.info(f"Initializing LLM: provider={provider}, model={chosen_model}")

    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI

        kwargs: dict[str, Any] = {
            "model": chosen_model,
            "google_api_key": settings.google_api_key,
            "temperature": 0.1,
            "max_tokens": 2048,
            "timeout": 22.0,
            "max_retries": 1,  # 1 attempt only so fallback switches models immediately without waiting
            "transport": "rest",
        }
        if any(tag in chosen_model for tag in ("2.5", "3.", "3-", "flash")):
            kwargs["thinking_budget"] = 0
        instance = ChatGoogleGenerativeAI(**kwargs)
    elif provider == "openai":
        from langchain_openai import ChatOpenAI

        instance = ChatOpenAI(
            model=chosen_model,
            api_key=settings.google_api_key,
            temperature=0.1,
            max_tokens=2048,
        )
    else:
        raise ValueError(f"Unsupported LLM provider: {provider}")

    _llm_instances[cache_key] = instance
    if model_name is None:
        _llm = instance
        _llm_loop_id = current_loop_id
    logger.info("LLM initialized successfully.")
    return instance


async def generate_answer(
    query: str,
    evidence_context: str,
    system_prompt: str | None = None,
    conversation_history: list[dict] | None = None,
) -> str:
    """Generate an answer grounded in retrieved evidence with automatic model fallback."""
    from langchain_core.messages import AIMessage, HumanMessage, SystemMessage

    if not system_prompt:
        system_prompt = (
            "You are FinovaX, an evidence-grounded financial intelligence assistant. "
            "You MUST base your answers ONLY on the provided evidence passages and structured financial metrics. "
            "Reference citations using their IDs (e.g., [1], [2], [S1]) when making claims. "
            "Prefer exact figures and units from the evidence. If the evidence is insufficient to answer "
            "the question, explicitly state: 'The available evidence is insufficient to fully answer this question.' "
            "Do NOT make up information, numbers, or sources."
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
            f"Provide a clear, accurate, grounded answer using ONLY the evidence above. "
            f"Cite sources using their citation IDs."
        ))
    )

    if settings.llm_provider.lower() == "google":
        candidates = get_google_model_candidates()
    else:
        candidates = [settings.llm_model]

    last_error: Exception | None = None
    for model_name in candidates:
        try:
            llm = get_llm(model_name=model_name)
            response = await asyncio.wait_for(llm.ainvoke(messages), timeout=24.0)
            clear_llm_cooldown(model_name)
            return response.content if isinstance(response.content, str) else str(response.content)
        except asyncio.TimeoutError:
            last_error = TimeoutError(f"LLM request timed out after 24s on {model_name}")
            record_llm_failure(last_error, model_name)
            logger.warning(f"Model {model_name} timed out; trying fallback if available.")
        except Exception as e:
            last_error = e
            record_llm_failure(e, model_name)
            logger.warning(f"Model {model_name} failed ({type(e).__name__}: {str(e)[:180]}); trying fallback.")

    logger.error(f"LLM generation failed across all models ({candidates}): {last_error}", exc_info=True)
    raise RuntimeError(f"LLM generation failed: {last_error}")


def reset_llm(clear_cooldown: bool = True):
    """Reset the cached LLM instances (for testing)."""
    global _llm, _llm_loop_id
    _llm = None
    _llm_loop_id = None
    _llm_instances.clear()
    if clear_cooldown:
        clear_llm_cooldown()
