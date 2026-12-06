# FINOVAX — Current State Audit
*Generated: 2026-09-15*

## Complete Repository Map

```
finnovax/
├── backend/
│   ├── app/
│   │   ├── agents/
│   │   │   └── financial_analysis.py       ← COMPLETE
│   │   ├── analysis/
│   │   │   └── ratios.py                   ← COMPLETE
│   │   ├── api/
│   │   │   ├── auth.py                     ← COMPLETE
│   │   │   ├── chat.py                     ← COMPLETE (basic RAG chat)
│   │   │   └── documents.py                ← COMPLETE
│   │   ├── compliance/                     ← EMPTY (__init__ only)
│   │   ├── core/
│   │   │   ├── config.py                   ← COMPLETE
│   │   │   ├── llm_service.py              ← COMPLETE (Gemini/OpenAI)
│   │   │   └── security.py                 ← COMPLETE (JWT+bcrypt)
│   │   ├── database/
│   │   │   ├── base.py                     ← COMPLETE
│   │   │   └── connection.py               ← COMPLETE
│   │   ├── extraction/
│   │   │   ├── field_mapper.py             ← COMPLETE
│   │   │   ├── normalizer.py               ← COMPLETE
│   │   │   └── value_parser.py             ← COMPLETE
│   │   ├── ingestion/
│   │   │   ├── parsers/                    ← COMPLETE (pdf/docx/xlsx/csv/txt)
│   │   │   ├── chunker.py                  ← COMPLETE
│   │   │   ├── cleaner.py                  ← COMPLETE
│   │   │   ├── processor.py                ← COMPLETE
│   │   │   └── validators.py               ← COMPLETE
│   │   ├── models/
│   │   │   ├── user.py                     ← COMPLETE
│   │   │   ├── document.py                 ← COMPLETE (Document + DocumentChunk)
│   │   │   ├── conversation.py             ← COMPLETE (Conversation + Message)
│   │   │   ├── financial_data.py           ← COMPLETE (FinancialDataRecord)
│   │   │   └── __init__.py                 ← PARTIAL (financial_data not imported)
│   │   ├── observability/                  ← EMPTY (__init__ only)
│   │   ├── rag/
│   │   │   ├── embeddings.py               ← COMPLETE
│   │   │   ├── retriever.py                ← COMPLETE
│   │   │   └── vector_store.py             ← COMPLETE
│   │   ├── reporting/                      ← EMPTY (__init__ only)
│   │   ├── risk/                           ← EMPTY (__init__ only)
│   │   ├── schemas/
│   │   │   ├── auth.py                     ← COMPLETE
│   │   │   └── documents.py                ← COMPLETE (Citation, ChatRequest/Response)
│   │   ├── services/                       ← EMPTY (__init__ only)
│   │   ├── workflows/
│   │   │   ├── state.py                    ← COMPLETE (WorkflowState TypedDict)
│   │   │   └── financial_workflow.py       ← PARTIAL (stub agents, minimal report)
│   │   └── main.py                         ← PARTIAL (missing workflow/approval/report routers)
│   ├── tests/
│   │   ├── data/                           ← 2 CSV fixtures (minimal)
│   │   ├── evaluation/                     ← EMPTY
│   │   ├── load/                           ← EMPTY
│   │   ├── test_m1_integration.py          ← EXISTS (ingestion tests)
│   │   ├── test_m2_integration.py          ← EXISTS (extraction/ratio tests)
│   │   └── test_m3_workflow.py             ← EXISTS (workflow test - uses stubs)
│   └── requirements.txt                    ← COMPLETE (all deps incl. reportlab, langgraph)
├── frontend/
│   └── src/                               ← EMPTY (directory skeleton only, no files)
├── data/
│   ├── sample_documents/                  ← 2 CSV files only (minimal)
│   └── evaluation/                        ← EMPTY
├── docs/
│   ├── requirements.md                    ← JUST CREATED
│   └── architecture.md                    ← JUST CREATED
├── docker-compose.yml                     ← PARTIAL (postgres + chromadb only, no backend/frontend)
├── .env / .env.example                    ← EXISTS
└── .gitignore                             ← EXISTS
```

---

## Requirement-by-Requirement Status

