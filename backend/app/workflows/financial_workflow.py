"""Milestone 3 – LangGraph financial workflow.

This module defines the end‑to‑end LangGraph workflow that wires together the six agents
required by the FINOVAX architecture.
"""

from __future__ import annotations

import logging
import uuid
import asyncio
from typing import Literal, Any, Dict, List

from langgraph.graph import START, END, StateGraph

from app.workflows.state import WorkflowState, EvidenceChunk, AgentFinding, ApprovalRecord
from app.agents.finance_manager import FinanceManagerAgent
from app.agents.document_retrieval_agent import DocumentRetrievalAgent
from app.agents.financial_analysis import FinancialAnalysisAgent
from app.agents.risk_agent import RiskAssessmentAgent
from app.agents.compliance_agent import ComplianceAgent
from app.agents.report_agent import ReportGenerationAgent
from app.services.groundedness import GroundednessService
from app.services.confidence import calculate_confidence
from app.core.llm_service import get_llm
from app.workflows.checkpointer import get_checkpointer

logger = logging.getLogger(__name__)


def _generate_workflow_id() -> str:
    return str(uuid.uuid4())

# ---------------------------------------------------------------------------
# LangGraph Nodes
# ---------------------------------------------------------------------------

async def finance_manager_node(state: WorkflowState) -> dict:
    """Decide which specialist agents to run and what to search for."""
    manager = FinanceManagerAgent()
    plan = await manager.plan_workflow(state.get("query", ""))
    
    state["assigned_agents"] = plan.assigned_agents
    state["query_type"] = plan.query_type
    # Store search queries temporarily in state if we want to pass them to retriever
    state["search_queries"] = plan.search_queries
    
    state.setdefault("steps_completed", []).append("routing")
    return {"assigned_agents": plan.assigned_agents, "query_type": plan.query_type, "search_queries": plan.search_queries, "steps_completed": state["steps_completed"]}

async def retrieval_node(state: WorkflowState) -> dict:
    """Retrieve evidence based on the manager's search queries.

    Tenant isolation: owner_id (= user_id from state) is forwarded to
    DocumentRetrievalAgent which passes it to ChromaDB as a hard filter.
    """
    retriever = DocumentRetrievalAgent()
    queries = state.get("search_queries", [state.get("query", "")])
    doc_ids = state.get("document_ids", [])
    owner_id = state.get("user_id", "")

    if not owner_id:
        raise RuntimeError(
            "Workflow state is missing user_id — cannot enforce tenant isolation in retrieval"
        )

    evidence_dicts = await retriever.retrieve(queries, owner_id=owner_id, document_ids=doc_ids)

    state["retrieved_evidence"] = evidence_dicts
    state.setdefault("steps_completed", []).append("retrieval")
    return {"retrieved_evidence": evidence_dicts, "steps_completed": state["steps_completed"]}



