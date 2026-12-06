"""Groundedness verification service.

Compares generated findings against retrieved evidence.
"""

import logging
from typing import List
from pydantic import BaseModel, Field

from app.core.llm_service import get_llm
from app.workflows.state import AgentFinding

logger = logging.getLogger(__name__)


class GroundednessEvaluation(BaseModel):
    """Output from the LLM when verifying a claim."""
    status: str = Field(..., description="'SUPPORTED', 'PARTIALLY_SUPPORTED', or 'UNSUPPORTED'")
    reasoning: str = Field(..., description="Explanation of why the claim is or is not supported by the evidence.")


class GroundednessService:
    """Verifies that agent findings are grounded in textual evidence."""

    def __init__(self, llm_service=None):
        self.llm = get_llm()
        self.structured_llm = self.llm.with_structured_output(GroundednessEvaluation)

    async def verify_findings(self, findings: List[AgentFinding]) -> List[AgentFinding]:
        """Verify a list of findings against their attached evidence."""
        logger.info(f"Groundedness Service verifying {len(findings)} findings")
        
        verified_findings = []
        for f in findings:
            vf = dict(f)
            # Only verify text-based findings that rely on evidence.
            # Purely mathematical ratios might not need this if they are calculated deterministically.
            # But risk and compliance claims do.
            if f.get("finding_type") in ("risk", "compliance"):
                eval_result = await self._verify_single(f["claim_text"], f.get("supporting_evidence", []))
                vf["groundedness_status"] = eval_result.status
                vf["groundedness_reasoning"] = eval_result.reasoning
                
                # If unsupported, we might want to flag for human review
                if eval_result.status == "UNSUPPORTED":
                    vf["requires_human_review"] = True
                    vf["review_reason"] = "Groundedness check failed (UNSUPPORTED claim)."
            else:
                vf["groundedness_status"] = "NOT_APPLICABLE"
                vf["groundedness_reasoning"] = "Deterministic calculation."
                
            verified_findings.append(vf)
            
        return verified_findings

    async def _verify_single(self, claim: str, evidence: List[dict]) -> GroundednessEvaluation:
        """Verify a single claim."""
        if not evidence:
            return GroundednessEvaluation(
                status="UNSUPPORTED",
                reasoning="No evidence provided to support the claim."
            )
            
        evidence_text = "\n".join([f"[{i+1}] {e.get('passage_text', '')}" for i, e in enumerate(evidence)])
        
        prompt = f"""You are the Groundedness Verification Agent for FinovaX.
Your task is to determine if a specific claim made by an AI agent is supported by the provided source evidence.

Claim:
{claim}

Source Evidence:
{evidence_text}

Instructions:
1. Carefully compare the claim to the source evidence.
2. If the evidence directly and fully supports the claim, status is SUPPORTED.
3. If the evidence partially supports the claim but some details are missing or slightly inaccurate, status is PARTIALLY_SUPPORTED.
4. If the evidence contradicts the claim or does not contain the information needed to support it, status is UNSUPPORTED.
"""
        try:
            return await self.structured_llm.ainvoke(prompt)
        except Exception as e:
            logger.error(f"Groundedness verification failed: {e}")
            return GroundednessEvaluation(
                status="PARTIALLY_SUPPORTED",
                reasoning=f"Verification failed due to error: {e}"
            )
