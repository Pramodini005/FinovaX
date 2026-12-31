"""Risk Assessment Agent.

Evaluates financial ratios and evidence to identify risks.
"""

import asyncio
import logging
from typing import List, Optional
from pydantic import BaseModel, Field

from app.core.llm_service import get_llm, safe_ainvoke_structured
from app.workflows.state import AgentFinding

logger = logging.getLogger(__name__)


class RiskFindingOutput(BaseModel):
    """A single risk finding identified by the LLM."""
    claim_text: str = Field(..., description="The material risk claim or finding statement.")
    severity: str = Field(..., description="'low', 'medium', 'high', or 'critical'")
    risk_category: str = Field(..., description="e.g., 'liquidity', 'leverage', 'profitability', 'variance'")
    confidence: float = Field(..., description="Confidence in this finding (0.0 to 1.0)")
    recommendation: str = Field(..., description="Recommended action or review.")
    requires_human_review: bool = Field(..., description="True if this is a high-risk or complex issue.")


class RiskAssessmentResponse(BaseModel):
    """Structured list of risk findings."""
    findings: List[RiskFindingOutput] = Field(default_factory=list)


class RiskAssessmentAgent:
    """Agent that identifies financial risk indicators and anomalies."""

    def __init__(self, llm_service=None):
        self.llm = get_llm()
        self.structured_llm = self.llm.with_structured_output(RiskAssessmentResponse)

    async def assess(self, entity_name: str, period_label: str, ratios: dict, evidence: list[dict]) -> List[AgentFinding]:
        """Perform risk assessment based on calculated ratios and textual evidence."""
        logger.info(f"Risk Assessment Agent running for {entity_name} ({period_label})")

        # Build ratio summary for context
        ratio_lines = []
        for name, r in ratios.items():
            if r.get("value") is not None:
                ratio_lines.append(f"- {name.replace('_', ' ').title()}: {r['value_rounded']}")
        ratio_block = "\n".join(ratio_lines) or "No deterministic ratios available."

        # Build evidence block
        evidence_lines = []
        for i, ev in enumerate(evidence, 1):
            text = ev.get("passage_text", ev.get("text", ""))
            source = ev.get("document_name", "unknown")
            evidence_lines.append(f"[{i}] {source}: {text[:300]}")
        evidence_block = "\n".join(evidence_lines) or "No textual evidence provided."

        prompt = f"""You are the Risk Assessment Agent for FinovaX.
Analyze the financial data for {entity_name} ({period_label}) and identify potential financial risks.

Calculated Financial Ratios:
{ratio_block}

Textual Evidence from Documents:
{evidence_block}

Instructions:
1. Identify significant risks based on the ratios (e.g., high debt-to-equity means leverage risk, current ratio < 1.0 means liquidity risk) and the textual evidence.
2. Produce a list of structured risk findings.
3. DO NOT invent or fabricate risks. Only report risks supported by the ratios or evidence provided above.
4. Set requires_human_review to True for 'high' or 'critical' severity risks.
"""

        try:
            response = await safe_ainvoke_structured(self.structured_llm, prompt, timeout=15.0)
            
            # Map LLM outputs to AgentFinding dicts
            import uuid
            agent_findings: List[AgentFinding] = []
            
            for f in response.findings:
                agent_findings.append({
                    "finding_id": str(uuid.uuid4()),
                    "agent_name": "risk_assessment",
                    "finding_type": "risk",
                    "severity": f.severity.lower(),
                    "claim_text": f.claim_text,
                    "details": {
                        "category": f.risk_category,
                        "recommendation": f.recommendation,
                    },
                    "supporting_evidence": evidence, # We attach the provided evidence; groundedness node verifies
                    "requires_human_review": f.requires_human_review,
                    "review_reason": "High/Critical severity risk identified." if f.requires_human_review else None,
                    "confidence": f.confidence,
                })
            
            return agent_findings

        except Exception as e:
            logger.error(f"Risk Assessment failed: {e}")
            return []