async def specialist_agents_node(state: WorkflowState) -> dict:
    """Run assigned specialist agents (Analysis, Risk, Compliance) in parallel.
    
    Financial Analysis runs first (produces ratios), then Risk and Compliance
    run concurrently using asyncio.gather() for speed.
    """
    assigned = state.get("assigned_agents", [])
    all_findings = state.get("findings", [])
    steps_completed = list(state.get("steps_completed", []))

    periods = state.get("period_labels", [])
    current_period = periods[0] if periods else "Unknown"
    prior_period = periods[1] if len(periods) > 1 else None

    fin_data_map = state.get("financial_data", {}) or {}
    raw_records_current = fin_data_map.get(current_period, [])
    if not raw_records_current:
        for period_key, recs in fin_data_map.items():
            if recs:
                raw_records_current = recs
                if current_period == "Unknown" or period_key:
                    current_period = period_key
                break
    raw_records_prior = fin_data_map.get(prior_period, []) if prior_period else None

    entity_name = state.get("entity_name", "Unknown")
    evidence = state.get("retrieved_evidence", [])
    
    # 1. Financial Analysis runs first — it produces ratios used by Risk and Compliance
    ratios = {}
    if "financial_analysis" in assigned:
        try:
            analysis_agent = FinancialAnalysisAgent()
            finding = await analysis_agent.analyze(
                records_current=raw_records_current,
                entity_name=entity_name,
                period_label=current_period,
                records_prior=raw_records_prior,
                prior_period_label=prior_period,
                retrieved_evidence=evidence,
            )
            ratios = finding.ratios
            agg_finding: AgentFinding = {
                "finding_id": str(uuid.uuid4()),
                "agent_name": "financial_analysis",
                "claim_text": "Financial analysis completed",
                "finding_type": "analysis",
                "severity": "low",
                "details": finding.ratios,
                "supporting_evidence": evidence,
                "requires_human_review": finding.requires_human_review,
                "review_reason": finding.review_reason,
                "interpretation": finding.interpretation,
            }
            all_findings.append(agg_finding)
            steps_completed.append("financial_analysis")
        except Exception as e:
            logger.error(f"Financial analysis agent failed: {e}", exc_info=True)

    # 2. Build raw_data_dict for compliance (needed whether or not risk runs)
    raw_data_dict = {}
    if raw_records_current:
        if hasattr(raw_records_current[0], 'field_name'):
            raw_data_dict = {
                rec.field_name: rec.value
                for rec in raw_records_current
                if rec.value is not None
            }
        elif isinstance(raw_records_current, list) and len(raw_records_current) > 0 and isinstance(raw_records_current[0], dict):
            raw_data_dict = {
                rec['field_name']: float(rec['value'])
                for rec in raw_records_current
                if rec.get('field_name') and rec.get('value') is not None
            }

    # 3. Run Risk Assessment and Compliance in parallel
    async def _run_risk():
        if "risk_assessment" not in assigned:
            return [], None
        try:
            risk_agent = RiskAssessmentAgent()
            findings = await risk_agent.assess(
                entity_name=entity_name,
                period_label=current_period,
                ratios=ratios,
                evidence=evidence
            )
            return findings, "risk_assessment"
        except Exception as e:
            logger.error(f"Risk assessment agent failed: {e}", exc_info=True)
            return [], None

    async def _run_compliance():
        if "compliance_check" not in assigned and "compliance" not in assigned:
            return [], None
        try:
            comp_agent = ComplianceAgent()
            findings = await comp_agent.check(
                entity_name=entity_name,
                period_label=current_period,
                raw_data_dict=raw_data_dict,
                evidence=evidence,
                ratios=ratios
            )
            return findings, "compliance_check"
        except Exception as e:
            logger.error(f"Compliance agent failed: {e}", exc_info=True)
            return [], None

    risk_result, comp_result = await asyncio.gather(_run_risk(), _run_compliance())

    risk_findings, risk_step = risk_result
    if risk_findings:
        all_findings.extend(risk_findings)
    if risk_step:
        steps_completed.append(risk_step)

    comp_findings, comp_step = comp_result
    if comp_findings:
        all_findings.extend(comp_findings)
    if comp_step:
        steps_completed.append(comp_step)

    return {"findings": all_findings, "steps_completed": steps_completed}


async def groundedness_node(state: WorkflowState) -> dict:
    verifier = GroundednessService()
    verified = await verifier.verify_findings(state.get("findings", []))
    
    state["verified_findings"] = verified
    state.setdefault("steps_completed", []).append("groundedness")
    return {"verified_findings": verified, "steps_completed": state["steps_completed"]}

async def confidence_node(state: WorkflowState) -> dict:
    confident = calculate_confidence(state.get("verified_findings", []))
    
    state["verified_findings"] = confident
    state.setdefault("steps_completed", []).append("confidence")
    return {"verified_findings": confident, "steps_completed": state["steps_completed"]}

