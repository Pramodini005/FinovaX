"""Tenant Isolation Regression Tests for FINOVAX ChromaDB RAG.

Comprehensive test suite verifying that document ingestion, metadata storage,
vector-store retrieval, agent retrieval, chat evidence formatting, and workflow
execution strictly enforce tenant isolation across multi-tenant workloads.

Covers the 10 required regression test scenarios:
1. Two isolated test users (User A and User B) with unique indexed documents.
2. User A retrieves own document.
3. User B retrieves own document.
4. Open-ended semantic search without document IDs remains owner-scoped.
5. Attempting retrieval using another user's document ID is blocked.
6. Chat citations cannot expose another user's document.
7. Missing or empty user identity causes safe failure (ValueError / RuntimeError).
8. Legacy chunks without owner_id cannot be retrieved by ordinary user queries.
9. Workflow retrieval node enforces tenant isolation via user_id in state.
10. Authorized retrieval and workflow execution continue to pass.
"""

import uuid
import pytest
import chromadb
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException

from app.core.config import settings
from app.rag import vector_store
from app.rag.embeddings import generate_embeddings
from app.rag.retriever import (
    retrieve_evidence,
    retrieve_relevant_chunks,
    format_evidence_for_llm,
)
from app.agents.document_retrieval_agent import DocumentRetrievalAgent
from app.workflows.financial_workflow import retrieval_node, start_workflow
from app.workflows.state import WorkflowState


# ==============================================================================
# Test Constants & Fixtures
# ==============================================================================

USER_A_ID = "usr_tenant_alpha_111"
USER_B_ID = "usr_tenant_beta_222"

DOC_A_ID = "doc_alpha_report_2024"
DOC_B_ID = "doc_beta_acquisition_2024"
DOC_LEGACY_ID = "doc_legacy_pre_upgrade_999"

DOC_A_TEXTS = [
    "Alpha Corp confidential financial statement: Q4 revenue reached $42.5 million with net profit of $6.2 million.",
    "Alpha Corp audited balance sheet: Total assets valued at $150 million, total liabilities $45 million.",
]

DOC_B_TEXTS = [
    "Beta Holdings confidential acquisition: Acquisition price agreed at $850 million with EBITDA multiple of 14x.",
    "Beta Holdings secret debt schedule: Senior secured notes of $300 million due in 2028.",
]

DOC_LEGACY_TEXTS = [
    "Legacy archived financial statement: Unowned legacy system data from before tenant isolation upgrade.",
]


_EMB_CACHE = None


def _get_test_embeddings():
    global _EMB_CACHE
    if _EMB_CACHE is None:
        all_texts = DOC_A_TEXTS + DOC_B_TEXTS + DOC_LEGACY_TEXTS
        _EMB_CACHE = generate_embeddings(all_texts)
    return _EMB_CACHE


@pytest.fixture(autouse=True)
def isolated_chroma_environment(monkeypatch):
    """Provide a pristine, in-memory ChromaDB collection for each test.
    
    Guarantees absolute isolation: zero mutation or reading of the production
    ChromaDB database at `./chroma_data`.
    """
    col_name = f"test_iso_{uuid.uuid4().hex[:12]}"
    client = chromadb.EphemeralClient()
    collection = client.get_or_create_collection(
        name=col_name,
        metadata={"hnsw:space": "cosine"},
    )

    monkeypatch.setattr(vector_store, "get_chromadb_client", lambda: client)
    monkeypatch.setattr(vector_store, "get_collection", lambda: collection)
    monkeypatch.setattr(vector_store, "_client", client)
    monkeypatch.setattr(vector_store, "_collection", collection)

    yield collection

    try:
        client.delete_collection(col_name)
    except Exception:
        pass
    vector_store.reset_client()


