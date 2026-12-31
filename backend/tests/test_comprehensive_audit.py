"""Comprehensive backend audit & end-to-end integration test suite.

Exercises real FastAPI routes (via ASGI), real async SQLite persistence, real parsers
(PDF, DOCX, XLSX, CSV, TXT), real embeddings + Ephemeral ChromaDB, deterministic
ratio/YoY calculations, confidence scoring, LangGraph multi-agent + HITL checkpoints,
cross-tenant isolation, token revocation on logout, and HTML/PDF report generation
in completely isolated temporary storage so production databases are untouched.
"""

from __future__ import annotations

import io
import os
import time
import uuid
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock, patch

import chromadb
import openpyxl
import pymupdf
import pytest
from docx import Document as DocxDocument
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.agents.report_agent import ReportGenerationAgent
from app.analysis.ratios import FinancialRatioCalculator, YoYTrendAnalyzer
from app.core.security import create_access_token, hash_password
from app.database.base import Base
from app.database.connection import get_db
from app.extraction.value_parser import detect_unit_from_header, parse_numeric_value
from app.main import app
from app.models.document import Document, DocumentChunk
from app.models.financial_data import FinancialDataRecord
from app.models.user import User
from app.rag import vector_store
from app.services.confidence import calculate_confidence
from app.workflows import checkpointer as cp_mod


# ---------------------------------------------------------------------------
# Isolated Environment Fixture (Temp SQLite + Ephemeral Chroma + Temp Uploads)
# ---------------------------------------------------------------------------