def human_approval_node(state: WorkflowState) -> dict:
    """Evaluate findings that require human review.

    If any verified finding has requires_human_review=True, creates pending approval
    records with status='PENDING' and transitions workflow status to 'awaiting_approval'.
    The workflow pauses at this checkpoint for human reviewer action.
    """
    pending: List[ApprovalRecord] = list(state.get("pending_approvals", []))
    existing_finding_ids = {p.get("finding_id") for p in pending}

    for f in state.get("verified_findings", []):
        if f.get("requires_human_review"):
            if f.get("finding_id") not in existing_finding_ids:
                pending.append({
                    "approval_id": str(uuid.uuid4()),
                    "finding_id": f["finding_id"],
                    "status": "PENDING",
                    "reviewer_notes": None,
                    "decided_at": None,
                })
                existing_finding_ids.add(f.get("finding_id"))

    has_pending = any(p.get("status") == "PENDING" for p in pending)
    new_status = "awaiting_approval" if has_pending else state.get("status", "running")

    steps = list(state.get("steps_completed", []))
    if "human_approval" not in steps:
        steps.append("human_approval")

    return {
        "pending_approvals": pending,
        "status": new_status,
        "steps_completed": steps,
    }


def report_generation_node(state: WorkflowState) -> dict:
    report_agent = ReportGenerationAgent()
    
    period = state["period_labels"][0] if state.get("period_labels") else "Unknown"
    entity_name = state.get("entity_name", "Unknown")

    # Exclude rejected findings from final report
    approval_map = {p.get("finding_id"): p.get("status") for p in state.get("pending_approvals", [])}
    active_findings = [
        f for f in state.get("verified_findings", [])
        if approval_map.get(f.get("finding_id")) != "REJECTED"
    ]
    
    html = report_agent.generate_html_report(
        entity_name=entity_name,
        period_label=period,
        findings=active_findings,
    )
    
    # Determine final workflow status
    all_rejected = (
        len(approval_map) > 0 and all(s == "REJECTED" for s in approval_map.values())
    )
    has_revision = any(s == "NEEDS_REVISION" for s in approval_map.values())
    if all_rejected:
        final_status = "rejected"
    elif has_revision:
        final_status = "needs_revision"
    else:
        final_status = "completed"

    state["report_html"] = html
    state["status"] = final_status
    steps = list(state.get("steps_completed", []))
    if "report_generation" not in steps:
        steps.append("report_generation")
    
    return {"report_html": html, "status": final_status, "steps_completed": steps}


# ---------------------------------------------------------------------------
# Build the LangGraph graph
# ---------------------------------------------------------------------------

def build_financial_workflow() -> StateGraph:
    graph = StateGraph(WorkflowState)

    graph.add_node("finance_manager", finance_manager_node)
    graph.add_node("retriever", retrieval_node)
    graph.add_node("specialist_agents", specialist_agents_node)
    graph.add_node("groundedness", groundedness_node)
    graph.add_node("confidence", confidence_node)
    graph.add_node("human_approval", human_approval_node)
    graph.add_node("report_generation", report_generation_node)

    graph.add_edge(START, "finance_manager")
    graph.add_edge("finance_manager", "retriever")
    graph.add_edge("retriever", "specialist_agents")
    graph.add_edge("specialist_agents", "groundedness")
    graph.add_edge("groundedness", "confidence")
    graph.add_edge("confidence", "human_approval")
    
    # Conditional edge for approval
    def _approval_router(state: WorkflowState) -> str:
        if state.get("status") == "awaiting_approval":
            pending = state.get("pending_approvals", [])
            if any(p.get("status") == "PENDING" for p in pending):
                return "pause"
        return "continue"

    graph.add_conditional_edges(
        "human_approval",
        _approval_router,
        {"pause": END, "continue": "report_generation"},
    )

    graph.add_edge("report_generation", END)

    return graph


