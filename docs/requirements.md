# FINOVAX Requirements Matrix

## 1. Project Context & Objectives
**Title:** FINOVAX – Next-Generation Financial Intelligence
**Goal:** Build an evidence-grounded autonomous multi-agent financial workflow platform capable of processing financial documents and performing retrieval, financial analysis, risk assessment, compliance checking, grounded reporting, and human approval.

## 2. Requirements Matrix

| Synopsis Requirement | Category | Implemented Component | Status |
| --- | --- | --- | --- |
| **Ingest multiple document types** (PDF, DOCX, Excel, CSV, TXT) | Mandatory | `backend/app/ingestion/parsers/` | Implemented |
| **Semantic Chunking & Overlap** | Mandatory | `backend/app/ingestion/chunker.py` | Implemented |
| **Generate Embeddings & Vector Storage** | Mandatory | `backend/app/rag/embeddings.py`, `vector_store.py` (ChromaDB) | Implemented |
| **Metadata retention & Source tracking** | Mandatory | `backend/app/ingestion/processor.py` (PostgreSQL & ChromaDB) | Implemented |
| **Retrieval-Augmented Generation (RAG)** | Mandatory | `backend/app/rag/retriever.py` | Implemented |
| **Finance Manager Agent** (routing, planning) | Mandatory | `backend/app/workflows/financial_workflow.py` & Agents | Partial |
| **Financial Analysis Agent** (ratios, trends, variance) | Mandatory | `backend/app/agents/financial_analysis.py` | Partial |
| **Risk Assessment Agent** (anomalies, risk scores) | Mandatory | `backend/app/workflows/financial_workflow.py` (stubbed) | Missing |
| **Compliance Agent** (policy matching) | Mandatory | `backend/app/workflows/financial_workflow.py` (stubbed) | Missing |
| **Document Retrieval Agent** (semantic queries) | Mandatory | `backend/app/rag/retriever.py` | Partial |
| **Report Generation Agent** (executive reports) | Mandatory | `backend/app/workflows/financial_workflow.py` | Missing |
| **LangGraph Orchestration** (state, checkpoints, retries) | Mandatory | `backend/app/workflows/financial_workflow.py` | Partial |
| **Groundedness Verification & Confidence** | Mandatory | `backend/app/workflows/financial_workflow.py` | Missing |
| **Human-in-the-loop Approval** | Mandatory | `backend/app/workflows/financial_workflow.py` | Missing |
| **Relational Database (PostgreSQL)** | Mandatory | `backend/app/models/` | Partial |
| **Authentication (JWT, User models)** | Mandatory | API routes, `core/security.py` | Missing |
| **FastAPI Backend Endpoints** | Mandatory | `backend/app/api/` | Partial |
| **React + TypeScript Frontend** | Mandatory | `frontend/` | Missing |
| **Conversational Interface & Dashboards** | Mandatory | `frontend/` & `backend/app/api/chat.py` | Missing |
| **Observability (Logging, Tracing)** | Evaluation | `backend/app/observability/` | Missing |
| **Evaluation Metrics (NDCG, correctness)** | Evaluation | `backend/tests/` & `data/evaluation/` | Missing |
| **Sample Financial Documents** | Supporting | `data/sample_documents/` | Missing |
| **Docker & Docker Compose** | Deployment | `docker-compose.yml`, `Dockerfile` | Missing |
| **Security Best Practices (CORS, .env)** | Mandatory | `backend/app/core/config.py` | Partial |

## 3. Current Implementation Status
*   **Phase 1-3:** Mostly complete. Ingestion pipeline handles all formats, chunks, generates embeddings, and stores them in ChromaDB and Postgres.
*   **Phase 4:** Retrieval pipeline is built but needs an agent interface.
*   **Phase 5-6:** LangGraph workflow and 6 Agents are partially stubbed and need robust LLM-backed implementations with structured outputs.
*   **Phase 7-32:** Needs implementation (Frontend, Auth, DB completion, Approvals, Reports, Evaluation, Docker).