@pytest.fixture
def seed_test_tenants(isolated_chroma_environment):
    """Seed ChromaDB with distinct documents for User A, User B, and a legacy document."""
    collection = isolated_chroma_environment

    # Embed all text passages using cached embeddings
    embeddings = _get_test_embeddings()

    emb_a = embeddings[0:2]
    emb_b = embeddings[2:4]
    emb_legacy = embeddings[4:5]

    # 1. User A chunks
    ids_a = [f"{DOC_A_ID}_chunk_{i}" for i in range(len(DOC_A_TEXTS))]
    metas_a = [
        {
            "document_id": DOC_A_ID,
            "owner_id": USER_A_ID,
            "document_name": "Alpha_Financials_FY2024.pdf",
            "document_type": "pdf",
            "page_number": i + 1,
            "chunk_index": i,
            "source_type": "text",
        }
        for i in range(len(DOC_A_TEXTS))
    ]

    # 2. User B chunks
    ids_b = [f"{DOC_B_ID}_chunk_{i}" for i in range(len(DOC_B_TEXTS))]
    metas_b = [
        {
            "document_id": DOC_B_ID,
            "owner_id": USER_B_ID,
            "document_name": "Beta_Acquisition_FY2024.pdf",
            "document_type": "pdf",
            "page_number": i + 1,
            "chunk_index": i,
            "source_type": "text",
        }
        for i in range(len(DOC_B_TEXTS))
    ]

    # 3. Legacy chunk (MISSING owner_id in metadata)
    ids_legacy = [f"{DOC_LEGACY_ID}_chunk_0"]
    metas_legacy = [
        {
            "document_id": DOC_LEGACY_ID,
            "document_name": "Legacy_Archive_FY2022.pdf",
            "document_type": "pdf",
            "page_number": 1,
            "chunk_index": 0,
            "source_type": "text",
            # NOTE: "owner_id" is intentionally omitted to simulate legacy chunks
        }
    ]

    # Upsert into isolated collection
    collection.upsert(
        ids=ids_a + ids_b + ids_legacy,
        embeddings=emb_a + emb_b + emb_legacy,
        documents=DOC_A_TEXTS + DOC_B_TEXTS + DOC_LEGACY_TEXTS,
        metadatas=metas_a + metas_b + metas_legacy,
    )

    return {
        "user_a_id": USER_A_ID,
        "user_b_id": USER_B_ID,
        "doc_a_id": DOC_A_ID,
        "doc_b_id": DOC_B_ID,
        "doc_legacy_id": DOC_LEGACY_ID,
    }


# ==============================================================================
# Test Cases (1 to 10)
# ==============================================================================

def test_01_two_isolated_users_and_documents_indexed(seed_test_tenants, isolated_chroma_environment):
    """Test 1: Verify indexing of distinct test documents with owner_id metadata."""
    collection = isolated_chroma_environment
    total_count = collection.count()
    assert total_count == 5, f"Expected 5 total chunks in isolated collection, got {total_count}"

    # Verify User A's chunks have owner_id set
    results_a = collection.get(where={"owner_id": USER_A_ID})
    assert len(results_a["ids"]) == 2
    for meta in results_a["metadatas"]:
        assert meta["owner_id"] == USER_A_ID
        assert meta["document_id"] == DOC_A_ID

    # Verify User B's chunks have owner_id set
    results_b = collection.get(where={"owner_id": USER_B_ID})
    assert len(results_b["ids"]) == 2
    for meta in results_b["metadatas"]:
        assert meta["owner_id"] == USER_B_ID
        assert meta["document_id"] == DOC_B_ID


def test_02_user_a_retrieves_own_document(seed_test_tenants):
    """Test 2: Verify that User A retrieves their own document chunks."""
    result = retrieve_evidence(
        query="What is Alpha Corp revenue and net profit?",
        owner_id=USER_A_ID,
        document_ids=[DOC_A_ID],
    )

    assert result.total_results > 0, "User A should retrieve matching evidence"
    assert len(result.citations) > 0
    for citation in result.citations:
        assert citation.document_id == DOC_A_ID
        assert citation.document_name == "Alpha_Financials_FY2024.pdf"
        assert "Alpha Corp" in citation.passage_text
        assert "Beta Holdings" not in citation.passage_text


def test_03_user_b_retrieves_own_document(seed_test_tenants):
    """Test 3: Verify that User B retrieves their own document chunks."""
    result = retrieve_evidence(
        query="What is Beta Holdings acquisition valuation and EBITDA multiple?",
        owner_id=USER_B_ID,
        document_ids=[DOC_B_ID],
    )

    assert result.total_results > 0, "User B should retrieve matching evidence"
    assert len(result.citations) > 0
    for citation in result.citations:
        assert citation.document_id == DOC_B_ID
        assert citation.document_name == "Beta_Acquisition_FY2024.pdf"
        assert "Beta Holdings" in citation.passage_text
        assert "Alpha Corp" not in citation.passage_text


