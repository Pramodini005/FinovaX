"""Reports API endpoints — view and download generated reports."""

import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel

from app.database.connection import get_db
from app.models.report import Report
from app.models.workflow import Workflow
from app.core.security import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/reports", tags=["Reports"])


class ReportResponse(BaseModel):
    id: str
    workflow_id: str
    status: str
    created_at: str | None = None
    entity_name: str | None = None
    period_label: str | None = None
    
    model_config = {"from_attributes": True}


@router.get("/", response_model=List[ReportResponse])
async def api_list_reports(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """List all reports for the current user with entity, period, and creation date."""
    result = await db.execute(
        select(Report, Workflow)
        .join(Workflow, Report.workflow_id == Workflow.id)
        .where(Workflow.user_id == user_id)
        .order_by(Report.created_at.desc())
    )
    rows = result.all()
    
    reports_out = []
    for report, workflow in rows:
        state_data = workflow.state_data or {}
        entity = state_data.get("entity_name")
        periods = state_data.get("period_labels") or []
        period = periods[0] if periods else None
        created_str = report.created_at.isoformat() if report.created_at else None
        
        reports_out.append(
            ReportResponse(
                id=report.id,
                workflow_id=report.workflow_id,
                status=report.status,
                created_at=created_str,
                entity_name=entity,
                period_label=period,
            )
        )
    return reports_out


@router.get("/{workflow_id}/html", response_class=HTMLResponse)
async def api_get_report_html(
    workflow_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get the HTML report for a workflow."""
    result = await db.execute(select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user_id))
    workflow = result.scalar_one_or_none()
    
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found")
        
    html = workflow.state_data.get("report_html") if workflow.state_data else None
    if not html:
        raise HTTPException(status_code=404, detail="Report not yet generated")
        
    return HTMLResponse(content=html)


@router.get("/{workflow_id}/download")
async def api_download_report(
    workflow_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Download the report as a standalone HTML file attachment."""
    result = await db.execute(select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user_id))
    workflow = result.scalar_one_or_none()
    
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found")
        
    html = workflow.state_data.get("report_html") if workflow.state_data else None
    if not html:
        raise HTTPException(status_code=404, detail="Report not yet generated")
        
    entity = (workflow.state_data or {}).get("entity_name", "Report")
    clean_entity = "".join(c for c in entity if c.isalnum() or c in ("-", "_")).strip() or "Report"
    periods = (workflow.state_data or {}).get("period_labels") or ["Latest"]
    period = periods[0] if periods else "Latest"
    clean_period = "".join(c for c in period if c.isalnum() or c in ("-", "_")).strip() or "Period"
    
    filename = f"FinovaX_Report_{clean_entity}_{clean_period}.html"
    from fastapi import Response
    return Response(
        content=html,
        media_type="text/html; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )


@router.get("/{workflow_id}/pdf")
async def api_download_workflow_pdf(
    workflow_id: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Generate and download a branded Executive PDF Report for a completed workflow."""
    from fastapi import Response
    from app.services.pdf_generator import generate_workflow_pdf

    result = await db.execute(select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user_id))
    workflow = result.scalar_one_or_none()

    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found")

    state = workflow.state_data or {}
    if not state:
        raise HTTPException(status_code=400, detail="Workflow analysis data is not available yet")

    wf_payload = {
        "id": workflow.id,
        "query": workflow.query,
        "entity_name": state.get("entity_name") or "Corporate Entity",
        "state_data": state,
    }

    pdf_bytes = generate_workflow_pdf(wf_payload)

    entity = state.get("entity_name", "Report")
    clean_entity = "".join(c for c in entity if c.isalnum() or c in ("-", "_")).strip() or "Report"
    filename = f"FinovaX_Executive_Report_{clean_entity}_{workflow.id[:8]}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )

