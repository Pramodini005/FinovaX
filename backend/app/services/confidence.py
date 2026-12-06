"""Confidence scoring service.

Calculates an overall confidence score for findings based on multiple signals.
"""

import logging
from typing import List

from app.workflows.state import AgentFinding

logger = logging.getLogger(__name__)


def calculate_confidence(findings: List[AgentFinding]) -> List[AgentFinding]:
    """Calculate and assign a unified confidence score to each finding."""
    logger.info(f"Confidence Service scoring {len(findings)} findings")
    
    scored_findings = []
    
    for f in findings:
        sf = dict(f)
        
        # Base confidence is what the agent initially provided (if any), default 0.8
        base_confidence = sf.get("confidence", 0.8)
        
        # Adjust based on groundedness
        grounded_status = sf.get("groundedness_status")
        if grounded_status == "SUPPORTED":
            base_confidence = min(1.0, base_confidence + 0.1)
        elif grounded_status == "PARTIALLY_SUPPORTED":
            base_confidence = max(0.0, base_confidence - 0.3)
        elif grounded_status == "UNSUPPORTED":
            base_confidence = max(0.0, base_confidence - 0.7)
            
        # Adjust based on retrieval score of best evidence
        evidence = sf.get("supporting_evidence", [])
        if evidence:
            # Assuming retrieval_score is cosine distance (lower is better) or similarity (higher is better)
            # Our current ChromaDB setup returns cosine distance typically, where < 0.3 is very good.
            best_score = min([e.get("retrieval_score", 1.0) for e in evidence])
            if best_score < 0.2:
                base_confidence = min(1.0, base_confidence + 0.05)
            elif best_score > 0.4:
                base_confidence = max(0.0, base_confidence - 0.1)
        elif sf.get("finding_type") in ("risk", "compliance"):
            # If no evidence for a finding that needs it, penalty
            base_confidence = max(0.0, base_confidence - 0.4)
            
        # Final rounding
        sf["confidence"] = round(base_confidence, 2)
        scored_findings.append(sf)
        
    return scored_findings