def test_04_open_ended_semantic_search_is_owner_scoped(seed_test_tenants):
    """Test 4: Verify open-ended search without document_ids remains strictly owner-scoped."""
    # User A searches with keywords specifically found in User B's document
    result_a = retrieve_evidence(
        query="acquisition price 850 million EBITDA multiple notes",
        owner_id=USER_A_ID,
        document_ids=None,  # open-ended search
    )

    for citation in result_a.citations:
        # None of User B's documents or content should ever appear in User A's results
        assert citation.document_id != DOC_B_ID
        assert "Beta Holdings" not in citation.passage_text
        assert "850 million" not in citation.passage_text

    # User B searches with keywords specifically found in User A's document
    result_b = retrieve_evidence(
        query="balance sheet liabilities 45 million net profit",
        owner_id=USER_B_ID,
        document_ids=None,  # open-ended search
    )

    for citation in result_b.citations:
        # None of User A's documents or content should ever appear in User B's results
        assert citation.document_id != DOC_A_ID
        assert "Alpha Corp" not in citation.passage_text
        assert "150 million" not in citation.passage_text


def test_05_cross_tenant_document_id_retrieval_blocked(seed_test_tenants):
    """Test 5: Verify that attempting retrieval using another user's document ID is blocked."""
    # Vector store level: User A explicitly supplies User B's document ID
    result = retrieve_evidence(
        query="acquisition price",
        owner_id=USER_A_ID,
        document_ids=[DOC_B_ID],  # Cross-tenant access attempt
    )

    # Must return 0 citations because $and [owner_id == USER_A_ID, document_id == DOC_B_ID] has no matches
    assert result.total_results == 0
    assert len(result.citations) == 0
    assert len(result.evidence_texts) == 0


@pytest.mark.asyncio
async def test_05_chat_endpoint_blocks_cross_tenant_document_ids():
    """Test 5b: Verify chat endpoint rejects requests with document IDs not owned by the user."""
    from app.api.chat import chat_query
    from app.schemas.documents import ChatRequest

    mock_db = AsyncMock()
    # Mock query returning empty (document not owned by caller)
    mock_result = MagicMock()
    mock_result.all.return_value = []
    mock_db.execute.return_value = mock_result

    req = ChatRequest(
        query="Tell me about this document",
        document_ids=["doc_not_mine_123"],
    )

    mock_credentials = MagicMock()
    mock_credentials.credentials = "valid_test_token"

    with patch("app.api.chat.decode_access_token", return_value={"sub": "legitimate_user_id"}):
        with pytest.raises(HTTPException) as exc_info:
            await chat_query(
                request=req,
                credentials=mock_credentials,
                db=mock_db,
            )

    assert exc_info.value.status_code == 400
    assert "not owned by you" in exc_info.value.detail


def test_06_chat_citations_cannot_expose_other_tenant(seed_test_tenants):
    """Test 6: Verify chat citations and formatted evidence cannot expose another user's document."""
    # User A attempts to ask about User B's private acquisition
    result = retrieve_evidence(
        query="What is the confidential acquisition valuation of Beta Holdings?",
        owner_id=USER_A_ID,
        document_ids=None,
    )

    formatted_context = format_evidence_for_llm(result.citations)

    # The formatted context passed to the LLM must NOT contain User B's data
    assert "Beta Holdings" not in formatted_context
    assert "850 million" not in formatted_context
    assert "14x" not in formatted_context


def test_07_missing_or_empty_owner_id_causes_safe_failure():
    """Test 7: Verify missing or empty user identity raises safe errors."""
    # 1. retrieve_evidence with empty owner_id
    with pytest.raises(ValueError, match="owner_id is required"):
        retrieve_evidence(query="test query", owner_id="")

    # 2. retrieve_evidence with None owner_id
    with pytest.raises(ValueError, match="owner_id is required"):
        retrieve_evidence(query="test query", owner_id=None)

    # 3. retrieve_relevant_chunks with empty owner_id
    with pytest.raises(ValueError, match="owner_id is required"):
        retrieve_relevant_chunks(query="test query", owner_id="")