@pytest.fixture
async def audit_env(tmp_path: Path, monkeypatch):
    """Spin up an isolated DB, ChromaDB, upload dir, and LangGraph checkpointer."""
    db_file = tmp_path / "audit_test.db"
    cp_file = tmp_path / "audit_checkpoints.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file}", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def override_get_db():
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db

    # Isolated ChromaDB
    chroma_client = chromadb.EphemeralClient()
    col_name = f"audit_col_{uuid.uuid4().hex[:10]}"
    collection = chroma_client.get_or_create_collection(
        name=col_name, metadata={"hnsw:space": "cosine"}
    )
    monkeypatch.setattr(vector_store, "get_chromadb_client", lambda: chroma_client)
    monkeypatch.setattr(vector_store, "get_collection", lambda: collection)
    monkeypatch.setattr(vector_store, "_client", chroma_client)
    monkeypatch.setattr(vector_store, "_collection", collection)

    # Isolated upload directory
    from app.core.config import settings
    from app.ingestion import processor as proc_mod
    monkeypatch.setattr(proc_mod, "UPLOAD_DIR", upload_dir)
    monkeypatch.setattr(settings, "debug", True)

    # Isolated LangGraph SQLite checkpointer
    isolated_cp = cp_mod.SqliteCheckpointSaver(db_path=str(cp_file))
    monkeypatch.setattr(cp_mod, "_checkpointer_instance", isolated_cp, raising=False)
    monkeypatch.setattr(cp_mod, "get_checkpointer", lambda db_path=None: isolated_cp)
    monkeypatch.setattr("app.workflows.financial_workflow.get_checkpointer", lambda: isolated_cp)
    # Prevent slow external gRPC hangs on optional unstructured LLM extraction fallback during isolated tests
    monkeypatch.setattr(
        "app.extraction.normalizer.FinancialDataNormalizer.extract_from_text_llm",
        AsyncMock(return_value=[]),
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield {
            "client": client,
            "session_factory": session_factory,
            "collection": collection,
            "upload_dir": upload_dir,
            "cp": isolated_cp,
            "cp_file": cp_file,
        }

    app.dependency_overrides.clear()
    vector_store.reset_client()
    await engine.dispose()


# ---------------------------------------------------------------------------
# Helpers to generate real valid financial documents in all 5 formats
# ---------------------------------------------------------------------------

def _make_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text(
        (50, 50),
        (
            "Apex Global Corp — FY2024 Audited Financial Statement\n"
            "Reporting Period: FY2024\n"
            "Total Revenue: $500,000,000\n"
            "Cost of Goods Sold: $200,000,000\n"
            "Gross Profit: $300,000,000\n"
            "Operating Profit: $120,000,000\n"
            "Interest Expense: $20,000,000\n"
            "Net Income: $80,000,000\n"
            "Total Current Assets: $150,000,000\n"
            "Inventory: $30,000,000\n"
            "Total Current Liabilities: $100,000,000\n"
            "Total Assets: $600,000,000\n"
            "Total Debt: $180,000,000\n"
            "Total Equity: $320,000,000\n"
            "Risk Disclosure: High exposure to floating-rate debt refinancing in FY2025.\n"
        ),
    )
    out = doc.tobytes()
    doc.close()
    return out


def _make_docx_bytes() -> bytes:
    doc = DocxDocument()
    doc.add_heading("Orion Systems Ltd — FY2024 Summary", level=1)
    doc.add_paragraph("Net Income was $45,000,000 for FY2024.")
    table = doc.add_table(rows=4, cols=2)
    rows = [
        ("Line Item", "Amount"),
        ("Total Revenue", "250,000,000"),
        ("Total Assets", "400,000,000"),
        ("Total Equity", "200,000,000"),
    ]
    for i, (k, v) in enumerate(rows):
        table.rows[i].cells[0].text = k
        table.rows[i].cells[1].text = v
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_xlsx_bytes() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "FY2024 Income Statement"
    ws.append(["Apex Global Corp FY2024 Financial Statement", "Amount (USD)"])
    ws.append(["Total Revenue", 500000000])
    ws.append(["Cost of Goods Sold", 200000000])
    ws.append(["Gross Profit", 300000000])
    ws.append(["Operating Profit", 120000000])
    ws.append(["Interest Expense", 20000000])
    ws.append(["Net Income", 80000000])
    ws2 = wb.create_sheet("FY2024 Balance Sheet")
    ws2.append(["Metric", "Amount (USD)"])
    ws2.append(["Total Current Assets", 150000000])
    ws2.append(["Inventory", 30000000])
    ws2.append(["Total Current Liabilities", 100000000])
    ws2.append(["Total Assets", 600000000])
    ws2.append(["Total Debt", 180000000])
    ws2.append(["Total Equity", 320000000])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_csv_bytes() -> bytes:
    return (
        "label,value,unit\n"
        "Total Revenue,500000000,USD\n"
        "Net Income,80000000,USD\n"
        "Total Assets,600000000,USD\n"
        "Total Equity,320000000,USD\n"
    ).encode("utf-8")


def _make_txt_bytes() -> bytes:
    return (
        "Apex Global Corp Annual Financial Review FY2024\n"
        "Total Revenue: 500M\n"
        "Net Income: 80M\n"
        "Total Liabilities: 280M\n"
        "Major financial risks include foreign currency volatility and tight debt covenants.\n"
    ).encode("utf-8")


# ---------------------------------------------------------------------------
# 1. Value Parser, Ratios & Confidence Unit Verification
# ---------------------------------------------------------------------------

def test_value_parser_compact_units_and_headers():
    assert parse_numeric_value("10M") == (Decimal("10000000"), "M", 1.0)
    assert parse_numeric_value("10m") == (Decimal("10000000"), "m", 1.0)
    assert parse_numeric_value("$2.5B") == (Decimal("2500000000.0"), "B", 1.0)
    assert parse_numeric_value("500K") == (Decimal("500000"), "K", 1.0)
    assert parse_numeric_value("₹ 50 Cr") == (Decimal("500000000"), "Cr", 1.0)
    assert parse_numeric_value("(1,250.50)") == (Decimal("-1250.50"), "", 1.0)
    assert parse_numeric_value("12.5%") == (Decimal("12.5"), "%", 1.0)
    # Footnote markers like "(b)" in a header must NOT be mistaken for Billions
    assert detect_unit_from_header("Total Revenue Note (b)") is None
    assert detect_unit_from_header("Amount (INR in Crores)") == "Crores"


def test_ratios_zero_ebit_negatives_and_yoy_accuracy():
    calc = FinancialRatioCalculator()

    # Regression: operating_profit=0 must NOT fall back to ebit!
    ic_zero = calc.interest_coverage({"operating_profit": Decimal("0"), "ebit": Decimal("999"), "interest_expense": Decimal("50")})
    assert ic_zero.value == Decimal("0")

    # Negative net income + zero division handling
    ratios = calc.calculate_all({
        "revenue": Decimal("1000"),
        "cost_of_goods_sold": Decimal("400"),
        "net_income": Decimal("-50"),
        "total_current_assets": Decimal("300"),
        "inventory": Decimal("100"),
        "total_current_liabilities": Decimal("0"),  # divide by zero
        "total_assets": Decimal("2000"),
        "total_equity": Decimal("1000"),
        "total_debt": Decimal("500"),
    })
    assert ratios["gross_profit_margin"].rounded(2) == Decimal("60.00")
    assert ratios["net_profit_margin"].rounded(2) == Decimal("-5.00")
    assert ratios["return_on_assets"].rounded(2) == Decimal("-2.50")
    assert ratios["return_on_equity"].rounded(2) == Decimal("-5.00")
    assert ratios["debt_to_equity"].rounded(2) == Decimal("0.50")
    assert ratios["asset_turnover"].rounded(2) == Decimal("0.50")
    assert ratios["current_ratio"].value is None
    assert ratios["current_ratio"].error is not None

    # YoY growth math
    yoy = YoYTrendAnalyzer().compare(
        current={"revenue": Decimal("500"), "net_income": Decimal("80")},
        prior={"revenue": Decimal("400"), "net_income": Decimal("100")},
        current_label="FY2024",
        prior_label="FY2023",
    )
    assert yoy["revenue"]["change"] == 100.0
    assert yoy["revenue"]["change_pct"] == 25.0
    assert yoy["revenue"]["direction"] == "up"
    assert yoy["net_income"]["change"] == -20.0
    assert yoy["net_income"]["change_pct"] == -20.0
    assert yoy["net_income"]["direction"] == "down"


def test_confidence_similarity_direction_regression():
    high_sim = calculate_confidence([{
        "finding_type": "risk",
        "confidence": 0.80,
        "groundedness_status": "SUPPORTED",
        "supporting_evidence": [{"retrieval_score": 0.85}],
    }])
    low_sim = calculate_confidence([{
        "finding_type": "risk",
        "confidence": 0.80,
        "groundedness_status": "SUPPORTED",
        "supporting_evidence": [{"retrieval_score": 0.30}],
    }])
    assert high_sim[0]["confidence"] > low_sim[0]["confidence"]
    assert high_sim[0]["confidence"] == 0.95
    assert low_sim[0]["confidence"] == 0.80


def test_report_agent_does_not_fabricate_missing_chart_defaults():
    agent = ReportGenerationAgent()
    html = agent.generate_html_report(
        entity_name="Minimal Corp",
        period_label="FY2024",
        findings=[{
            "finding_type": "analysis",
            "details": {
                "net_profit_margin": {"value": None, "missing": ["net_income"]},
                "debt_to_equity": {"value": None, "missing": ["total_debt"]},
                "current_ratio": {"value": None, "missing": ["total_current_assets"]},
                "asset_turnover": {"value": None, "missing": ["total_assets"]},
            },
        }],
    )
    assert "DuPont 3-Stage ROE Model" not in html
    assert "Institutional Financial Health Hexagon" not in html


# ---------------------------------------------------------------------------
# 2. Auth Revocation, IsActive Enforcement & Password Reset E2E
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_auth_logout_revocation_and_deactivated_user_blocked(audit_env):
    client: AsyncClient = audit_env["client"]
    sf = audit_env["session_factory"]

    # Register & login
    reg = await client.post("/api/auth/register", json={
        "email": "alice@finnovax.test",
        "username": "alice_finnovax",
        "password": "Password123!",
        "full_name": "Alice Auditor",
    })
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Token works before logout
    me_ok = await client.get("/api/auth/me", headers=headers)
    assert me_ok.status_code == 200
    assert me_ok.json()["email"] == "alice@finnovax.test"

    # Logout revokes JTI server-side
    logout_res = await client.post("/api/auth/logout", headers=headers)
    assert logout_res.status_code == 200

    # Revoked token is rejected across ALL routers
    for method, path in [
        ("GET", "/api/auth/me"),
        ("GET", "/api/documents/"),
        ("GET", "/api/chat/conversations"),
        ("GET", "/api/workflows/"),
        ("GET", "/api/approvals/pending"),
    ]:
        resp = await client.request(method, path, headers=headers)
        assert resp.status_code == 401, f"Revoked token was not rejected at {path}"

    # Re-login gives a fresh valid token
    login_res = await client.post("/api/auth/login", json={
        "email": "alice@finnovax.test",
        "password": "Password123!",
    })
    assert login_res.status_code == 200
    fresh_token = login_res.json()["access_token"]
    assert fresh_token != token

    # Forgot password -> verify token -> reset password -> verify old password rejected
    fp = await client.post("/api/auth/forgot-password", json={"email": "alice@finnovax.test"})
    assert fp.status_code == 200
    reset_url = fp.json().get("reset_url") or ""
    assert "token=" in reset_url
    reset_tok = reset_url.split("token=")[-1]
    vr = await client.get(f"/api/auth/verify-reset-token?token={reset_tok}")
    assert vr.status_code == 200 and vr.json()["valid"] is True
    rp = await client.post("/api/auth/reset-password", json={"token": reset_tok, "new_password": "NewPassword456!"})
    assert rp.status_code == 200
    assert (await client.post("/api/auth/login", json={"email": "alice@finnovax.test", "password": "Password123!"})).status_code == 401
    login_new = await client.post("/api/auth/login", json={"email": "alice@finnovax.test", "password": "NewPassword456!"})
    assert login_new.status_code == 200
    fresh_token = login_new.json()["access_token"]

    # Deactivating user immediately blocks active JWT on protected endpoints
    async with sf() as session:
        user_row = (await session.execute(select(User).where(User.email == "alice@finnovax.test"))).scalar_one()
        user_row.is_active = False
        await session.commit()

    deactivated_res = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {fresh_token}"})
    assert deactivated_res.status_code == 401


# ---------------------------------------------------------------------------
# 3. Document Formats, Error Handling, Deletion Cleanup & Tenant Isolation
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_all_five_formats_validation_and_delete_cleanup(audit_env):
    client: AsyncClient = audit_env["client"]
    sf = audit_env["session_factory"]
    collection = audit_env["collection"]
    upload_dir: Path = audit_env["upload_dir"]

    # Register two users
    reg_a = await client.post("/api/auth/register", json={
        "email": "owner_a@finnovax.test", "username": "owner_a", "password": "Password123!",
    })
    reg_b = await client.post("/api/auth/register", json={
        "email": "attacker_b@finnovax.test", "username": "attacker_b", "password": "Password123!",
    })
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

    # Upload all 5 valid document formats
    uploads = [
        ("apex_fy2024.pdf", _make_pdf_bytes(), "application/pdf"),
        ("orion_fy2024.docx", _make_docx_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("apex_fy2024.xlsx", _make_xlsx_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        ("apex_fy2024.csv", _make_csv_bytes(), "text/csv"),
        ("apex_fy2024.txt", _make_txt_bytes(), "text/plain"),
    ]
    doc_ids = []
    for fname, content, mime in uploads:
        res = await client.post(
            "/api/documents/upload",
            headers=headers_a,
            files={"file": (fname, content, mime)},
        )
        assert res.status_code == 201, f"{fname} failed: {res.text}"
        body = res.json()
        assert body["status"] == "completed", f"{fname} status={body['status']} err={body.get('error_message')}"
        assert body["total_chunks"] > 0
        doc_ids.append(body["id"])

    # Invalid uploads rejected (400)
    bad_ext = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    empty_file = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty_file.status_code == 400

    corrupt_pdf = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("fake.pdf", b"NOT_A_REAL_PDF", "application/pdf")},
    )
    assert corrupt_pdf.status_code == 400

    # Tenant isolation: User B cannot view or delete User A's document
    assert (await client.get(f"/api/documents/{doc_ids[0]}", headers=headers_b)).status_code == 404
    assert (await client.delete(f"/api/documents/{doc_ids[0]}", headers=headers_b)).status_code == 404

    # Verify deletion removes DB records, FinancialDataRecord, Chroma chunks, AND disk file
    target_id = doc_ids[0]
    expected_file = upload_dir / target_id / f"{target_id}.pdf"
    assert expected_file.exists()
    assert len(collection.get(where={"document_id": target_id})["ids"]) > 0

    del_res = await client.delete(f"/api/documents/{target_id}", headers=headers_a)
    assert del_res.status_code == 204
    assert not expected_file.exists()
    assert len(collection.get(where={"document_id": target_id})["ids"]) == 0

    async with sf() as session:
        assert (await session.execute(select(Document).where(Document.id == target_id))).scalar_one_or_none() is None
        assert (await session.execute(select(DocumentChunk).where(DocumentChunk.document_id == target_id))).scalars().all() == []
        assert (await session.execute(select(FinancialDataRecord).where(FinancialDataRecord.document_id == target_id))).scalars().all() == []


# ---------------------------------------------------------------------------
# 4. RAG Chatbot Follow-up Context + Citations + End-to-End HITL Workflow + PDF
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_full_e2e_rag_workflow_hitl_approval_rejection_and_reports(audit_env):
    client: AsyncClient = audit_env["client"]

    reg_a = await client.post("/api/auth/register", json={
        "email": "cfo@apex.test", "username": "cfo_apex", "password": "Password123!",
    })
    reg_b = await client.post("/api/auth/register", json={
        "email": "intruder@rival.test", "username": "rival_b", "password": "Password123!",
    })
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

    # Upload XLSX (structured balance sheet + P&L) and TXT (narrative risks)
    up_xlsx = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("apex_fy2024.xlsx", _make_xlsx_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    up_txt = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("apex_risks.txt", _make_txt_bytes(), "text/plain")},
    )
    doc_xlsx_id = up_xlsx.json()["id"]
    doc_txt_id = up_txt.json()["id"]

    # RAG Chatbot with follow-up history verification (mock LLM call only, real ChromaDB + SQLite)
    captured_histories = []

    async def fake_generate_answer(query, evidence_context, system_prompt=None, conversation_history=None):
        captured_histories.append((query, evidence_context, conversation_history))
        return f"Grounded reply referencing evidence for: {query} [1]"

    with patch("app.api.chat.generate_answer", side_effect=fake_generate_answer):
        q1 = await client.post("/api/chat/query", headers=headers_a, json={
            "query": "What is Apex Global Corp total revenue and major financial risks?",
            "document_ids": [doc_xlsx_id, doc_txt_id],
        })
        assert q1.status_code == 200
        q1_data = q1.json()
        assert len(q1_data["citations"]) > 0
        conv_id = q1_data["conversation_id"]

        # Follow-up question preserves history
        q2 = await client.post("/api/chat/query", headers=headers_a, json={
            "query": "What was its net profit?",
            "conversation_id": conv_id,
            "document_ids": [doc_xlsx_id, doc_txt_id],
        })
        assert q2.status_code == 200
        assert len(captured_histories) == 2
        assert captured_histories[1][2] is not None
        assert len(captured_histories[1][2]) >= 2

    # User B cannot read User A's conversation
    assert (await client.get(f"/api/chat/conversations/{conv_id}/messages", headers=headers_b)).status_code == 404

    # Preview workflow readiness
    prev = await client.get(
        f"/api/workflows/preview?document_ids={doc_xlsx_id}",
        headers=headers_a,
    )
    assert prev.status_code == 200
    assert prev.json()["ready"] is True

    # Seed high-leverage scenario to guarantee compliance/risk HITL checkpoint triggers
    # Wait: _make_xlsx_bytes has Equity=320M, Debt=180M, CR=1.50x (no violation), so let's
    # also test a stressed dataset alongside to verify HITL pause -> approve -> report!
    stressed_csv = (
        "label,value,unit\n"
        "Total Revenue,100000000,USD\n"
        "Cost of Goods Sold,60000000,USD\n"
        "Gross Profit,40000000,USD\n"
        "Operating Profit,10000000,USD\n"
        "Interest Expense,20000000,USD\n"
        "Net Income,-12000000,USD\n"
        "Total Current Assets,80000000,USD\n"
        "Inventory,30000000,USD\n"
        "Total Current Liabilities,100000000,USD\n"
        "Total Assets,200000000,USD\n"
        "Total Debt,150000000,USD\n"
        "Total Equity,50000000,USD\n"
    ).encode("utf-8")
    up_stress = await client.post(
        "/api/documents/upload", headers=headers_a,
        files={"file": ("Stressed_Corp_FY2024.csv", stressed_csv, "text/csv")},
    )
    stress_doc_id = up_stress.json()["id"]

    # Patch external LLM calls cleanly for deterministic offline CI/sandbox execution
    with (
        patch("app.agents.finance_manager.FinanceManagerAgent.plan_workflow") as mock_plan,
        patch("app.agents.risk_agent.RiskAssessmentAgent.assess", new_callable=AsyncMock, return_value=[]),
        patch("app.services.groundedness.GroundednessService.verify_findings") as mock_g,
    ):
        from app.agents.finance_manager import WorkflowPlan
        mock_plan.return_value = WorkflowPlan(
            query_type="comprehensive",
            assigned_agents=["financial_analysis", "risk_assessment", "compliance_check"],
            search_queries=["liquidity debt covenant revenue net income"],
            reasoning="Test plan",
        )
        mock_g.side_effect = lambda fs: fs

        start_res = await client.post("/api/workflows/start", headers=headers_a, json={
            "query": "Comprehensive risk and compliance audit for FY2024",
            "entity_name": "Stressed Corp",
            "period_labels": ["FY2024"],
            "document_ids": [stress_doc_id],
        })
        assert start_res.status_code == 200, start_res.text
        wf_id = start_res.json()["id"]
        assert start_res.json()["status"] == "awaiting_approval"

    # Pending approvals listed; User B blocked with 403/404
    pend_flat = await client.get("/api/approvals/pending", headers=headers_a)
    assert pend_flat.status_code == 200
    assert isinstance(pend_flat.json(), list)

    pend = await client.get("/api/workflows/approvals", headers=headers_a)
    assert pend.status_code == 200
    approvals_list = [a for a in pend.json() if a["workflow_id"] == wf_id]
    assert len(approvals_list) > 0
    assert (await client.get(f"/api/workflows/{wf_id}", headers=headers_b)).status_code == 404
    first_appr_id = approvals_list[0]["approval_id"]
    assert (await client.post(
        f"/api/approvals/{first_appr_id}/action",
        headers=headers_b,
        json={"action": "APPROVED"},
    )).status_code == 403

    # Approve all findings via /api/approvals/{approval_id}/action; duplicate must return 400
    dec0 = await client.post(
        f"/api/approvals/{first_appr_id}/action",
        headers=headers_a,
        json={"action": "APPROVED", "reviewer_notes": "Verified against filing"},
    )
    assert dec0.status_code == 200
    dup = await client.post(
        f"/api/approvals/{first_appr_id}/action",
        headers=headers_a,
        json={"action": "REJECTED"},
    )
    assert dup.status_code == 400

    for item in approvals_list[1:]:
        d = await client.post(
            f"/api/approvals/{item['approval_id']}/action",
            headers=headers_a,
            json={"action": "APPROVED", "reviewer_notes": "Approved"},
        )
        assert d.status_code == 200

    # Workflow transitioned automatically to completed and produced downloadable PDF + HTML
    wf_done = await client.get(f"/api/workflows/{wf_id}", headers=headers_a)
    assert wf_done.status_code == 200
    assert wf_done.json()["status"] == "completed"

    reports_list_res = await client.get("/api/reports/", headers=headers_a)
    assert reports_list_res.status_code == 200
    assert any(r["workflow_id"] == wf_id for r in reports_list_res.json())

    html_res = await client.get(f"/api/reports/{wf_id}/html", headers=headers_a)
    assert html_res.status_code == 200
    assert "Stressed Corp" in html_res.text

    dl_res = await client.get(f"/api/reports/{wf_id}/download", headers=headers_a)
    assert dl_res.status_code == 200
    assert "Stressed Corp" in dl_res.text

    pdf_res = await client.get(f"/api/reports/{wf_id}/pdf", headers=headers_a)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")

    # Cross-tenant check on report download & PDF
    assert (await client.get(f"/api/reports/{wf_id}/html", headers=headers_b)).status_code == 404
    assert (await client.get(f"/api/reports/{wf_id}/pdf", headers=headers_b)).status_code == 404

    # Cross-check analytics endpoints match real ratios (no fabricated zeros)
    ents = await client.get("/api/analytics/entities", headers=headers_a)
    assert ents.status_code == 200
    entity_names = ents.json()
    assert len(entity_names) >= 1
    stressed_entity = next((e for e in entity_names if "Stressed" in e), entity_names[-1])

    hist = await client.get(
        f"/api/analytics/historical?entity_name={stressed_entity}",
        headers=headers_a,
    )
    assert hist.status_code == 200
    pts = hist.json()
    assert len(pts) == 1
    assert pts[0]["debt_to_equity"] == pytest.approx(3.0, abs=0.01)
    assert pts[0]["profit_margin"] == pytest.approx(-12.0, abs=0.1)
    # Unextracted cash must stay None rather than fabricated zero
    assert pts[0]["cash"] is None

    dossier_pdf = await client.get(
        f"/api/analytics/export-pdf?entity_name={stressed_entity}",
        headers=headers_a,
    )
    assert dossier_pdf.status_code == 200
    assert dossier_pdf.content.startswith(b"%PDF")

    ev_res = await client.get(
        f"/api/analytics/evidence?entity_name={stressed_entity}&period=FY2024&metric=debt_to_equity",
        headers=headers_a,
    )
    assert ev_res.status_code == 200
    ev_b = await client.get(
        f"/api/analytics/evidence?entity_name={stressed_entity}&period=FY2024&metric=debt_to_equity",
        headers=headers_b,
    )
    assert ev_b.status_code == 200
    assert ev_res.json() != ev_b.json()

    # Rejection path test: start a second workflow and REJECT all findings -> status == "rejected"
    with (
        patch("app.agents.finance_manager.FinanceManagerAgent.plan_workflow") as mock_plan2,
        patch("app.agents.risk_agent.RiskAssessmentAgent.assess", new_callable=AsyncMock, return_value=[]),
        patch("app.services.groundedness.GroundednessService.verify_findings") as mock_g2,
    ):
        from app.agents.finance_manager import WorkflowPlan
        mock_plan2.return_value = WorkflowPlan(
            query_type="compliance",
            assigned_agents=["financial_analysis", "compliance_check"],
            search_queries=["debt covenant"],
            reasoning="Test plan",
        )
        mock_g2.side_effect = lambda fs: fs
        start2 = await client.post("/api/workflows/start", headers=headers_a, json={
            "query": "Second compliance run",
            "entity_name": "Stressed Corp",
            "period_labels": ["FY2024"],
            "document_ids": [stress_doc_id],
        })
        assert start2.status_code == 200, start2.text
        wf2_id = start2.json()["id"]
        assert start2.json()["status"] == "awaiting_approval"

    # Simulate backend checkpointer instance reload (e.g. server restart while awaiting approval)
    reloaded_cp = cp_mod.SqliteCheckpointSaver(db_path=str(audit_env["cp_file"]))
    audit_env["cp"] = reloaded_cp
    with (
        pytest.MonkeyPatch.context() as mp,
    ):
        mp.setattr(cp_mod, "_checkpointer_instance", reloaded_cp, raising=False)
        mp.setattr(cp_mod, "get_checkpointer", lambda db_path=None: reloaded_cp)
        mp.setattr("app.workflows.financial_workflow.get_checkpointer", lambda: reloaded_cp)

        pend2 = await client.get("/api/workflows/approvals", headers=headers_a)
        apprs2 = [a for a in pend2.json() if a["workflow_id"] == wf2_id]
        assert len(apprs2) > 0
        for item in apprs2:
            r = await client.post(
                f"/api/workflows/approvals/{item['id']}",
                headers=headers_a,
                json={"action": "REJECTED", "feedback": "False positive for test"},
            )
            assert r.status_code == 200

    wf2_done = await client.get(f"/api/workflows/{wf2_id}", headers=headers_a)
    assert wf2_done.status_code == 200
    assert wf2_done.json()["status"] == "rejected"