| # | Synopsis Requirement | Existing Implementation | Status | Missing Work |
|---|---|---|---|---|
| 1 | PDF/DOCX/XLSX/CSV/TXT ingestion | `ingestion/parsers/` (all 5 parsers) | ✅ COMPLETE | — |
| 2 | File validation (type, size) | `ingestion/validators.py` | ✅ COMPLETE | — |
| 3 | Text cleaning | `ingestion/cleaner.py` | ✅ COMPLETE | — |
| 4 | Semantic chunking with overlap | `ingestion/chunker.py` | ✅ COMPLETE | — |
| 5 | Embedding generation (SentenceTransformer) | `rag/embeddings.py` | ✅ COMPLETE | — |
| 6 | ChromaDB vector storage | `rag/vector_store.py` | ✅ COMPLETE | — |
| 7 | Source provenance per chunk | `models/document.py` (DocumentChunk) | ✅ COMPLETE | — |
| 8 | RAG retrieval pipeline | `rag/retriever.py` | ✅ COMPLETE | — |
| 9 | Metadata filtering in retrieval | `rag/retriever.py` (`where` filter) | ✅ COMPLETE | — |
| 10 | Financial field extraction | `extraction/field_mapper.py`, `value_parser.py`, `normalizer.py` | ✅ COMPLETE | — |
| 11 | Ratio calculations (deterministic) | `analysis/ratios.py` | ✅ COMPLETE | — |
| 12 | YoY trend analysis | `analysis/ratios.py` (YoYTrendAnalyzer) | ✅ COMPLETE | — |
| 13 | FinancialAnalysisAgent | `agents/financial_analysis.py` | ✅ COMPLETE | — |
| 14 | LLM abstraction (Gemini/OpenAI) | `core/llm_service.py` | ✅ COMPLETE | — |
| 15 | JWT authentication | `core/security.py`, `api/auth.py` | ✅ COMPLETE | — |
| 16 | User model (PostgreSQL) | `models/user.py` | ✅ COMPLETE | — |
| 17 | Document / DocumentChunk models | `models/document.py` | ✅ COMPLETE | — |
| 18 | Conversation / Message models | `models/conversation.py` | ✅ COMPLETE | — |
| 19 | FinancialDataRecord model | `models/financial_data.py` | ✅ COMPLETE (not in `__init__`) | Register in `models/__init__.py` |
| 20 | PostgreSQL async connection | `database/connection.py` | ✅ COMPLETE | — |
| 21 | Document upload/list/delete API | `api/documents.py` | ✅ COMPLETE | — |
| 22 | RAG chat API (basic) | `api/chat.py` | ✅ COMPLETE | Needs workflow integration |
| 23 | LangGraph workflow state | `workflows/state.py` | ✅ COMPLETE | — |
| 24 | LangGraph graph construction | `workflows/financial_workflow.py` | ⚠️ PARTIAL | Real agents needed; stub Risk/Compliance; minimal report node |
| 25 | Finance Manager Agent | `financial_workflow.py` (stub node) | ⚠️ STUB | No task classification/decomposition, no LLM routing |
| 26 | Document Retrieval Agent | `rag/retriever.py` + node in workflow | ⚠️ PARTIAL | Not wrapped as proper agent class; no insufficient-evidence detection |
| 27 | Risk Assessment Agent | `financial_workflow.py` (stub class) | ❌ STUB | Basic ratio-threshold only; no structured findings, no evidence, no risk score |
| 28 | Compliance Agent | `financial_workflow.py` (stub class) | ❌ STUB | Only checks for missing fields; no policy retrieval, no structured findings |
| 29 | Report Generation Agent | `financial_workflow.py` (minimal HTML) | ❌ STUB | No PDF, no citations, no structured sections per synopsis |
| 30 | Groundedness verification | `financial_workflow.py` (naive keyword match) | ❌ STUB | Naive substring match only; no real claim extraction or similarity |
| 31 | Confidence scoring | `financial_workflow.py` (hardcoded formula) | ❌ STUB | Not configurable; not signal-driven |
| 32 | Human-in-the-loop approval (real) | `financial_workflow.py` (sets status only) | ❌ MISSING | No DB persistence, no API, no LangGraph checkpoint |
| 33 | Workflow DB models | — | ❌ MISSING | No `workflows`, `workflow_steps`, `agent_executions`, `findings`, `approvals`, `reports`, `audit_logs` tables |
| 34 | Workflow API | — | ❌ MISSING | No `/api/workflows` routes |
| 35 | Approvals API | — | ❌ MISSING | No `/api/approvals` routes |
| 36 | Reports API | — | ❌ MISSING | No `/api/reports` routes |
| 37 | PDF report generation (ReportLab) | `requirements.txt` (reportlab present) | ❌ MISSING | `reporting/` dir is empty |
| 38 | Analytics API | — | ❌ MISSING | No `/api/analytics` routes |
| 39 | Observability (structured logs, OTel) | `requirements.txt` (structlog present) | ❌ MISSING | `observability/` dir is empty |
| 40 | React + TypeScript frontend | `frontend/src/` structure only | ❌ MISSING | No files; no package.json |
| 41 | Finance dashboard | — | ❌ MISSING | — |
| 42 | Conversational finance chat UI | — | ❌ MISSING | — |
| 43 | Agent activity + workflow timeline UI | — | ❌ MISSING | — |
| 44 | Human approval center UI | — | ❌ MISSING | — |
| 45 | Report viewer + download UI | — | ❌ MISSING | — |
| 46 | Sample financial documents (full set) | 2 CSV files only | ⚠️ PARTIAL | Need balance sheet, bank statement, annual report, compliance policy |
| 47 | Evaluation scripts (NDCG, etc.) | `tests/evaluation/` (empty) | ❌ MISSING | — |
| 48 | Load tests (Locust) | `tests/load/` (empty) | ❌ MISSING | — |
| 49 | Docker (backend + frontend services) | `docker-compose.yml` (DB services only) | ⚠️ PARTIAL | Backend + frontend Dockerfiles; compose services |
| 50 | README.md | — | ❌ MISSING | — |
| 51 | Makefile | — | ❌ MISSING | — |
| 52 | Synopsis compliance matrix | — | ❌ MISSING | — |

---

## Duplicate / Redundant Implementations

| Issue | Location | Action |
|---|---|---|
| Risk/Compliance classes defined inline in `financial_workflow.py` | `workflows/financial_workflow.py` lines 57–142 | Extract to `agents/risk_agent.py` and `agents/compliance_agent.py`; remove inline stubs |
| `FinancialDataRecord` model not imported in `models/__init__.py` | `models/__init__.py` | Add import |
| `core/security.py` has `get_current_user` with `db: AsyncSession = Depends(None)` | `core/security.py` line 57 | Fix the broken dependency injection |

---

## Execution Priority Sequence

### Priority 1 — Database Persistence (blocker for everything else)
Add missing ORM models: `Workflow`, `WorkflowStep`, `AgentExecution`, `Finding`, `Approval`, `Report`, `AuditLog`

### Priority 2 — Real Agent Implementations
- Replace `RiskAssessmentAgent` stub → proper `agents/risk_agent.py`
- Replace `ComplianceAgent` stub → proper `agents/compliance_agent.py`
- Replace `FinanceManagerAgent` stub → proper `agents/finance_manager.py`
- Create `agents/document_retrieval_agent.py` wrapping `retriever.py`
- Create `agents/report_agent.py` using ReportLab

### Priority 3 — Groundedness & Confidence (real implementation)
- Create `app/services/groundedness.py` — claim extraction + evidence comparison
- Create `app/services/confidence.py` — signal-based scoring

### Priority 4 — LangGraph Workflow Completion
- Rewrite `financial_workflow.py` using real agents from Priority 2
- Implement LangGraph persistence checkpoint
- Implement real Human Approval pause/resume

### Priority 5 — FastAPI Completion
- `/api/workflows` — create, status, timeline
- `/api/approvals` — list, approve, reject, revise
- `/api/reports` — generate, list, download
- `/api/analytics` — metrics
- Register all new models and routers in `main.py`

### Priority 6 — Sample Data
- Balance sheet CSV, bank statement TXT, annual report PDF, compliance policy TXT

### Priority 7 — Observability
- Structured logging via `structlog` in `observability/`

### Priority 8 — React Frontend
- Initialize Vite + TypeScript + shadcn/ui
- All 16 required pages

### Priority 9 — Tests
- Add tests for new agents, groundedness, workflow, approval
- Evaluation scripts (NDCG)

### Priority 10 — Docker + Documentation
- Backend/frontend Dockerfiles
- Complete `docker-compose.yml`
- README.md, Makefile

---

## Key Technical Decisions (from existing code)

| Decision | Current Value |
|---|---|
| LLM Provider | Google Gemini (`gemini-1.5-pro`) — configurable via `LLM_PROVIDER` env |
| Embedding Model | `sentence-transformers/all-MiniLM-L6-v2` |
| ChromaDB | HTTP client with in-process fallback |
| Auth | JWT (HS256), bcrypt passwords |
| DB | PostgreSQL (asyncpg + SQLAlchemy async) |
| PDF reports | ReportLab (in requirements, not implemented yet) |
| Structured logging | structlog (in requirements, not implemented yet) |
| Fictional company | **Meridian Technologies** (used in test fixtures) |
