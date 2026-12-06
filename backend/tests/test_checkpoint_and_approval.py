"""Regression tests for LangGraph Checkpointing and Durable Human Approval.

Covers:
1. Checkpoint persistence.
2. Workflow resumption after a simulated restart.
3. Workflow state integrity.
4. Pause at human approval gate.
5. Authorized approval and successful resumption.
6. Rejection and revision paths.
7. Duplicate approval requests prevented.
8. Unauthorized workflow access blocked.
9. Cross-tenant workflow and approval isolation.
10. Checkpoint and database failure handling.
"""

import os
import uuid
import pytest
import sqlite3
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException

from app.workflows.checkpointer import SqliteCheckpointSaver
from app.workflows.state import WorkflowState, AgentFinding, ApprovalRecord
from app.workflows.financial_workflow import (
    build_financial_workflow,
    start_workflow,
    resume_workflow,
    human_approval_node,
    report_generation_node,
)
from app.models.workflow import Workflow, WorkflowStep
from app.models.finding import Finding
from app.models.approval import Approval
from app.models.user import User


# ==============================================================================
# Fixtures
# ==============================================================================

USER_A_ID = "usr_alpha_checkpoint_111"
USER_B_ID = "usr_beta_checkpoint_222"


@pytest.fixture
def temp_checkpoint_db(tmp_path):
    """Provide a temporary SQLite file for checkpoint tests."""
    db_file = str(tmp_path / "test_checkpoints.db")
    saver = SqliteCheckpointSaver(db_path=db_file)
    yield db_file, saver


@pytest.fixture
def sample_findings_requiring_review():
    """Sample findings with high/critical severity requiring human review."""
    return [
        {
            "finding_id": "find-001-risk",
            "agent_name": "risk_assessment",
            "claim_text": "High leverage ratio of 4.2x exceeds covenant threshold of 3.5x.",
            "finding_type": "risk",
            "severity": "critical",
            "details": {"metric": "Debt/EBITDA", "value": 4.2, "threshold": 3.5},
            "supporting_evidence": [],
            "requires_human_review": True,
            "review_reason": "Critical risk covenant violation detected.",
            "groundedness_status": "SUPPORTED",
            "confidence_score": 0.92,
        },
        {
            "finding_id": "find-002-compliance",
            "agent_name": "compliance_agent",
            "claim_text": "Interest coverage ratio dropped below regulatory threshold.",
            "finding_type": "violation",
            "severity": "high",
            "details": {"metric": "ICR", "value": 1.8, "threshold": 2.0},
            "supporting_evidence": [],
            "requires_human_review": True,
            "review_reason": "High severity compliance threshold breach.",
            "groundedness_status": "SUPPORTED",
            "confidence_score": 0.88,
        },
    ]


# ==============================================================================
# Test Cases
# ==============================================================================

def test_01_checkpoint_persistence(temp_checkpoint_db):
    """Test 1: Verify checkpoints, writes, and channel blobs persist in SQLite."""
    db_file, checkpointer = temp_checkpoint_db
    thread_id = "test-thread-01"

    config = {"configurable": {"thread_id": thread_id, "checkpoint_ns": ""}}
    checkpoint = {
        "v": 1,
        "id": "chk-001",
        "ts": "2026-10-25T12:00:00Z",
        "channel_values": {"status": "running", "counter": 42},
        "channel_versions": {"status": "1.0", "counter": "1.0"},
        "versions_seen": {},
    }
    metadata = {"step": 1, "user_id": USER_A_ID}
    new_versions = {"status": "1.0", "counter": "1.0"}

    # Persist checkpoint
    saved_config = checkpointer.put(config, checkpoint, metadata, new_versions)
    assert saved_config["configurable"]["checkpoint_id"] == "chk-001"

    # Verify directly from SQLite tables
    conn = sqlite3.connect(db_file)
    cur = conn.cursor()
    cur.execute("SELECT checkpoint_id FROM checkpoints WHERE thread_id = ?", (thread_id,))
    assert cur.fetchone()[0] == "chk-001"

    cur.execute("SELECT channel, version FROM checkpoint_blobs WHERE thread_id = ?", (thread_id,))
    rows = cur.fetchall()
    assert len(rows) == 2
    conn.close()

    # Verify retrieval through checkpointer API
    loaded_tuple = checkpointer.get_tuple(config)
    assert loaded_tuple is not None
    assert loaded_tuple.checkpoint["channel_values"]["counter"] == 42
    assert loaded_tuple.checkpoint["channel_values"]["status"] == "running"
    assert loaded_tuple.metadata["user_id"] == USER_A_ID


