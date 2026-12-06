# FINOVAX Architecture

## 1. System Overview
FinovaX is an evidence-grounded autonomous multi-agent platform designed to automate finance workflows using RAG and specialized AI agents.

## 2. Core Technologies
*   **Backend:** FastAPI, Python 3.11+
*   **Frontend:** React with TypeScript
*   **Agent Orchestration:** LangGraph, LangChain
*   **Databases:** PostgreSQL (Relational State), ChromaDB (Vector Embeddings)
*   **Document Processing:** PyMuPDF, python-docx, openpyxl, pandas
*   **Embeddings & LLM:** Transformer-based sentence embeddings + Instruction-tuned LLM API

## 3. High-Level Components
1.  **Ingestion & Processing Layer:** Handles document parsing, cleaning, semantic chunking, embedding generation, and vector storage.
2.  **Retrieval Layer:** Semantic search, metadata filtering, and evidence packaging using ChromaDB.
3.  **Agent Orchestration Layer:** LangGraph workflow coordinating 6 specialist agents:
    *   Finance Manager Agent
    *   Document Retrieval Agent
    *   Financial Analysis Agent
    *   Risk Assessment Agent
    *   Compliance Agent
    *   Report Generation Agent
4.  **Verification Layer:** Groundedness checks, source attribution, and confidence scoring.
5.  **State & API Layer:** Persistent state in PostgreSQL, exposed via FastAPI to the React frontend.
6.  **Presentation Layer:** React-based dashboard for interactive chat, approvals, and report viewing.

## 4. Deployment Architecture
Containerized using Docker and Docker Compose, targeting Cloud deployments like AWS ECS or Google Cloud Run.