def _normalize_financial_data(financial_data: Dict[str, List[Any]]) -> Dict[str, List[dict]]:
    """Convert ExtractionResult or ORM objects in financial_data into msgpack-safe dicts."""
    normalized: Dict[str, List[dict]] = {}
    for period, records in (financial_data or {}).items():
        clean_records: List[dict] = []
        for rec in records or []:
            if isinstance(rec, dict):
                item = dict(rec)
                if item.get("value") is not None and not isinstance(item["value"], (int, float, str)):
                    item["value"] = float(item["value"])
                clean_records.append(item)
            elif hasattr(rec, "to_dict"):
                d = rec.to_dict()
                if d.get("value") is not None:
                    d["value"] = float(d["value"])
                clean_records.append(d)
            else:
                val = getattr(rec, "value", None)
                clean_records.append({
                    "id": str(getattr(rec, "id", "")),
                    "document_id": str(getattr(rec, "document_id", "")),
                    "entity_name": getattr(rec, "entity_name", ""),
                    "period_label": getattr(rec, "period_label", str(period)),
                    "field_name": getattr(rec, "field_name", ""),
                    "value": float(val) if val is not None else None,
                    "unit": getattr(rec, "unit", "USD"),
                    "extraction_method": getattr(rec, "extraction_method", "unknown"),
                    "confidence": float(getattr(rec, "confidence", 1.0) or 1.0),
                    "source_page": getattr(rec, "source_page", None),
                    "source_sheet": getattr(rec, "source_sheet", None),
                    "source_row": getattr(rec, "source_row", None),
                })
        normalized[str(period)] = clean_records
    return normalized


async def start_workflow(
    query: str,
    entity_name: str,
    period_labels: List[str],
    document_ids: List[str],
    financial_data: Dict[str, List[Any]],
    user_id: str = "",
    checkpointer: Any = None,
) -> dict:
    """Create a fresh workflow state and run the graph with checkpoint persistence.

    Args:
        query: The user's analysis question.
        entity_name: Company / entity name derived from documents.
        period_labels: Reporting periods (e.g. ["FY2024", "FY2023"]).
        document_ids: IDs of documents to analyse (pre-validated as owned by user).
        financial_data: Structured financial records keyed by period_label.
        user_id: Authenticated user's ID — stored in state and forwarded to the
            retrieval node so ChromaDB queries are always tenant-scoped.
        checkpointer: Optional custom checkpointer (defaults to persistent SqliteCheckpointSaver).
    """
    if not user_id:
        raise ValueError("user_id is required to enforce tenant isolation in the workflow")

    wf_id = _generate_workflow_id()
    safe_financial_data = _normalize_financial_data(financial_data)
    init_state: WorkflowState = {
        "workflow_id": wf_id,
        "user_id": user_id,
        "query": query,
        "query_type": "analysis",
        "entity_name": entity_name,
        "period_labels": period_labels,
        "document_ids": document_ids,
        "financial_data": safe_financial_data,
        "steps_completed": [],
        "status": "running",
        "messages": [],
    }

    cp = checkpointer if checkpointer is not None else get_checkpointer()
    graph = build_financial_workflow()
    compiled = graph.compile(checkpointer=cp)

    config = {"configurable": {"thread_id": wf_id}}
    return await compiled.ainvoke(init_state, config=config)


