"""LangGraph workflow state schema.

TypedDict defining the shared state that flows through all nodes in the
multi-agent financial analysis workflow.
"""

from typing import TypedDict, Optional, Literal, Annotated
from dataclasses import dataclass, field


# ---------------------------------------------------------------------------
# Supporting types
# ---------------------------------------------------------------------------

class EvidenceChunk(TypedDict, total=False):
    """One retrieved evidence passage."""
    chunk_id: str
    document_id: str
    document_name: str
    document_type: str
    page_number: Optional[int]
    sheet_name: Optional[str]
    row_range: Optional[str]
    passage_text: str
    retrieval_score: float


class AgentFinding(TypedDict, total=False):
    """One finding from any specialist agent."""
    finding_id: str
    agent_name: str               # "financial_analysis", "risk_assessment", "compliance"
    claim_text: str               # The material claim or finding statement
    finding_type: str             # "ratio", "trend", "risk", "violation", "observation"
    severity: str                 # "low", "medium", "high", "critical"
    details: dict                 # Agent-specific structured data
    supporting_evidence: list[EvidenceChunk]
    requires_human_review: bool
    review_reason: Optional[str]
    # Populated by groundedness check
    groundedness_status: Optional[str]  # "SUPPORTED" | "PARTIALLY_SUPPORTED" | "UNSUPPORTED"
    groundedness_explanation: Optional[str]
    confidence_score: Optional[float]
    confidence_breakdown: Optional[dict]


class ApprovalRecord(TypedDict, total=False):
    """Human approval record."""
    approval_id: str
    finding_id: str
    status: str                   # "PENDING", "APPROVED", "REJECTED", "NEEDS_REVISION"
    reviewer_notes: Optional[str]
    decided_at: Optional[str]


# ---------------------------------------------------------------------------
# Workflow state
# ---------------------------------------------------------------------------

class WorkflowState(TypedDict, total=False):
    """Full state flowing through the LangGraph workflow."""

    # Identification
    workflow_id: str
    user_id: str
    query: str                     # Original user query
    query_type: str                # "analysis", "risk", "compliance", "general", "comprehensive"

    # Routing decisions from Finance Manager
    assigned_agents: list[str]     # Which specialist agents to invoke

    # Document context
    document_ids: list[str]        # Document IDs to search over
    entity_name: str               # Company name
    period_labels: list[str]       # ["FY2024", "FY2023"]

    # Evidence from retrieval
    retrieved_evidence: list[EvidenceChunk]

    # Extracted financial data (from M2 extraction layer)
    financial_data: dict           # {period_label: {field: value}}

    # Specialist agent outputs
    findings: list[AgentFinding]

    # Groundedness + confidence results
    verified_findings: list[AgentFinding]

    # Human approval
    pending_approvals: list[ApprovalRecord]
    approval_decisions: dict       # {finding_id: decision}

    # Report
    report_sections: list[dict]    # Structured report sections
    report_summary: str
    report_pdf_path: Optional[str]
    report_html: Optional[str]

    # Workflow metadata
    status: str                    # "running", "awaiting_approval", "completed", "failed"
    error: Optional[str]
    steps_completed: list[str]     # ["routing", "retrieval", "analysis", ...]

    # Messages (for LangGraph message passing)
    messages: list[dict]
