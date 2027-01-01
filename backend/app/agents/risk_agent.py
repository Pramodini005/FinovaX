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
        """Perform risk assessment based on deterministic thresholds and LLM analysis."""
        import uuid

        logger.info(f"Risk Assessment Agent running for {entity_name} ({period_label})")

        agent_findings: List[AgentFinding] = []
        seen_claims: set[str] = set()

        def _ratio_val(key: str) -> float | None:
            entry = ratios.get(key)
            if isinstance(entry, dict) and entry.get("value") is not None:
                try:
                    return float(entry["value"])
                except (TypeError, ValueError):
                    return None
            return None

        # 1. Deterministic ratio-based risk checks so critical financial risks are never missed
        cr = _ratio_val("current_ratio")
        if cr is not None and cr < 1.25:
            sev = "critical" if cr < 1.0 else "high"
            claim = f"Liquidity risk: Current ratio of {cr:.2f}x is below the 1.25x institutional buffer."
            seen_claims.add("liquidity")
            agent_findings.append({
                "finding_id": str(uuid.uuid4()),
                "agent_name": "risk_assessment",
                "finding_type": "risk",
                "severity": sev,
                "claim_text": claim,
                "details": {"category": "liquidity", "metric": "current_ratio", "value": cr, "threshold": 1.25, "recommendation": "Review short-term working capital facilities and receivables aging."},
                "supporting_evidence": evidence,
                "requires_human_review": True,
                "review_reason": f"{sev.title()} liquidity risk identified.",
                "confidence": 0.95,
            })

        de = _ratio_val("debt_to_equity")
        if de is not None and de > 1.5:
            sev = "critical" if de > 2.5 else "high"
            claim = f"Leverage risk: Debt-to-Equity ratio of {de:.2f}x exceeds the 1.50x prudent threshold."
            seen_claims.add("leverage")
            agent_findings.append({
                "finding_id": str(uuid.uuid4()),
                "agent_name": "risk_assessment",
                "finding_type": "risk",
                "severity": sev,
                "claim_text": claim,
                "details": {"category": "leverage", "metric": "debt_to_equity", "value": de, "threshold": 1.5, "recommendation": "Assess debt refinancing schedule and interest rate sensitivity."},
                "supporting_evidence": evidence,
                "requires_human_review": True,
                "review_reason": f"{sev.title()} leverage risk identified.",
                "confidence": 0.95,
            })

        ic = _ratio_val("interest_coverage")
        if ic is not None and ic < 2.5:
            sev = "critical" if ic < 1.5 else "high"
            claim = f"Debt service risk: Interest coverage of {ic:.2f}x falls below the 2.50x safety margin."
            seen_claims.add("debt_service")
            agent_findings.append({
                "finding_id": str(uuid.uuid4()),
                "agent_name": "risk_assessment",
                "finding_type": "risk",
                "severity": sev,
                "claim_text": claim,
                "details": {"category": "solvency", "metric": "interest_coverage", "value": ic, "threshold": 2.5, "recommendation": "Verify debt covenant headroom and operating cash flow coverage."},
                "supporting_evidence": evidence,
                "requires_human_review": True,
                "review_reason": f"{sev.title()} debt service risk identified.",
                "confidence": 0.95,
            })

        nm = _ratio_val("net_profit_margin") or _ratio_val("net_margin")
        if nm is not None and nm < 0.0:
            claim = f"Profitability risk: Negative net profit margin ({nm * 100:.2f}%) indicates operating losses in {period_label}."
            seen_claims.add("profitability")
            agent_findings.append({
                "finding_id": str(uuid.uuid4()),
                "agent_name": "risk_assessment",
                "finding_type": "risk",
                "severity": "critical",
                "claim_text": claim,
                "details": {"category": "profitability", "metric": "net_margin", "value": nm, "threshold": 0.0, "recommendation": "Inspect cost structure and revenue drivers for margin compression."},
                "supporting_evidence": evidence,
                "requires_human_review": True,
                "review_reason": "Critical negative profitability identified.",
                "confidence": 0.95,
            })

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
            response = await safe_ainvoke_structured(
                self.structured_llm, prompt, timeout=18.0, schema=RiskAssessmentResponse
            )

            for f in response.findings:
                cat_key = (f.risk_category or "").lower()
                if cat_key in seen_claims and f.requires_human_review:
                    continue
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
            logger.error(f"Risk Assessment LLM call failed: {e}")
            return agent_findings