async def resume_workflow(
    workflow_id: str,
    user_id: str,
    approval_decisions: Optional[List[dict]] = None,
    checkpointer: Any = None,
) -> dict:
    """Resume an awaiting_approval workflow from its persistent checkpoint.

    Args:
        workflow_id: Unique thread identifier of the workflow.
        user_id: Authenticated user ID (strictly verified against state for tenant isolation).
        approval_decisions: List of decision dicts updating pending approvals.
        checkpointer: Optional checkpointer instance.
    """
    if not user_id:
        raise ValueError("user_id is required for authorized workflow resumption")

    cp = checkpointer if checkpointer is not None else get_checkpointer()
    config = {"configurable": {"thread_id": workflow_id}}

    tuple_data = await cp.aget_tuple(config)
    if not tuple_data:
        raise ValueError(f"No checkpoint found for workflow ID {workflow_id}")

    channel_vals = tuple_data.checkpoint.get("channel_values", {})
    state = channel_vals.get("__root__", channel_vals)

    # Strictly enforce tenant authorization
    wf_owner = state.get("user_id")
    if wf_owner and wf_owner != user_id:
        raise PermissionError(f"User {user_id} is not authorized to resume workflow {workflow_id}")

    graph = build_financial_workflow()
    compiled = graph.compile(checkpointer=cp)

    pending = list(state.get("pending_approvals", []))
    if approval_decisions:
        dec_by_appr = {d.get("approval_id"): d for d in approval_decisions if d.get("approval_id")}
        dec_by_find = {d.get("finding_id"): d for d in approval_decisions if d.get("finding_id")}

        for p in pending:
            d = dec_by_appr.get(p.get("approval_id")) or dec_by_find.get(p.get("finding_id"))
            if d:
                p["status"] = d.get("status", "APPROVED")
                p["reviewer_notes"] = d.get("reviewer_notes")
                p["decided_at"] = d.get("decided_at")

    has_pending = any(p.get("status") == "PENDING" for p in pending)
    new_status = "awaiting_approval" if has_pending else "running"

    await compiled.aupdate_state(
        config,
        {"pending_approvals": pending, "status": new_status},
        as_node="human_approval",
    )

    if not has_pending:
        return await compiled.ainvoke(None, config=config)
    else:
        latest = await cp.aget_tuple(config)
        l_vals = latest.checkpoint.get("channel_values", {})
        return l_vals.get("__root__", l_vals)


async def resume_workflow_with_state_fallback(
    workflow_id: str,
    user_id: str,
    approval_decisions: Optional[List[dict]] = None,
    stored_state_data: Optional[dict] = None,
    checkpointer: Any = None,
) -> dict:
    """Resume from LangGraph checkpoint, or reconstruct from PostgreSQL state_data if disk reset."""
    try:
        return await resume_workflow(
            workflow_id=workflow_id,
            user_id=user_id,
            approval_decisions=approval_decisions,
            checkpointer=checkpointer,
        )
    except ValueError:
        if not stored_state_data:
            raise
        owner = stored_state_data.get("user_id")
        if owner and owner != user_id:
            raise PermissionError(f"User {user_id} is not authorized to resume workflow {workflow_id}")

        logger.warning(
            f"Checkpoint missing for workflow {workflow_id} (ephemeral disk reset); "
            "finalizing cleanly from persisted PostgreSQL state_data."
        )
        state = dict(stored_state_data)
        pending = [dict(p) for p in state.get("pending_approvals", [])]
        if approval_decisions:
            dec_by_appr = {d.get("approval_id"): d for d in approval_decisions if d.get("approval_id")}
            dec_by_find = {d.get("finding_id"): d for d in approval_decisions if d.get("finding_id")}
            for p in pending:
                d = dec_by_appr.get(p.get("approval_id")) or dec_by_find.get(p.get("finding_id"))
                if d:
                    p["status"] = d.get("status", "APPROVED")
                    p["reviewer_notes"] = d.get("reviewer_notes")
                    p["decided_at"] = d.get("decided_at")
            if not pending:
                pending = [
                    {
                        "approval_id": d.get("approval_id") or str(uuid.uuid4()),
                        "finding_id": d.get("finding_id"),
                        "status": d.get("status", "APPROVED"),
                        "reviewer_notes": d.get("reviewer_notes"),
                        "decided_at": d.get("decided_at"),
                    }
                    for d in approval_decisions
                ]

        state["pending_approvals"] = pending
        if any(p.get("status") == "PENDING" for p in pending):
            state["status"] = "awaiting_approval"
            return state

        report_out = report_generation_node(state)
        state.update(report_out)
        return state


__all__ = [
    "build_financial_workflow",
    "start_workflow",
    "resume_workflow",
    "resume_workflow_with_state_fallback",
    "human_approval_node",
    "report_generation_node",
    "retrieval_node",
]