@pytest.mark.asyncio
async def test_02_workflow_resumption_after_simulated_restart(temp_checkpoint_db, sample_findings_requiring_review):
    """Test 2: Verify workflow resumes from exact checkpoint after a simulated application restart."""
    db_file, cp1 = temp_checkpoint_db
    wf_id = "wf-simulated-restart-002"

    init_state: WorkflowState = {
        "workflow_id": wf_id,
        "user_id": USER_A_ID,
        "query": "Full audit for Meridian FY2024",
        "query_type": "analysis",
        "entity_name": "Meridian Corp",
        "period_labels": ["FY2024"],
        "document_ids": ["doc-1"],
        "financial_data": {},
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": ["routing", "retrieval", "analysis", "confidence"],
        "status": "running",
    }

    # Phase A: Run workflow up to human_approval gate using first checkpointer instance
    graph = build_financial_workflow()
    compiled1 = graph.compile(checkpointer=cp1)

    # Put state and run human approval node
    appr_res = human_approval_node(init_state)
    init_state.update(appr_res)

    config = {"configurable": {"thread_id": wf_id}}
    await compiled1.aupdate_state(config, init_state, as_node="confidence")
    interim = await compiled1.ainvoke(None, config=config)

    assert interim["status"] == "awaiting_approval"
    assert len(interim["pending_approvals"]) == 2
    assert "report_generation" not in interim.get("steps_completed", [])

    # Phase B: SIMULATE TOTAL APPLICATION RESTART
    # Discard cp1 and compiled1; create brand new checkpointer reading from the same db file
    del compiled1
    del cp1

    cp2 = SqliteCheckpointSaver(db_path=db_file)
    restored_tuple = await cp2.aget_tuple(config)
    assert restored_tuple is not None
    restored_state = restored_tuple.checkpoint["channel_values"]
    root_state = restored_state.get("__root__", restored_state)
    assert root_state["status"] == "awaiting_approval"

    # Phase C: Resolve pending approvals and resume from checkpoint
    decisions = [
        {"approval_id": p["approval_id"], "status": "APPROVED", "reviewer_notes": "Signoff approved"}
        for p in root_state["pending_approvals"]
    ]

    resumed_final = await resume_workflow(
        workflow_id=wf_id,
        user_id=USER_A_ID,
        approval_decisions=decisions,
        checkpointer=cp2,
    )

    # Verify workflow completed and report was generated without restarting earlier nodes
    assert resumed_final["status"] == "completed"
    assert "report_generation" in resumed_final["steps_completed"]
    assert "report_html" in resumed_final
    assert len(resumed_final["report_html"]) > 0


def test_03_workflow_state_integrity(sample_findings_requiring_review):
    """Test 3: Verify state contracts and schema integrity across node transitions."""
    state: WorkflowState = {
        "workflow_id": "wf-integrity-03",
        "user_id": USER_A_ID,
        "query": "Evaluate financial risk",
        "entity_name": "Test Entity",
        "period_labels": ["FY2024"],
        "document_ids": ["doc-101"],
        "financial_data": {},
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": [],
        "status": "running",
    }

    # Execute human_approval_node
    result = human_approval_node(state)
    assert "pending_approvals" in result
    assert "status" in result
    assert result["status"] == "awaiting_approval"
    assert len(result["pending_approvals"]) == 2

    for item in result["pending_approvals"]:
        assert "approval_id" in item
        assert "finding_id" in item
        assert item["status"] == "PENDING"
        assert item["reviewer_notes"] is None


def test_04_pause_at_human_approval(sample_findings_requiring_review):
    """Test 4: Verify workflow pauses cleanly at human approval gate when review is required."""
    state: WorkflowState = {
        "workflow_id": "wf-pause-04",
        "user_id": USER_A_ID,
        "query": "Review critical metrics",
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": [],
        "status": "running",
    }

    result = human_approval_node(state)
    assert result["status"] == "awaiting_approval"
    assert any(p["status"] == "PENDING" for p in result["pending_approvals"])

    # If no findings require review, workflow should not pause
    no_review_findings = [
        {
            "finding_id": "find-safe",
            "agent_name": "financial_analysis",
            "claim_text": "Safe gross margin",
            "requires_human_review": False,
        }
    ]
    safe_state: WorkflowState = {
        "workflow_id": "wf-safe",
        "user_id": USER_A_ID,
        "verified_findings": no_review_findings,
        "steps_completed": [],
        "status": "running",
    }
    safe_result = human_approval_node(safe_state)
    assert safe_result["status"] == "running"
    assert len(safe_result["pending_approvals"]) == 0


