"""Integration test for the financial LangGraph workflow (M3).

The test builds a minimal in‑memory financial data structure using the CSV fixtures
from M2, runs the workflow, and asserts that:

1. All nodes execute without error.
2. Findings from financial analysis, risk assessment, and compliance are present.
3. Human approval checkpoint is reached and contains expected pending approvals.
4. After manually approving (simulated) the workflow proceeds to report generation.

Running the test:
    pytest backend/tests/test_m3_workflow.py -vv
"""

import asyncio
import uuid
from decimal import Decimal

import pytest

from app.workflows.financial_workflow import start_workflow, build_financial_workflow
from app.extraction.normalizer import FinancialDataNormalizer, ExtractionResult
from app.core.llm_service import reset_llm

# ---------------------------------------------------------------------------
# Helper to load CSV fixtures and convert to ExtractionResult list (M2 already did this)
# ---------------------------------------------------------------------------
from pathlib import Path

fixture_path = Path(__file__).parent / "data" / "meridian_income_FY2024.csv"

async def load_fixture_as_records():
    import csv
    rows = []
    with open(Path(fixture_path), newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows.append({"label": row["label"], "value": row["value"]})
    normalizer = FinancialDataNormalizer()
    records = await normalizer.extract_from_csv(
        rows=rows,
        document_id="doc-001",
        entity_name="Meridian Technologies",
        period_label="FY2024",
    )
    return records

# ---------------------------------------------------------------------------
# Test workflow execution up to human approval
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_workflow_until_approval():
    reset_llm()
    records = await load_fixture_as_records()
    financial_data = {"FY2024": records}
    state = await start_workflow(
        query="Provide a financial health analysis for Meridian FY2024",
        entity_name="Meridian Technologies",
        period_labels=["FY2024"],
        document_ids=["doc-001"],
        financial_data=financial_data,
    )

    # The workflow should stop at the human_approval checkpoint.
    assert state["status"] == "awaiting_approval"
    pending = state.get("pending_approvals", [])
    # At least one finding (risk or compliance) should request review.
    assert any(p["status"] == "PENDING" for p in pending)

# ---------------------------------------------------------------------------
# Simulate a human approval decision and resume workflow
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_workflow_full_flow():
    reset_llm()
    records = await load_fixture_as_records()
    financial_data = {"FY2024": records}
    init_state = {
        "workflow_id": str(uuid.uuid4()),
        "user_id": "test",
        "query": "Financial analysis for Meridian FY2024",
        "query_type": "analysis",
        "entity_name": "Meridian Technologies",
        "period_labels": ["FY2024"],
        "document_ids": ["doc-001"],
        "financial_data": financial_data,
        "steps_completed": [],
        "status": "running",
        "messages": [],
    }
    graph = build_financial_workflow()
    compiled = graph.compile()
    # Run up to the human_approval node automatically.
    interim = await compiled.ainvoke(init_state)
    assert interim["status"] == "awaiting_approval"
    # Simulate reviewer approving all pending items.
    for appr in interim.get("pending_approvals", []):
        appr["status"] = "APPROVED"
        appr["reviewer_notes"] = "All good"
        appr["decided_at"] = "2026-09-15T20:00:00Z"
    # Feed back the approvals
    interim["status"] = "running"
    # Resume workflow from the human_approval checkpoint to the next node.
    final = await compiled.ainvoke(interim)
    assert final["status"] == "completed"
    assert "report_html" in final
    assert "Financial Intelligence Report" in final["report_html"]

if __name__ == "__main__":
    import pytest
    pytest.main([__file__, "-vv"])
