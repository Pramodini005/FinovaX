"""Compliance Agent.

Evaluates evidence against policies to generate compliance findings.
"""

import asyncio
import logging
from typing import List, Optional
from pydantic import BaseModel, Field
import uuid

from app.core.llm_service import get_llm, safe_ainvoke_structured
from app.workflows.state import AgentFinding

logger = logging.getLogger(__name__)


class ComplianceFindingOutput(BaseModel):
    """A single compliance finding identified by the LLM."""
    claim_text: str = Field(..., description="The compliance finding or violation statement.")
    status: str = Field(..., description="'COMPLIANT', 'NON_COMPLIANT', 'PARTIALLY_COMPLIANT', or 'INSUFFICIENT_EVIDENCE'")
    severity: str = Field(..., description="'low', 'medium', 'high', or 'critical'")
    policy_reference: str = Field(..., description="Reference to the specific rule or policy.")
    confidence: float = Field(..., description="Confidence in this finding (0.0 to 1.0)")
    requires_human_review: bool = Field(..., description="True if a violation is detected or confidence is low.")


class ComplianceResponse(BaseModel):
    """Structured list of compliance findings."""
    findings: List[ComplianceFindingOutput] = Field(default_factory=list)


class ComplianceAgent:
    """Agent that checks organizational rules/policies against financial data."""

    def __init__(self, llm_service=None):
        self.llm = get_llm()
        self.structured_llm = self.llm.with_structured_output(ComplianceResponse)

    async def check(
        self,
        entity_name: str,
        period_label: str,
        raw_data_dict: dict,
        evidence: list[dict],
        ratios: Optional[dict] = None
    ) -> List[AgentFinding]:
        """Perform compliance check against covenants and policies found in evidence."""
        logger.info(f"Compliance Agent running for {entity_name} ({period_label})")

        agent_findings: List[AgentFinding] = []

        # 1. Deterministic check for mandatory financial fields
        mandatory = ["revenue", "net_income", "total_assets", "total_equity"]
        missing = [f for f in mandatory if f not in raw_data_dict]
        if missing:
            agent_findings.append({
                "finding_id": str(uuid.uuid4()),
                "agent_name": "compliance_check",
                "finding_type": "compliance",
                "severity": "high",
                "claim_text": f"Missing mandatory financial fields: {', '.join(missing)}",
                "details": {"missing_fields": missing, "status": "NON_COMPLIANT"},
                "supporting_evidence": [],
                "requires_human_review": True,
                "review_reason": "Data completeness violation.",
                "confidence": 1.0,
            })

        # 2. Deterministic Covenant Checks (Section 12)
        # 2a. Current Ratio >= 1.50x
        if ratios and "current_ratio" in ratios:
            cr_val = ratios["current_ratio"].get("value")
            if cr_val is not None:
                cr_f = float(cr_val)
                if cr_f < 1.50:
                    agent_findings.append({
                        "finding_id": str(uuid.uuid4()),
                        "agent_name": "compliance_check",
                        "finding_type": "compliance",
                        "severity": "high",
                        "claim_text": f"Current ratio of {cr_f:.2f}x is below the required liquidity policy threshold of 1.50x.",
                        "details": {"status": "NON_COMPLIANT", "current_value": f"{cr_f:.2f}x", "threshold": ">= 1.50x", "policy_reference": "Liquidity Policy §1.1"},
                        "supporting_evidence": evidence,
                        "requires_human_review": True,
                        "review_reason": "Liquidity covenant violation: Current Ratio below threshold.",
                        "confidence": 1.0,
                    })

        # 2b. Cash >= $10M
        cash_val = raw_data_dict.get("cash_and_equivalents") or raw_data_dict.get("cash")
        if cash_val is not None:
            cash_f = float(cash_val)
            if cash_f < 10_000_000:
                agent_findings.append({
                    "finding_id": str(uuid.uuid4()),
                    "agent_name": "compliance_check",
                    "finding_type": "compliance",
                    "severity": "high",
                    "claim_text": f"Cash reserves of ${cash_f:,.2f} fall below the minimum required liquidity threshold of $10,000,000.",
                    "details": {"status": "NON_COMPLIANT", "current_value": f"${cash_f:,.2f}", "threshold": ">= $10,000,000", "policy_reference": "Liquidity Policy §1.2"},
                    "supporting_evidence": evidence,
                    "requires_human_review": True,
                    "review_reason": "Cash reserves violation: below minimum liquidity threshold.",
                    "confidence": 1.0,
                })

        # 2c. Debt/Equity < 1.20x
        if ratios and "debt_to_equity" in ratios:
            de_val = ratios["debt_to_equity"].get("value")
            if de_val is not None:
                de_f = float(de_val)
                if de_f > 1.20:
                    agent_findings.append({
                        "finding_id": str(uuid.uuid4()),
                        "agent_name": "compliance_check",
                        "finding_type": "compliance",
                        "severity": "high",
                        "claim_text": f"Debt-to-Equity ratio of {de_f:.2f}x exceeds the policy covenant limit of 1.20x.",
                        "details": {"status": "NON_COMPLIANT", "current_value": f"{de_f:.2f}x", "threshold": "< 1.20x", "policy_reference": "Leverage Covenant §2.1"},
                        "supporting_evidence": evidence,
                        "requires_human_review": True,
                        "review_reason": "Leverage covenant violation: Debt-to-Equity exceeds limit.",
                        "confidence": 1.0,
                    })

        # 2d. Interest Coverage >= 2.00x
        if ratios and "interest_coverage" in ratios:
            ic_val = ratios["interest_coverage"].get("value")
            if ic_val is not None:
                ic_f = float(ic_val)
                if ic_f < 2.00:
                    agent_findings.append({
                        "finding_id": str(uuid.uuid4()),
                        "agent_name": "compliance_check",
                        "finding_type": "compliance",
                        "severity": "high",
                        "claim_text": f"Interest coverage ratio of {ic_f:.2f}x is below the required covenant threshold of 2.00x.",
                        "details": {"status": "NON_COMPLIANT", "current_value": f"{ic_f:.2f}x", "threshold": ">= 2.00x", "policy_reference": "Debt Service Policy §3.1"},
                        "supporting_evidence": evidence,
                        "requires_human_review": True,
                        "review_reason": "Debt service violation: Interest coverage below threshold.",
                        "confidence": 1.0,
                    })

        # 2e. CapEx authorization threshold = $12M
        capex_val = raw_data_dict.get("capital_expenditure") or raw_data_dict.get("capex")
        if capex_val is not None:
            capex_f = float(capex_val)
            if capex_f > 12_000_000:
                agent_findings.append({
                    "finding_id": str(uuid.uuid4()),
                    "agent_name": "compliance_check",
                    "finding_type": "compliance",
                    "severity": "high",
                    "claim_text": f"Capital expenditure of ${capex_f:,.2f} exceeds the board authorization threshold of $12,000,000.",
                    "details": {"status": "NON_COMPLIANT", "current_value": f"${capex_f:,.2f}", "threshold": "<= $12,000,000", "policy_reference": "CapEx Authorization Policy §4.2"},
                    "supporting_evidence": evidence,
                    "requires_human_review": True,
                    "review_reason": "CapEx authorization threshold violation.",
                    "confidence": 1.0,
                })

        # 3. LLM Policy check based on evidence
        evidence_lines = []
        for i, ev in enumerate(evidence, 1):
            text = ev.get("passage_text", ev.get("text", ""))
            source = ev.get("document_name", "unknown")
            evidence_lines.append(f"[{i}] {source}: {text[:300]}")
        evidence_block = "\n".join(evidence_lines) or "No textual evidence provided."

        ratio_summary = ""
        if ratios:
            ratio_summary = "\n".join([f"- {k}: {v.get('value_rounded', v.get('value'))}" for k, v in ratios.items() if isinstance(v, dict)])

        prompt = f"""You are the Compliance Agent for FinovaX.
Check the provided evidence and financial ratios for {entity_name} ({period_label}) against any stated company policies, regulations, or rules found within the evidence itself.

Financial Ratios:
{ratio_summary}

Evidence from Documents:
{evidence_block}

Instructions:
1. Identify any stated policies/rules in the evidence (e.g. 'Cash reserves must remain above $250k', 'Current ratio >= 1.25').
2. Evaluate if the company is compliant with those policies based on the evidence and financial metrics.
3. Produce a list of structured compliance findings.
4. DO NOT invent policies. If no policies are mentioned in the evidence, return an empty list.
5. Set requires_human_review to True for ANY NON_COMPLIANT findings.
"""
        
        if not evidence:
            return agent_findings

        try:
            response = await safe_ainvoke_structured(
                self.structured_llm, prompt, timeout=18.0, schema=ComplianceResponse
            )
            for f in response.findings:
                if f.status == "INSUFFICIENT_EVIDENCE" and f.severity == "low":
                    continue
                agent_findings.append({
                    "finding_id": str(uuid.uuid4()),
                    "agent_name": "compliance_check",
                    "finding_type": "compliance",
                    "severity": f.severity.lower(),
                    "claim_text": f.claim_text,
                    "details": {
                        "status": f.status,
                        "policy_reference": f.policy_reference,
                    },
                    "supporting_evidence": evidence,
                    "requires_human_review": f.requires_human_review,
                    "review_reason": "Policy violation detected." if f.requires_human_review else None,
                    "confidence": f.confidence,
                })
        except Exception as e:
            logger.error(f"Compliance Assessment LLM call failed: {e}")

        return agent_findings