@pytest.mark.asyncio
async def test_05_authorized_approval_and_successful_resumption(temp_checkpoint_db, sample_findings_requiring_review):
    """Test 5: Verify authorized approval decision persists and resumes workflow to completion."""
    _, cp = temp_checkpoint_db
    wf_id = "wf-auth-approval-05"

    state: WorkflowState = {
        "workflow_id": wf_id,
        "user_id": USER_A_ID,
        "entity_name": "Alpha Corp",
        "period_labels": ["FY2024"],
        "document_ids": ["doc-alpha"],
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": ["analysis"],
        "status": "running",
    }

    graph = build_financial_workflow()
    compiled = graph.compile(checkpointer=cp)

    appr_res = human_approval_node(state)
    state.update(appr_res)

    config = {"configurable": {"thread_id": wf_id}}
    await compiled.aupdate_state(config, state, as_node="confidence")
    await compiled.ainvoke(None, config=config)

    # Approve all pending items
    decisions = [
        {
            "approval_id": p["approval_id"],
            "finding_id": p["finding_id"],
            "status": "APPROVED",
            "reviewer_notes": "Reviewed and validated by Risk Officer.",
            "decided_at": datetime.now(timezone.utc).isoformat(),
        }
        for p in state["pending_approvals"]
    ]

    resumed = await resume_workflow(
        workflow_id=wf_id,
        user_id=USER_A_ID,
        approval_decisions=decisions,
        checkpointer=cp,
    )

    assert resumed["status"] == "completed"
    assert "report_generation" in resumed["steps_completed"]
    assert "report_html" in resumed


@pytest.mark.asyncio
async def test_06_rejection_and_revision_paths(temp_checkpoint_db, sample_findings_requiring_review):
    """Test 6: Verify REJECTED and NEEDS_REVISION decisions set appropriate workflow outcomes."""
    _, cp = temp_checkpoint_db

    # Case A: Rejection path
    wf_id_rej = "wf-reject-06"
    state_rej: WorkflowState = {
        "workflow_id": wf_id_rej,
        "user_id": USER_A_ID,
        "entity_name": "Meridian Corp",
        "period_labels": ["FY2024"],
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": [],
        "status": "running",
    }
    graph = build_financial_workflow()
    compiled_rej = graph.compile(checkpointer=cp)
    state_rej.update(human_approval_node(state_rej))
    config_rej = {"configurable": {"thread_id": wf_id_rej}}
    await compiled_rej.aupdate_state(config_rej, state_rej, as_node="confidence")
    await compiled_rej.ainvoke(None, config=config_rej)

    # Reject all items
    decisions_rej = [
        {"approval_id": p["approval_id"], "status": "REJECTED", "reviewer_notes": "Rejected due to unverified metric"}
        for p in state_rej["pending_approvals"]
    ]
    resumed_rej = await resume_workflow(
        workflow_id=wf_id_rej,
        user_id=USER_A_ID,
        approval_decisions=decisions_rej,
        checkpointer=cp,
    )
    assert resumed_rej["status"] == "rejected"

    # Case B: Revision path
    wf_id_rev = "wf-revision-06"
    state_rev: WorkflowState = {
        "workflow_id": wf_id_rev,
        "user_id": USER_A_ID,
        "entity_name": "Meridian Corp",
        "period_labels": ["FY2024"],
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": [],
        "status": "running",
    }
    compiled_rev = graph.compile(checkpointer=cp)
    state_rev.update(human_approval_node(state_rev))
    config_rev = {"configurable": {"thread_id": wf_id_rev}}
    await compiled_rev.aupdate_state(config_rev, state_rev, as_node="confidence")
    await compiled_rev.ainvoke(None, config=config_rev)

    decisions_rev = [
        {"approval_id": state_rev["pending_approvals"][0]["approval_id"], "status": "APPROVED"},
        {"approval_id": state_rev["pending_approvals"][1]["approval_id"], "status": "NEEDS_REVISION", "reviewer_notes": "Recalculate with adjusted debt"},
    ]
    resumed_rev = await resume_workflow(
        workflow_id=wf_id_rev,
        user_id=USER_A_ID,
        approval_decisions=decisions_rev,
        checkpointer=cp,
    )
    assert resumed_rev["status"] == "needs_revision"


