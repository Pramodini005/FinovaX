"""Chat API — conversational query with RAG retrieval and citations."""

import asyncio
import uuid
import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.config import settings
from app.database.connection import get_db
from app.core.security import get_current_user
from app.core.llm_service import generate_answer
from app.models.conversation import Conversation, Message
from app.models.document import Document
from app.schemas.documents import ChatRequest, ChatResponse, Citation
from app.rag.retriever import (
    retrieve_evidence,
    format_evidence_for_llm,
    retrieve_postgres_fallback,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/chat", tags=["Chat"])


@router.post("/query", response_model=ChatResponse)
async def chat_query(
    request: ChatRequest,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Process a conversational query with RAG retrieval.

    1. Retrieve relevant evidence from ChromaDB (with follow-up context if applicable)
    2. Generate a grounded answer using the LLM with conversation history
    3. Return answer with real citations
    """
    # Get or create conversation
    conversation_id = request.conversation_id
    prior_history: list[dict] = []
    if conversation_id:
        result = await db.execute(
            select(Conversation).where(
                Conversation.id == conversation_id,
                Conversation.user_id == user_id,
            )
        )
        conversation = result.scalar_one_or_none()
        if not conversation:
            raise HTTPException(status_code=404, detail="Conversation not found")
        prior_res = await db.execute(
            select(Message)
            .where(Message.conversation_id == conversation.id)
            .order_by(Message.created_at.asc())
        )
        prior_messages = prior_res.scalars().all()
        prior_history = [
            {"role": m.role, "content": m.content}
            for m in prior_messages[-6:]
        ]
    else:
        conversation = Conversation(
            id=str(uuid.uuid4()),
            user_id=user_id,
            title=request.query[:100],
        )
        db.add(conversation)
        await db.flush()

    # Validate document_ids belong to user if specified
    document_ids = request.document_ids
    if document_ids:
        result = await db.execute(
            select(Document.id).where(
                Document.id.in_(document_ids),
                Document.owner_id == user_id,
            )
        )
        valid_ids = [row[0] for row in result.all()]
        if len(valid_ids) != len(document_ids):
            raise HTTPException(status_code=400, detail="Some document IDs are invalid or not owned by you")
        document_ids = valid_ids

    # Save user message
    user_message = Message(
        id=str(uuid.uuid4()),
        conversation_id=conversation.id,
        role="user",
        content=request.query,
    )
    db.add(user_message)

    # 1. Retrieve evidence — pass owner_id so ChromaDB is always filtered by tenant.
    #    For short or pronoun-referential follow-up turns, enrich retrieval query with
    #    the previous user question so entity/topic context isn't lost in vector search.
    retrieval_query = request.query
    if prior_history:
        prior_user_msgs = [h["content"] for h in prior_history if h.get("role") == "user"]
        q_lower = f" {request.query.lower()} "
        needs_context = len(request.query.split()) <= 10 or any(
            pron in q_lower
            for pron in (" it ", " its ", " they ", " their ", " that ", " this ", " them ", " same ", " compare ")
        )
        if prior_user_msgs and needs_context:
            retrieval_query = f"{prior_user_msgs[-1]} {request.query}"

    workflow_summary = []
    citations = []
    try:
        retrieval_result = await asyncio.to_thread(
            retrieve_evidence,
            query=retrieval_query,
            owner_id=user_id,
            document_ids=document_ids,
        )
        citations = retrieval_result.citations
        if retrieval_result.workflow_summary:
            workflow_summary.append(retrieval_result.workflow_summary)
    except Exception as e:
        logger.warning(f"ChromaDB retrieval failed (falling back to PostgreSQL): {e}")

    # Recover tenant-scoped chunks from PostgreSQL if ChromaDB was empty/reset on Render
    # and always include verified structured FinancialDataRecord values when available.
    metrics_context = ""
    try:
        citations, metrics_context = await retrieve_postgres_fallback(
            db=db,
            query=retrieval_query,
            owner_id=user_id,
            document_ids=document_ids,
            existing_citations=citations,
            limit=settings.rag_top_k,
        )
        if not workflow_summary and citations:
            workflow_summary.append(
                f"Retrieved {len(citations)} verified passage{'s' if len(citations) != 1 else ''} from database"
            )
    except Exception as e:
        logger.warning(f"PostgreSQL fallback retrieval failed: {e}", exc_info=True)
        if not citations and not workflow_summary:
            raise HTTPException(status_code=500, detail=f"Evidence retrieval failed: {e}")

    # 2. Generate answer
    evidence_context = format_evidence_for_llm(citations)
    if metrics_context:
        evidence_context = (
            f"{metrics_context}\n\n---\n\n{evidence_context}"
            if citations
            else metrics_context
        )

    if not citations and not metrics_context:
        answer = (
            "I could not find any completed uploaded documents or extracted financial data in your workspace. "
            "Please upload a financial document (PDF, DOCX, XLSX, CSV, or TXT) in the Document Vault and ask again."
        )
        workflow_summary.append("No completed documents found for workspace")
    else:
        try:
            answer = await generate_answer(
                query=request.query,
                evidence_context=evidence_context,
                conversation_history=prior_history if prior_history else None,
            )
            workflow_summary.append("LLM generated grounded response")
        except Exception as e:
            logger.error(f"LLM generation failed: {e}", exc_info=True)
            if citations:
                evidence_lines = "\n\n".join(
                    f"**{c.citation_id}** *{c.document_name}*:\n> {c.passage_text[:300]}..."
                    for c in citations
                )
                answer = (
                    "⚠️ **The AI model is temporarily overloaded.** "
                    "The relevant evidence was successfully retrieved from your documents. "
                    "Please try your question again in a few seconds.\n\n"
                    "---\n\n"
                    "**Retrieved Evidence (uninterpreted):**\n\n"
                    + evidence_lines
                )
                workflow_summary.append("LLM temporarily unavailable — raw evidence returned")
            else:
                answer = (
                    "⚠️ **The AI model is temporarily overloaded and no relevant evidence was found.** "
                    "Please try your question again in a few seconds."
                )
                workflow_summary.append("No evidence found and LLM unavailable")

    # Save assistant message
    assistant_message = Message(
        id=str(uuid.uuid4()),
        conversation_id=conversation.id,
        role="assistant",
        content=answer,
        citations=[c.model_dump() for c in citations] if citations else None,
        agents_involved=["Document Retrieval Agent"],
        confidence=None,  # Will be added in M3 with groundedness
    )
    db.add(assistant_message)
    await db.commit()

    return ChatResponse(
        answer=answer,
        citations=citations,
        conversation_id=conversation.id,
        message_id=assistant_message.id,
        agents_involved=["Document Retrieval Agent"],
        workflow_summary=workflow_summary,
    )


@router.get("/conversations")
async def list_conversations(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all conversations for the current user."""
    result = await db.execute(
        select(Conversation)
        .where(Conversation.user_id == user_id)
        .order_by(Conversation.updated_at.desc())
    )
    conversations = result.scalars().all()

    return {
        "conversations": [
            {
                "id": c.id,
                "title": c.title,
                "created_at": c.created_at.isoformat() if c.created_at else None,
                "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            }
            for c in conversations
        ]
    }


@router.get("/conversations/{conversation_id}/messages")
async def get_conversation_messages(
    conversation_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all messages in a conversation."""
    result = await db.execute(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == user_id,
        )
    )
    conversation = result.scalar_one_or_none()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    return {
        "conversation_id": conversation.id,
        "title": conversation.title,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations": m.citations,
                "agents_involved": m.agents_involved,
                "confidence": m.confidence,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in conversation.messages
        ],
    }
