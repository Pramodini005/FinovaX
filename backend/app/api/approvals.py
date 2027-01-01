"""Approvals API endpoints — list and act on pending human approvals."""

import logging
from typing import List, Optional
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel

from app.database.connection import get_db
from app.models.approval import Approval
from app.models.finding import Finding
from app.models.workflow import Workflow
from app.core.security import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/approvals", tags=["Approvals"])


class ApprovalActionRequest(BaseModel):
    action: str  # "APPROVED", "REJECTED", "NEEDS_REVISION"
    reviewer_notes: Optional[str] = None


class ApprovalResponse(BaseModel):
    id: str
    finding_id: str
    status: str
    reviewer_notes: str | None
    
    model_config = {"from_attributes": True}


@router.get("/pending", response_model=List[ApprovalResponse])
async def api_get_pending_approvals(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List all pending approvals for the current user's workflows."""
    result = await db.execute(
        select(Approval)
        .join(Finding, Approval.finding_id == Finding.id)
        .join(Workflow, Finding.workflow_id == Workflow.id)
        .where(Approval.status == "PENDING", Workflow.user_id == user_id)
    )
    approvals = result.scalars().all()
    
    return [ApprovalResponse.model_validate(a) for a in approvals]


@router.post("/{approval_id}/action", response_model=ApprovalResponse)
async def api_action_approval(
    approval_id: str,
    request: ApprovalActionRequest,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Approve, reject, or request revision for a finding."""
    
    if request.action not in ["APPROVED", "REJECTED", "NEEDS_REVISION"]:
        raise HTTPException(status_code=400, detail="Invalid action")
        
    from sqlalchemy.orm import joinedload
    result = await db.execute(select(Approval).options(joinedload(Approval.finding)).where(Approval.id == approval_id))
    approval = result.scalar_one_or_none()
    
    if not approval:
        raise HTTPException(status_code=404, detail="Approval not found")

    workflow_res = await db.execute(select(Workflow).where(Workflow.id == approval.finding.workflow_id))
    workflow = workflow_res.scalar_one_or_none()
    if not workflow or workflow.user_id != user_id:
        raise HTTPException(status_code=403, detail="Unauthorized access to approval")
        
    # Prevent duplicate decisions
    if approval.status in ["APPROVED", "REJECTED", "NEEDS_REVISION"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Approval has already been decided with status: {approval.status}"
        )

    # Update DB with decision and reviewer attribution
    now_utc = datetime.now(timezone.utc)
    approval.status = request.action
    approval.reviewer_notes = request.reviewer_notes
    approval.reviewer_id = user_id
    approval.workflow_id = workflow.id
    approval.decided_at = now_utc
    if approval.finding is not None:
        approval.finding.requires_human_review = False

    # Persist decision to DB first before resuming
    await db.commit()
    await db.refresh(approval)

    # Check if all approvals for this workflow are now resolved
    workflow_id = approval.finding.workflow_id
    remaining_pending = await db.execute(
        select(Approval)
        .join(Finding, Approval.finding_id == Finding.id)
        .where(Finding.workflow_id == workflow_id)
        .where(Approval.status == "PENDING")
    )
    pending_count = len(remaining_pending.scalars().all())

    if pending_count == 0:
        # All approvals for this workflow are decided — resume via LangGraph checkpointer!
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
        from app.models.workflow import WorkflowStep
        from fastapi.encoders import jsonable_encoder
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

                # Add new completed steps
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

    await db.refresh(approval)
    return ApprovalResponse.model_validate(approval)