@pytest.mark.asyncio
async def test_07_workflow_missing_user_id_causes_safe_failure():
    """Test 7b: Verify start_workflow and retrieval_node fail safely when user_id is missing."""
    # 1. start_workflow raises ValueError if user_id is empty
    with pytest.raises(ValueError, match="user_id is required"):
        await start_workflow(
            query="Financial health analysis",
            entity_name="Test Corp",
            period_labels=["FY2024"],
            document_ids=["doc-001"],
            financial_data={},
            user_id="",
        )

    # 2. retrieval_node raises RuntimeError if state lacks user_id
    invalid_state: WorkflowState = {
        "workflow_id": "wf-test-01",
        "user_id": "",
        "query": "Analyze revenue",
        "document_ids": ["doc-001"],
        "status": "running",
    }
    with pytest.raises(RuntimeError, match="Workflow state is missing user_id"):
        await retrieval_node(invalid_state)


def test_08_legacy_chunks_without_owner_id_are_inaccessible(seed_test_tenants):
    """Test 8: Verify that legacy chunks lacking owner_id cannot be retrieved by ordinary queries."""
    # User A queries specifically for the legacy text
    result_a = retrieve_evidence(
        query="Legacy archived financial statement unowned legacy system data",
        owner_id=USER_A_ID,
        document_ids=None,
    )

    for citation in result_a.citations:
        assert citation.document_id != DOC_LEGACY_ID
        assert "Legacy archived" not in citation.passage_text

    # User B queries specifically for the legacy text
    result_b = retrieve_evidence(
        query="Legacy archived financial statement unowned legacy system data",
        owner_id=USER_B_ID,
        document_ids=None,
    )

    for citation in result_b.citations:
        assert citation.document_id != DOC_LEGACY_ID
        assert "Legacy archived" not in citation.passage_text


@pytest.mark.asyncio
async def test_09_workflow_retrieval_node_enforces_tenant_isolation(seed_test_tenants):
    """Test 9: Verify DocumentRetrievalAgent and retrieval_node enforce tenant isolation."""
    # 1. DocumentRetrievalAgent directly
    agent = DocumentRetrievalAgent()
    evidence_a = await agent.retrieve(
        queries=["Alpha Corp revenue and profit", "balance sheet"],
        owner_id=USER_A_ID,
    )
    assert len(evidence_a) > 0
    for ev in evidence_a:
        assert ev["document_id"] == DOC_A_ID
        assert "Beta Holdings" not in ev["passage_text"]

    # 2. retrieval_node via WorkflowState
    state: WorkflowState = {
        "workflow_id": "wf-test-node-isolation",
        "user_id": USER_B_ID,
        "query": "Beta Holdings acquisition valuation",
        "search_queries": ["Beta Holdings acquisition valuation", "debt schedule"],
        "document_ids": [],
        "status": "running",
    }

    result = await retrieval_node(state)
    retrieved = result["retrieved_evidence"]
    assert len(retrieved) > 0
    for ev in retrieved:
        assert ev["document_id"] == DOC_B_ID
        assert "Alpha Corp" not in ev["passage_text"]


def test_10_authorized_end_to_end_retrieval_passes(seed_test_tenants):
    """Test 10: Verify happy path — authorized queries return citations with correct provenance."""
    result = retrieve_evidence(
        query="What was Alpha Corp Q4 revenue?",
        owner_id=USER_A_ID,
        document_ids=[DOC_A_ID],
    )

    assert result.total_results > 0
    assert len(result.citations) > 0

    top_citation = result.citations[0]
    assert top_citation.citation_id == "[1]"
    assert top_citation.document_id == DOC_A_ID
    assert top_citation.document_name == "Alpha_Financials_FY2024.pdf"
    assert top_citation.page_number in (1, 2)
    assert top_citation.retrieval_score > 0.0
    assert "42.5 million" in top_citation.passage_text

    # Formatted context check
    context = format_evidence_for_llm(result.citations)
    assert "[1] [Source: Alpha_Financials_FY2024.pdf" in context
    assert "42.5 million" in context
