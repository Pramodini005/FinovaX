"""Analytics API endpoints — system usage and metrics."""

import logging

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.database.connection import get_db
from app.models.workflow import Workflow
from app.models.document import Document
from app.models.finding import Finding
from app.models.financial_data import FinancialDataRecord
from app.core.security import get_current_user
from app.services.audit_inspector import get_audit_evidence

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/")
async def api_get_analytics(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get high-level analytics for the dashboard."""

    # 1. Total Workflows
    wf_result = await db.execute(select(func.count(Workflow.id)).where(Workflow.user_id == user_id))
    total_workflows = wf_result.scalar() or 0

    # 2. Total Documents
    doc_result = await db.execute(select(func.count(Document.id)).where(Document.owner_id == user_id))
    total_documents = doc_result.scalar() or 0

    # 3. Total Findings
    finding_result = await db.execute(
        select(func.count(Finding.id))
        .join(Workflow)
        .where(Workflow.user_id == user_id)
    )
    total_findings = finding_result.scalar() or 0

    # 4. Pending Approvals
    from app.models.approval import Approval
    pending_result = await db.execute(
        select(func.count(Approval.id))
        .join(Finding, Approval.finding_id == Finding.id)
        .join(Workflow, Finding.workflow_id == Workflow.id)
        .where(Workflow.user_id == user_id, Approval.status == "PENDING")
    )
    pending_approvals = pending_result.scalar() or 0

    return {
        "total_workflows": total_workflows,
        "total_documents": total_documents,
        "total_findings": total_findings,
        "pending_approvals": pending_approvals,
        "status": "active"
    }


@router.get("/entities")
async def api_get_entities(
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get list of distinct company/entity names with extracted financial data."""
    result = await db.execute(
        select(FinancialDataRecord.entity_name)
        .distinct()
        .where(FinancialDataRecord.entity_name.isnot(None))
        .order_by(FinancialDataRecord.entity_name.asc())
    )
    entities = [row[0] for row in result.all() if row[0] and row[0].strip()]
    return entities


@router.get("/historical")
async def api_get_historical_analytics(
    entity_name: str | None = None,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get aggregated historical data for the overview page based on actual extracted data."""
    target_entity = entity_name
    if not target_entity:
        check_meridian = await db.execute(
            select(FinancialDataRecord.id)
            .where(FinancialDataRecord.entity_name == "Meridian Technologies")
            .limit(1)
        )
        if check_meridian.scalar():
            target_entity = "Meridian Technologies"
        else:
            first_entity = await db.execute(
                select(FinancialDataRecord.entity_name)
                .where(FinancialDataRecord.entity_name.isnot(None))
                .limit(1)
            )
            target_entity = first_entity.scalar() or "Meridian Technologies"

    result = await db.execute(
        select(FinancialDataRecord)
        .where(FinancialDataRecord.entity_name == target_entity)
        .order_by(FinancialDataRecord.period_label.asc())
    )
    records = result.scalars().all()

    periods: dict = {}
    for r in records:
        if r.period_label not in periods:
            periods[r.period_label] = {}
        periods[r.period_label][r.field_name] = float(r.value)

    output = []
    for period, data in periods.items():
        rev = data.get("revenue", 0)
        exp = data.get("operating_expenses", 0)
        prof = data.get("net_income", 0)
        assets = data.get("total_assets", 0)
        liab = data.get("total_liabilities", 0)
        equity = data.get("total_equity", 0)
        debt = data.get("total_debt", 0)
        gross = data.get("gross_profit", 0)
        op_prof = data.get("operating_profit", 0)
        cash = data.get("cash_and_equivalents", 0)

        profit_margin = round((prof / rev * 100), 1) if rev > 0 else 0
        debt_to_equity = round((debt / equity), 2) if equity > 0 else 0

        output.append({
            "period": period,
            "revenue": rev,
            "expenses": exp,
            "profit": prof,
            "gross_profit": gross,
            "operating_profit": op_prof,
            "total_assets": assets,
            "total_liabilities": liab,
            "total_equity": equity,
            "total_debt": debt,
            "cash": cash,
            "profit_margin": profit_margin,
            "debt_to_equity": debt_to_equity,
            "entity_name": target_entity,
        })

    # Sort chronologically (e.g. FY2021 < FY2022)
    output.sort(key=lambda x: x["period"])
    return output


@router.get("/export-pdf")
async def api_export_executive_pdf(
    entity_name: str | None = None,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Generate and download a branded Executive PDF Dossier for an entity."""
    historical_periods = await api_get_historical_analytics(
        entity_name=entity_name,
        user_id=user_id,
        db=db,
    )
    target_entity = entity_name or (historical_periods[0]["entity_name"] if historical_periods else "Corporate Entity")
    from app.services.pdf_generator import generate_executive_dossier_pdf
    pdf_bytes = generate_executive_dossier_pdf(target_entity, historical_periods)

    clean_name = "".join(c for c in target_entity if c.isalnum() or c in ("-", "_")).strip() or "Entity"
    filename = f"FinovaX_Executive_Dossier_{clean_name}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )


@router.get("/evidence")
async def api_get_audit_evidence(
    entity_name: str,
    period: str,
    metric: str,
    user_id: str = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Retrieve verified audit evidence, exact source document snippet, and extraction confidence."""
    return await get_audit_evidence(
        entity_name=entity_name,
        period=period,
        metric=metric,
        db=db
    )


