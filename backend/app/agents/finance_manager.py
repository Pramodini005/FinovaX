"""Finance Manager Agent.

Responsible for routing and planning the workflow.
"""

import asyncio
import logging
from typing import List, Optional
from pydantic import BaseModel, Field

from app.core.llm_service import get_llm, safe_ainvoke_structured

logger = logging.getLogger(__name__)


class WorkflowPlan(BaseModel):
    """Structured output for the Finance Manager Agent."""
    query_type: str = Field(
        ..., description="Classification of the query: 'analysis', 'risk', 'compliance', 'general', 'comprehensive'"
    )
    assigned_agents: List[str] = Field(
        ..., description="List of agents to run: 'financial_analysis', 'risk_assessment', 'compliance_check'"
    )
    search_queries: List[str] = Field(
        ..., description="Semantic search queries to run against the vector store to gather necessary evidence."
    )
    reasoning: str = Field(..., description="Brief explanation of why this plan was chosen.")


class FinanceManagerAgent:
    """Plans and routes the workflow based on the user's request."""

    def __init__(self, llm_service=None):
        # We can pass an LLM service wrapper, or just grab the raw BaseChatModel
        self.llm = get_llm()
        self.structured_llm = self.llm.with_structured_output(WorkflowPlan)

    async def plan_workflow(self, query: str) -> WorkflowPlan:
        """Analyze the query and determine the execution plan."""
        logger.info(f"Finance Manager planning workflow for query: {query}")
        
        prompt = f"""You are the Finance Manager Agent for FinovaX.
Your job is to analyze the user's request and determine which specialist agents need to be invoked, and what evidence needs to be retrieved.

Available Specialist Agents:
- financial_analysis: Use for ratio calculations, financial trends, variance, and general financial health.
- risk_assessment: Use when identifying risks, anomalies, leverage concerns, or liquidity issues.
- compliance_check: Use when verifying rules, policies, or checking for violations.

User Request: {query}

Instructions:
1. Classify the query_type.
2. Select the assigned_agents needed to fulfill the request. If the request is comprehensive, select all three.
3. Formulate 1-3 highly effective search_queries to retrieve relevant evidence from the document knowledge base. Be specific (e.g. 'balance sheet total assets', 'liquidity risk policy').
4. Provide a brief reasoning for your plan.
"""

        try:
            plan = await safe_ainvoke_structured(
                self.structured_llm, prompt, timeout=15.0, schema=WorkflowPlan
            )
            # Ensure at least one agent is assigned if it's a financial query
            if not plan.assigned_agents and plan.query_type != 'general':
                plan.assigned_agents = ['financial_analysis']
            return plan
        except Exception as e:
            logger.error(f"Finance Manager planning failed: {e}")
            # Fallback plan
            return WorkflowPlan(
                query_type="general",
                assigned_agents=["financial_analysis", "risk_assessment", "compliance_check"],
                search_queries=[query],
                reasoning="Fallback plan due to LLM failure. Routing to all agents."
            )