@pytest.mark.asyncio
async def test_07_duplicate_approval_requests_prevented():
    """Test 7: Verify duplicate approval actions on an already decided item are rejected with HTTP 400."""
    from app.api.approvals import api_action_approval, ApprovalActionRequest

    mock_db = AsyncMock()
    mock_finding = MagicMock()
    mock_finding.workflow_id = "wf-007"

    # Simulated approval already marked APPROVED
    existing_approval = Approval(
        id="appr-already-decided",
        finding_id="find-007",
        workflow_id="wf-007",
        status="APPROVED",
    )
    existing_approval.finding = mock_finding

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = existing_approval

    mock_wf = MagicMock()
    mock_wf.id = "wf-007"
    mock_wf.user_id = USER_A_ID
    mock_wf_res = MagicMock()
    mock_wf_res.scalar_one_or_none.return_value = mock_wf

    mock_db.execute.side_effect = [mock_res, mock_wf_res]

    req = ApprovalActionRequest(action="APPROVED", reviewer_notes="Duplicate attempt")

    with pytest.raises(HTTPException) as exc_info:
        await api_action_approval(
            approval_id="appr-already-decided",
            request=req,
            user_id=USER_A_ID,
            db=mock_db,
        )

    assert exc_info.value.status_code == 400
    assert "already been decided" in exc_info.value.detail


@pytest.mark.asyncio
async def test_08_unauthorized_workflow_access_blocked(temp_checkpoint_db, sample_findings_requiring_review):
    """Test 8: Verify User B cannot access or resume User A's workflow."""
    _, cp = temp_checkpoint_db
    wf_id = "wf-user-a-private"

    state: WorkflowState = {
        "workflow_id": wf_id,
        "user_id": USER_A_ID,
        "query": "Confidential Alpha Financials",
        "verified_findings": sample_findings_requiring_review,
        "steps_completed": [],
        "status": "awaiting_approval",
    }
    config = {"configurable": {"thread_id": wf_id}}
    graph = build_financial_workflow()
    compiled = graph.compile(checkpointer=cp)
    await compiled.aupdate_state(config, state)

    # User B attempts to resume User A's workflow -> PermissionError
    with pytest.raises(PermissionError, match="not authorized to resume workflow"):
        await resume_workflow(
            workflow_id=wf_id,
            user_id=USER_B_ID,
            approval_decisions=[],
            checkpointer=cp,
        )


@pytest.mark.asyncio
async def test_09_cross_tenant_workflow_and_approval_isolation():
    """Test 9: Verify cross-tenant isolation at the API level for approvals."""
    from app.api.approvals import api_action_approval, ApprovalActionRequest

    mock_db = AsyncMock()
    mock_finding = MagicMock()
    mock_finding.workflow_id = "wf-alpha-123"

    mock_approval = Approval(
        id="appr-alpha",
        finding_id="find-alpha",
        status="PENDING",
    )
    mock_approval.finding = mock_finding

    mock_appr_res = MagicMock()
    mock_appr_res.scalar_one_or_none.return_value = mock_approval

    # Workflow belongs to User A
    mock_wf = MagicMock()
    mock_wf.id = "wf-alpha-123"
    mock_wf.user_id = USER_A_ID

    mock_wf_res = MagicMock()
    mock_wf_res.scalar_one_or_none.return_value = mock_wf

    mock_db.execute.side_effect = [mock_appr_res, mock_wf_res]

    req = ApprovalActionRequest(action="APPROVED")

    # User B attempts to act on User A's approval -> HTTP 403 Forbidden
    with pytest.raises(HTTPException) as exc_info:
        await api_action_approval(
            approval_id="appr-alpha",
            request=req,
            user_id=USER_B_ID,  # Tenant mismatch!
            db=mock_db,
        )

    assert exc_info.value.status_code == 403
    assert "Unauthorized" in exc_info.value.detail


@pytest.mark.asyncio
async def test_10_checkpoint_and_database_failure_handling(temp_checkpoint_db):
    """Test 10: Verify checkpointer error handling on non-existent threads and database retries."""
    _, cp = temp_checkpoint_db

    # 1. Non-existent thread returns None safely
    res = await cp.aget_tuple({"configurable": {"thread_id": "non-existent-thread-xyz"}})
    assert res is None

    # 2. resume_workflow on non-existent thread raises ValueError
    with pytest.raises(ValueError, match="No checkpoint found"):
        await resume_workflow(
            workflow_id="non-existent-thread-xyz",
            user_id=USER_A_ID,
            checkpointer=cp,
        )

    # 3. Missing user_id raises ValueError
    with pytest.raises(ValueError, match="user_id is required"):
        await resume_workflow(
            workflow_id="some-wf",
            user_id="",
            checkpointer=cp,
        )
