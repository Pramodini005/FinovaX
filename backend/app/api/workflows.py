"""Workflows API endpoints — execute and track LangGraph workflows."""

import logging
import re
from datetime import datetime
from typing import List, Dict, Any, Optional

from fastapi.encoders import jsonable_encoder
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel

from app.database.connection import get_db
from app.models.document import Document
from app.models.financial_data import FinancialDataRecord
from app.models.workflow import Workflow, WorkflowStep
from app.core.security import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/workflows", tags=["Workflows"])


def normalize_entity_name(name: Optional[str]) -> str:
    """Normalize entity names to a common base for compatibility checks."""
    if not name or not isinstance(name, str):
        return ""
    s = name.lower()
    # Replace non-alphanumeric with space
    s = re.sub(r"[^\w\s]", " ", s)
    # Remove common legal suffixes and fluff words
    suffixes = [
        r"\blimited\b", r"\bltd\b", r"\binc\b", r"\bincorporated\b",
        r"\bcorp\b", r"\bcorporation\b", r"\bllc\b", r"\bplc\b",
        r"\bco\b", r"\bcompany\b", r"\btechnologies\b", r"\btechnology\b",
        r"\btech\b", r"\bgroup\b", r"\bholdings\b"
    ]
    for suf in suffixes:
        s = re.sub(suf, " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _score_doc_entity_quality(doc: Any, record_count: int = 0) -> float:
    """Score how trustworthy a document's extracted entity_name is."""
    name = getattr(doc, "entity_name", None)
    if not isinstance(name, str) or not name or name in ("Unknown Entity", ""):
        return 0.0
    orig = getattr(doc, "original_filename", None)
    if isinstance(orig, str) and orig:
        filename_base = orig.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")
        if normalize_entity_name(name) == normalize_entity_name(filename_base):
            return 0.5
    word_count = len(name.split())
    conciseness_bonus = max(0.0, (5 - word_count) * 0.1)
    return 1.0 + conciseness_bonus + record_count * 0.01


class WorkflowStartRequest(BaseModel):
    query: str
    entity_name: str
    period_labels: List[str]
    document_ids: List[str]


class FindingOut(BaseModel):
    id: str
    title: str
    description: str
    severity: str
    citations: List[str] = []


class DocumentOut(BaseModel):
    id: str
    original_filename: str


class ExecutionLogEntry(BaseModel):
    timestamp: str
    agent: str
    message: str


class WorkflowResponse(BaseModel):
    id: str
    status: str
    query: str
    entity_name: str | None = None
    steps_completed: List[str]
    report_html: str | None = None
    state_data: dict | None = None
    created_at: str | None = None
    findings: List[FindingOut] = []
    documents: List[DocumentOut] = []
    execution_log: List[ExecutionLogEntry] = []

    model_config = {"from_attributes": True}


class WorkflowListItem(BaseModel):
    id: str
    status: str
    query: str
    entity_name: str | None = None
    period_labels: List[str] = []
    steps_completed: List[str] = []
    findings_count: int = 0
    created_at: str | None = None


class WorkflowPreviewResponse(BaseModel):
    entity_name: str
    periods: Dict[str, Any]
    ready: bool
    hint_financial_docs: Optional[List[str]] = None


@router.get("/", response_model=List[WorkflowListItem])
async def api_list_workflows(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List workflows owned by the current user, ordered most recent first."""
    from app.models.finding import Finding
    from sqlalchemy import func

    wf_res = await db.execute(
        select(Workflow)
        .where(Workflow.user_id == user_id)
        .order_by(Workflow.created_at.desc())
        .limit(50)
    )
    workflows = wf_res.scalars().all()
    if not workflows:
        return []

    wf_ids = [w.id for w in workflows]
    steps_res = await db.execute(
        select(WorkflowStep).where(WorkflowStep.workflow_id.in_(wf_ids))
    )
    steps_by_wf: Dict[str, List[str]] = {}
    for st in steps_res.scalars().all():
        steps_by_wf.setdefault(st.workflow_id, []).append(st.step_name)

    findings_counts_res = await db.execute(
        select(Finding.workflow_id, func.count(Finding.id))
        .where(Finding.workflow_id.in_(wf_ids))
        .group_by(Finding.workflow_id)
    )
    findings_count_map = {row[0]: int(row[1]) for row in findings_counts_res.all()}

    items: List[WorkflowListItem] = []
    for w in workflows:
        state = w.state_data or {}
        items.append(WorkflowListItem(
            id=w.id,
            status=w.status,
            query=w.query,
            entity_name=state.get("entity_name"),
            period_labels=list(state.get("period_labels") or []),
            steps_completed=steps_by_wf.get(w.id, list(state.get("steps_completed") or [])),
            findings_count=findings_count_map.get(w.id, 0),
            created_at=w.created_at.isoformat() if w.created_at else None,
        ))
    return items


@router.get("/preview", response_model=WorkflowPreviewResponse)
async def api_preview_workflow(
    document_ids: List[str] = Query(...),
    period_labels: Optional[List[str]] = Query(default=None),
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Preview extracted financial data for selected documents before starting workflow.

    When selected documents have no financial records, searches all user-owned documents
    with the same entity to show what data is available and hints which docs to add.
    """
    doc_ids = []
    for item in document_ids:
        for sub in item.split(","):
            if sub.strip():
                doc_ids.append(sub.strip())

    if not doc_ids:
        raise HTTPException(status_code=400, detail="At least one document_id is required")

    # 1. Load documents and verify ownership
    docs_result = await db.execute(select(Document).where(Document.id.in_(doc_ids)))
    documents = docs_result.scalars().all()
    found_ids = {doc.id for doc in documents}
    missing_ids = set(doc_ids) - found_ids
    if missing_ids:
        raise HTTPException(status_code=404, detail=f"Documents not found: {list(missing_ids)}")

    for doc in documents:
        if doc.owner_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Unauthorized access to document: {doc.id}"
            )

    # 2. Determine canonical entity from selected documents using a single batched count query
    cnt_res = await db.execute(
        select(FinancialDataRecord.document_id, func.count(FinancialDataRecord.id))
        .where(FinancialDataRecord.document_id.in_(doc_ids))
        .group_by(FinancialDataRecord.document_id)
    )
    doc_record_counts: Dict[str, int] = {row[0]: row[1] for row in cnt_res.all()}

    def _entity_quality(doc) -> float:
        return _score_doc_entity_quality(doc, doc_record_counts.get(doc.id, 0))

    ranked_docs = sorted(documents, key=_entity_quality, reverse=True)
    valid_entities = [
        d.entity_name for d in ranked_docs
        if d.entity_name and d.entity_name not in ("Unknown Entity", "")
        and _entity_quality(d) >= 1.0  # only use high-trust entity names
    ]
    # Fallback: take the highest-quality entity even if it's filename-derived
    if not valid_entities:
        valid_entities = [
            d.entity_name for d in ranked_docs
            if d.entity_name and d.entity_name != "Unknown Entity"
        ]
    canonical_entity = valid_entities[0] if valid_entities else "Unknown Entity"

    # 3. Determine periods — prefer explicit param, then DB, then doc metadata
    periods_to_query: List[str] = []
    if period_labels:
        for item in period_labels:
            for sub in item.split(","):
                if sub.strip():
                    periods_to_query.append(sub.strip())

    if not periods_to_query:
        distinct_periods_res = await db.execute(
            select(FinancialDataRecord.period_label)
            .where(FinancialDataRecord.document_id.in_(doc_ids))
            .distinct()
        )
        periods_to_query = [p for p in distinct_periods_res.scalars().all() if p]

    if not periods_to_query:
        doc_periods = [
            d.reporting_period for d in documents
            if d.reporting_period and d.reporting_period not in ("Unknown Period", None)
        ]
        periods_to_query = sorted(set(doc_periods)) if doc_periods else []

    # 4. Fetch financial data records for selected docs
    periods_data: Dict[str, Any] = {}
    total_records = 0

    for period in periods_to_query:
        recs_result = await db.execute(
            select(FinancialDataRecord).where(
                FinancialDataRecord.document_id.in_(doc_ids),
                FinancialDataRecord.period_label == period
            )
        )
        records = recs_result.scalars().all()
        fields_dict = {r.field_name: float(r.value) for r in records}
        periods_data[period] = {
            "record_count": len(records),
            "fields": fields_dict
        }
        total_records += len(records)

    # 5. Fallback: if selected docs have no records, scan ALL user docs for same entity
    #    and return hints so the user knows which financial docs to also select.
    hint_financial_docs: List[str] = []
    if total_records == 0 and canonical_entity and canonical_entity != "Unknown Entity":
        norm_entity = normalize_entity_name(canonical_entity)
        all_docs_res = await db.execute(
            select(Document).where(Document.owner_id == user_id)
        )
        all_docs = all_docs_res.scalars().all()

        for other_doc in all_docs:
            if other_doc.id in found_ids:
                continue
            other_norm = normalize_entity_name(other_doc.entity_name or "")
            if not other_norm or not norm_entity:
                continue
            if not (other_norm == norm_entity or other_norm in norm_entity or norm_entity in other_norm):
                continue

            # Check if this doc has financial records
            check_res = await db.execute(
                select(FinancialDataRecord.id)
                .where(FinancialDataRecord.document_id == other_doc.id)
                .limit(1)
            )
            if not check_res.scalar_one_or_none():
                continue

            hint_financial_docs.append(other_doc.original_filename)

            # Pull its data for the requested periods to show preview
            check_periods = periods_to_query or (
                [other_doc.reporting_period] if other_doc.reporting_period else []
            )
            for period in check_periods:
                if not period:
                    continue
                hint_recs_res = await db.execute(
                    select(FinancialDataRecord).where(
                        FinancialDataRecord.document_id == other_doc.id,
                        FinancialDataRecord.period_label == period
                    )
                )
                hint_recs = hint_recs_res.scalars().all()
                if not hint_recs:
                    continue
                existing = periods_data.get(period, {"record_count": 0, "fields": {}})
                for r in hint_recs:
                    existing["fields"][r.field_name] = float(r.value)
                existing["record_count"] = len(hint_recs)
                existing["hint_only"] = True  # flag so UI can show greyed state
                periods_data[period] = existing

    return WorkflowPreviewResponse(
        entity_name=canonical_entity,
        periods=periods_data,
        ready=total_records > 0,
        hint_financial_docs=hint_financial_docs if hint_financial_docs else None
    )


@router.post("/start", response_model=WorkflowResponse)
async def api_start_workflow(
    request: WorkflowStartRequest,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Start a new financial analysis workflow with tenant isolation and entity derivation."""
    if not request.document_ids:
        raise HTTPException(status_code=400, detail="At least one document_id is required")

    # 1. Load all request.document_ids
    docs_result = await db.execute(
        select(Document).where(Document.id.in_(request.document_ids))
    )
    documents = docs_result.scalars().all()
    found_ids = {doc.id for doc in documents}
    missing_ids = set(request.document_ids) - found_ids
    if missing_ids:
        raise HTTPException(status_code=404, detail=f"Documents not found: {list(missing_ids)}")

    # 2 & 3. Verify every selected document belongs to the authenticated user -> HTTP 403
    for doc in documents:
        if doc.owner_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Unauthorized access to document {doc.id}"
            )

    # 4. Read entity_name from selected Document records, weighted by record count (single batched query)
    cnt_res = await db.execute(
        select(FinancialDataRecord.document_id, func.count(FinancialDataRecord.id))
        .where(FinancialDataRecord.document_id.in_(request.document_ids))
        .group_by(FinancialDataRecord.document_id)
    )
    wf_doc_record_counts: Dict[str, int] = {row[0]: row[1] for row in cnt_res.all()}

    def _wf_entity_quality(doc) -> float:
        return _score_doc_entity_quality(doc, wf_doc_record_counts.get(doc.id, 0))

    ranked_wf_docs = sorted(documents, key=_wf_entity_quality, reverse=True)
    high_trust_entities = [
        d.entity_name for d in ranked_wf_docs
        if d.entity_name and d.entity_name not in ("Unknown Entity", "")
        and _wf_entity_quality(d) >= 1.0
    ]
    all_doc_entities = [
        d.entity_name for d in ranked_wf_docs
        if d.entity_name and d.entity_name not in ("Unknown Entity", "")
    ]
    best_doc_entity = (high_trust_entities or all_doc_entities or [None])[0]

    # 5. Derive canonical entity: prefer user-supplied request.entity_name if provided and reasonable,
    #    otherwise use best detected entity from documents.
    if request.entity_name and request.entity_name.strip():
        # User explicitly typed an entity name — always respect it
        canonical_entity = request.entity_name.strip()
    elif best_doc_entity:
        canonical_entity = best_doc_entity
    else:
        canonical_entity = "Unknown Entity"

    # Log if auto-detected entity was overridden
    if best_doc_entity and request.entity_name and normalize_entity_name(request.entity_name) != normalize_entity_name(best_doc_entity):
        logger.info(f"User entity '{request.entity_name}' accepted; doc-detected was '{best_doc_entity}'")

    normalized_doc_entities = {normalize_entity_name(e) for e in all_doc_entities if normalize_entity_name(e)}

    # 2. Load FinancialDataRecord for selected docs & requested periods (case-insensitive + FY normalization)
    def _norm_period(p: str) -> str:
        s = (p or "").strip().lower()
        return s[2:] if s.startswith("fy") and s[2:].isdigit() else s

    req_period_norms = {_norm_period(p) for p in request.period_labels if p and p.strip()}
    all_doc_recs_res = await db.execute(
        select(FinancialDataRecord).where(FinancialDataRecord.document_id.in_(request.document_ids))
    )
    all_doc_records = all_doc_recs_res.scalars().all()

    matched_records = [
        r for r in all_doc_records
        if not req_period_norms or _norm_period(r.period_label) in req_period_norms
    ]
    # Fallback 1: if user entered a different period string than detected (e.g. "Unknown Period"), use the doc's actual extracted records
    if not matched_records and all_doc_records:
        matched_records = all_doc_records

    # Fallback 2: if selected doc is a narrative/policy file with 0 numeric records, pull same-entity financial records for this user
    if not matched_records and normalized_doc_entities:
        user_docs_res = await db.execute(
            select(Document).where(Document.owner_id == user_id, Document.id.notin_(request.document_ids))
        )
        same_entity_doc_ids = [
            d.id for d in user_docs_res.scalars().all()
            if d.entity_name and normalize_entity_name(d.entity_name) in normalized_doc_entities
        ]
        if same_entity_doc_ids:
            ent_recs_res = await db.execute(
                select(FinancialDataRecord).where(FinancialDataRecord.document_id.in_(same_entity_doc_ids))
            )
            ent_records = ent_recs_res.scalars().all()
            matched_records = [
                r for r in ent_records
                if not req_period_norms or _norm_period(r.period_label) in req_period_norms
            ] or ent_records

    target_period = request.period_labels[0] if request.period_labels else "FY2024"
    financial_data: Dict[str, List[dict]] = {period: [] for period in request.period_labels}
    for r in matched_records:
        bucket = r.period_label if r.period_label in financial_data else target_period
        financial_data.setdefault(bucket, []).append(
            {
                "document_id": str(r.document_id),
                "entity_name": r.entity_name,
                "period_label": r.period_label,
                "field_name": r.field_name,
                "value": float(r.value) if r.value is not None else None,
                "unit": r.unit,
                "extraction_method": r.extraction_method,
                "confidence": float(r.confidence or 1.0),
                "source_page": r.source_page,
                "source_sheet": r.source_sheet,
                "source_row": r.source_row,
            }
        )

    # 3. Recover extracted metrics from DocumentChunk text if previously uploaded without records,
    #    and only block when documents have neither financial records nor processed chunks.
    total_records = sum(len(records) for records in financial_data.values())
    if total_records == 0:
        from app.models.document import DocumentChunk
        chunk_res = await db.execute(
            select(DocumentChunk)
            .where(DocumentChunk.document_id.in_(request.document_ids))
            .order_by(DocumentChunk.chunk_index.asc())
        )
        chunks_for_docs = chunk_res.scalars().all()
        if not chunks_for_docs:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No extracted financial metrics or document chunks were found for the selected documents. Verify that document processing completed successfully."
            )

        from app.extraction.normalizer import FinancialDataNormalizer
        normalizer = FinancialDataNormalizer()
        joined_text = "\n".join(c.content or "" for c in chunks_for_docs[:25])
        recovered = await normalizer.extract_from_text(
            text_content=joined_text,
            document_id=request.document_ids[0],
            entity_name=canonical_entity,
            period_label=target_period,
        )
        for rec in recovered:
            financial_data.setdefault(target_period, []).append(
                {
                    "document_id": str(rec.document_id),
                    "entity_name": rec.entity_name,
                    "period_label": target_period,
                    "field_name": rec.field_name,
                    "value": float(rec.value),
                    "unit": rec.unit,
                    "extraction_method": rec.extraction_method,
                    "confidence": float(rec.confidence or 0.9),
                    "source_page": rec.source_page,
                    "source_sheet": rec.source_sheet,
                    "source_row": rec.source_row,
                }
            )

    effective_periods = [p for p, recs in financial_data.items() if recs] or list(request.period_labels)

    try:
        from app.workflows.financial_workflow import start_workflow

        # Run the LangGraph workflow using the canonical entity
        result = await start_workflow(
            query=request.query,
            entity_name=canonical_entity,
            period_labels=effective_periods,
            document_ids=request.document_ids,
            financial_data=financial_data,
            user_id=user_id,
        )

        # Persist the workflow to the DB
        workflow = Workflow(
            id=result["workflow_id"],
            user_id=user_id,
            query=request.query,
            status=result["status"],
            state_data=jsonable_encoder(result)
        )
        db.add(workflow)

        # Add steps
        for step_name in result.get("steps_completed", []):
            db.add(WorkflowStep(workflow_id=workflow.id, step_name=step_name))

        # Add findings
        from app.models.finding import Finding
        from app.models.approval import Approval

        for f in result.get("verified_findings", []):
            finding = Finding(
                id=f["finding_id"],
                workflow_id=workflow.id,
                agent_name=f["agent_name"],
                finding_type=f["finding_type"],
                severity=f["severity"],
                claim_text=f["claim_text"],
                details=f.get("details"),
                groundedness_status=f.get("groundedness_status"),
                confidence_score=f.get("confidence"),
                supporting_evidence=f.get("supporting_evidence"),
                requires_human_review=f.get("requires_human_review", False),
            )
            db.add(finding)

        # Add pending approvals
        for p in result.get("pending_approvals", []):
            approval = Approval(
                id=p["approval_id"],
                finding_id=p["finding_id"],
                workflow_id=workflow.id,
                status=p["status"],
            )
            db.add(approval)

        if workflow.status == "completed":
            from app.models.report import Report
            db.add(Report(workflow_id=workflow.id, status="completed"))

        # Capture response values before commit to avoid MissingGreenlet on expired attributes
        wf_id = result["workflow_id"]
        wf_status = result["status"]
        wf_query = request.query
        wf_entity = result.get("entity_name") or canonical_entity
        wf_steps = result.get("steps_completed", [])
        wf_report_html = result.get("report_html")
        wf_state_data = jsonable_encoder(result)

        await db.commit()

        return WorkflowResponse(
            id=wf_id,
            status=wf_status,
            query=wf_query,
            entity_name=wf_entity,
            steps_completed=wf_steps,
            report_html=wf_report_html,
            state_data=wf_state_data
        )

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error starting workflow: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


class ApprovalActionPayload(BaseModel):
    approved: Optional[bool] = None
    feedback: Optional[str] = None
    action: Optional[str] = None


@router.get("/approvals")
async def list_pending_approvals(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Retrieve all findings awaiting human review for user's workflows."""
    from app.models.finding import Finding
    from app.models.approval import Approval
    
    # Query findings that require human review or have a PENDING approval
    stmt = (
        select(Finding, Approval, Workflow)
        .join(Workflow, Finding.workflow_id == Workflow.id)
        .outerjoin(Approval, Finding.id == Approval.finding_id)
        .where(
            Workflow.user_id == user_id,
            (Finding.requires_human_review == True) | (Approval.status == "PENDING")
        )
        .where(
            (Approval.status == "PENDING") | (Approval.id == None)
        )
    )
    result = await db.execute(stmt)
    rows = result.all()
    
    response = []
    for f, a, wf in rows:
        title = (f.details or {}).get("title") if isinstance(f.details, dict) else None
        if not title:
            title = f"{f.agent_name.replace('_', ' ').title()} - {f.finding_type.title()} Finding"
            
        citations = []
        if isinstance(f.supporting_evidence, list):
            for e in f.supporting_evidence:
                if isinstance(e, dict) and ("source" in e or "document_name" in e):
                    citations.append(str(e.get("source") or e.get("document_name")))
                elif isinstance(e, str):
                    citations.append(e)

        state = wf.state_data or {}
        response.append({
            "id": f.id,
            "approval_id": a.id if a else None,
            "workflow_id": f.workflow_id,
            "entity_name": state.get("entity_name"),
            "agent_name": f.agent_name,
            "title": title,
            "description": f.claim_text,
            "severity": f.severity.upper() if f.severity else "MEDIUM",
            "confidence": f.confidence_score or 0.88,
            "citations": citations,
            "created_at": f.created_at.isoformat() if f.created_at else datetime.utcnow().isoformat()
        })
    return response


@router.post("/approvals/{finding_id}")
async def action_pending_approval(
    finding_id: str,
    payload: ApprovalActionPayload,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Approve or reject a finding."""
    from app.models.finding import Finding
    from app.models.approval import Approval
    from datetime import timezone
    
    f_res = await db.execute(
        select(Finding)
        .join(Workflow, Finding.workflow_id == Workflow.id)
        .where(Finding.id == finding_id, Workflow.user_id == user_id)
    )
    finding = f_res.scalar_one_or_none()
    if not finding:
        raise HTTPException(status_code=404, detail="Finding not found")
        
    appr_res = await db.execute(select(Approval).where(Approval.finding_id == finding_id))
    approval = appr_res.scalar_one_or_none()
    
    # Prevent duplicate decisions
    if approval and approval.status in ["APPROVED", "REJECTED", "NEEDS_REVISION"]:
        raise HTTPException(
            status_code=400,
            detail=f"Approval has already been decided with status: {approval.status}"
        )

    if payload.action in ("APPROVED", "REJECTED", "NEEDS_REVISION"):
        action_str = payload.action
    elif payload.approved is not None:
        action_str = "APPROVED" if payload.approved else "REJECTED"
    else:
        raise HTTPException(status_code=400, detail="Either 'approved' or 'action' must be provided")
    now_utc = datetime.now(timezone.utc)
    workflow_id = finding.workflow_id
    
    if approval:
        approval.status = action_str
        approval.reviewer_notes = payload.feedback
        approval.reviewer_id = user_id
        approval.workflow_id = workflow_id
        approval.decided_at = now_utc
    else:
        new_appr = Approval(
            finding_id=finding_id,
            workflow_id=workflow_id,
            reviewer_id=user_id,
            status=action_str,
            reviewer_notes=payload.feedback,
            decided_at=now_utc
        )
        db.add(new_appr)
        
    finding.requires_human_review = False
    await db.commit()

    # Check if all approvals for this workflow are decided — resume via LangGraph checkpointer
    remaining_pending = await db.execute(
        select(Approval)
        .join(Finding, Approval.finding_id == Finding.id)
        .where(Finding.workflow_id == workflow_id)
        .where(Approval.status == "PENDING")
    )
    pending_count = len(remaining_pending.scalars().all())

    if pending_count == 0:
        all_apprs_res = await db.execute(
            select(Approval)
            .join(Finding, Approval.finding_id == Finding.id)
            .where(Finding.workflow_id == workflow_id)
        )
        all_apprs = all_apprs_res.scalars().all()
        decisions = [
            {
                "approval_id": a.id,
                "finding_id": a.finding_id,
                "status": a.status,
                "reviewer_notes": a.reviewer_notes,
                "decided_at": a.decided_at.isoformat() if a.decided_at else None,
            }
            for a in all_apprs
        ]

        from app.workflows.financial_workflow import resume_workflow_with_state_fallback
        from sqlalchemy.orm.attributes import flag_modified

        try:
            wf_res = await db.execute(select(Workflow).where(Workflow.id == workflow_id))
            curr_wf = wf_res.scalar_one_or_none()
            resumed_result = await resume_workflow_with_state_fallback(
                workflow_id=workflow_id,
                user_id=user_id,
                approval_decisions=decisions,
                stored_state_data=(curr_wf.state_data if curr_wf else None),
            )

            if curr_wf:
                curr_wf.status = resumed_result.get("status", "completed")
                curr_wf.state_data = jsonable_encoder(resumed_result)
                flag_modified(curr_wf, "state_data")

                for step_name in resumed_result.get("steps_completed", []):
                    step_check = await db.execute(
                        select(WorkflowStep).where(
                            WorkflowStep.workflow_id == workflow_id,
                            WorkflowStep.step_name == step_name,
                        )
                    )
                    if not step_check.scalar_one_or_none():
                        db.add(WorkflowStep(workflow_id=workflow_id, step_name=step_name))

                from app.models.report import Report
                existing_rpt = await db.execute(select(Report).where(Report.workflow_id == workflow_id))
                if not existing_rpt.scalar_one_or_none():
                    db.add(Report(workflow_id=workflow_id, status="completed"))
                await db.commit()
        except Exception as e:
            logger.error(f"Error resuming workflow {workflow_id}: {e}", exc_info=True)

    return {"status": "ok", "action": action_str}


@router.get("/{workflow_id}", response_model=WorkflowResponse)
async def api_get_workflow(
    workflow_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get the status of a specific workflow."""
    from app.models.finding import Finding

    result = await db.execute(select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user_id))
    workflow = result.scalar_one_or_none()

    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found")

    steps_result = await db.execute(select(WorkflowStep).where(WorkflowStep.workflow_id == workflow_id))
    steps = steps_result.scalars().all()

    # Load findings from DB
    findings_result = await db.execute(select(Finding).where(Finding.workflow_id == workflow_id))
    db_findings = findings_result.scalars().all()
    findings_out = []
    for f in db_findings:
        cites: List[str] = []
        if isinstance(f.supporting_evidence, list):
            for e in f.supporting_evidence:
                if isinstance(e, dict):
                    src = e.get("source") or e.get("document_name")
                    if src:
                        cites.append(str(src))
                elif isinstance(e, str):
                    cites.append(e)
        findings_out.append(
            FindingOut(
                id=f.id,
                title=(
                    (f.details or {}).get("title")
                    if isinstance(f.details, dict) and (f.details or {}).get("title")
                    else (f.claim_text[:80] if f.claim_text else f.finding_type)
                ),
                description=(
                    f.details.get("interpretation") if isinstance(f.details, dict) and f.details.get("interpretation")
                    else f.claim_text or ""
                ),
                severity=f.severity or "low",
                citations=cites,
            )
        )

    # Load documents linked to the workflow via state_data
    state = workflow.state_data or {}
    doc_ids_in_state = state.get("document_ids", [])
    docs_out: List[DocumentOut] = []
    if doc_ids_in_state:
        docs_result = await db.execute(select(Document).where(Document.id.in_(doc_ids_in_state)))
        docs_out = [
            DocumentOut(id=d.id, original_filename=d.original_filename)
            for d in docs_result.scalars().all()
        ]

    # Build execution log from steps_completed
    execution_log: List[ExecutionLogEntry] = []
    created_iso = workflow.created_at.isoformat() if workflow.created_at else datetime.utcnow().isoformat()
    agent_map = {
        "routing": "FinanceManager",
        "retrieval": "DocumentRetriever",
        "financial_analysis": "FinancialAnalyzer",
        "risk_assessment": "RiskAssessor",
        "compliance_check": "ComplianceAgent",
        "groundedness": "GroundednessService",
        "confidence": "ConfidenceScorer",
        "human_approval": "ApprovalGate",
        "report_generation": "ReportAgent",
    }
    step_msg_map = {
        "routing": "Workflow plan generated; specialist agents assigned.",
        "retrieval": "Relevant evidence retrieved from document corpus.",
        "financial_analysis": "Financial ratios and metrics computed.",
        "risk_assessment": "Risk indicators identified and quantified.",
        "compliance_check": "Compliance posture evaluated against regulatory thresholds.",
        "groundedness": "Findings cross-verified against source documents.",
        "confidence": "Confidence scores assigned to all findings.",
        "human_approval": "Human review gate evaluated.",
        "report_generation": "Intelligence report generated.",
    }
    for step in steps:
        execution_log.append(ExecutionLogEntry(
            timestamp=created_iso,
            agent=agent_map.get(step.step_name, step.step_name),
            message=step_msg_map.get(step.step_name, f"{step.step_name} completed."),
        ))

    return WorkflowResponse(
        id=workflow.id,
        status=workflow.status,
        query=workflow.query,
        entity_name=state.get("entity_name"),
        steps_completed=[s.step_name for s in steps],
        report_html=state.get("report_html"),
        state_data=state,
        created_at=created_iso,
        findings=findings_out,
        documents=docs_out,
        execution_log=execution_log,
    )


@router.post("/{workflow_id}/resume", response_model=WorkflowResponse)
async def api_resume_workflow(
    workflow_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Resume an awaiting_approval workflow through its persistent checkpoint."""
    from app.models.approval import Approval
    from app.models.finding import Finding
    from app.workflows.financial_workflow import resume_workflow_with_state_fallback
    from sqlalchemy.orm.attributes import flag_modified

    result = await db.execute(select(Workflow).where(Workflow.id == workflow_id))
    workflow = result.scalar_one_or_none()

    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found")

    if workflow.user_id != user_id:
        raise HTTPException(status_code=403, detail="Unauthorized access to workflow")

    if workflow.status != "awaiting_approval":
        raise HTTPException(
            status_code=400,
            detail=f"Workflow cannot be resumed because its status is '{workflow.status}' (expected 'awaiting_approval')"
        )

    # Check for unresolved pending approvals
    pending_res = await db.execute(
        select(Approval)
        .join(Finding, Approval.finding_id == Finding.id)
        .where(Finding.workflow_id == workflow_id, Approval.status == "PENDING")
    )
    if pending_res.scalars().all():
        raise HTTPException(
            status_code=400,
            detail="Cannot resume workflow: pending approvals must be decided first"
        )

    # Load all decisions
    all_apprs_res = await db.execute(
        select(Approval)
        .join(Finding, Approval.finding_id == Finding.id)
        .where(Finding.workflow_id == workflow_id)
    )
    decisions = [
        {
            "approval_id": a.id,
            "finding_id": a.finding_id,
            "status": a.status,
            "reviewer_notes": a.reviewer_notes,
            "decided_at": a.decided_at.isoformat() if a.decided_at else None,
        }
        for a in all_apprs_res.scalars().all()
    ]

    try:
        resumed_result = await resume_workflow_with_state_fallback(
            workflow_id=workflow_id,
            user_id=user_id,
            approval_decisions=decisions,
            stored_state_data=workflow.state_data,
        )

        workflow.status = resumed_result.get("status", "completed")
        workflow.state_data = jsonable_encoder(resumed_result)
        flag_modified(workflow, "state_data")

        for step_name in resumed_result.get("steps_completed", []):
            step_check = await db.execute(
                select(WorkflowStep).where(
                    WorkflowStep.workflow_id == workflow_id,
                    WorkflowStep.step_name == step_name,
                )
            )
            if not step_check.scalar_one_or_none():
                db.add(WorkflowStep(workflow_id=workflow_id, step_name=step_name))

        from app.models.report import Report
        existing_rpt = await db.execute(select(Report).where(Report.workflow_id == workflow_id))
        if not existing_rpt.scalar_one_or_none():
            db.add(Report(workflow_id=workflow_id, status="completed"))
        await db.commit()
    except Exception as e:
        logger.error(f"Error resuming workflow {workflow_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to resume workflow: {e}")

    return await api_get_workflow(workflow_id=workflow_id, user_id=user_id, db=db)


