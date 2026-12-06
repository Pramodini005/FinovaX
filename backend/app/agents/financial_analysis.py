"""Financial Analysis Agent.

Responsibilities:
  1. Fetch normalized financial data for a given entity + period(s).
  2. Run deterministic ratio calculations.
  3. Generate YoY trend analysis when multiple periods are available.
  4. Ask the LLM to *interpret* the calculated results using retrieved evidence.
     (The LLM never recalculates; it only explains.)
  5. Return structured findings with full citations.
"""

import logging
from decimal import Decimal
from typing import Optional

from app.analysis.ratios import FinancialRatioCalculator, YoYTrendAnalyzer, RatioResult
from app.extraction.normalizer import ExtractionResult

logger = logging.getLogger(__name__)


class AnalysisFinding:
    """A structured finding from the financial analysis agent."""

    def __init__(
        self,
        entity_name: str,
        period_label: str,
        ratios: dict[str, dict],
        trends: Optional[dict[str, dict]],
        interpretation: str,
        evidence_citations: list[dict],
        data_completeness: dict[str, bool],
        requires_human_review: bool = False,
        review_reason: Optional[str] = None,
    ):
        self.entity_name = entity_name
        self.period_label = period_label
        self.ratios = ratios
        self.trends = trends
        self.interpretation = interpretation
        self.evidence_citations = evidence_citations
        self.data_completeness = data_completeness
        self.requires_human_review = requires_human_review
        self.review_reason = review_reason

    def to_dict(self) -> dict:
        return {
            "entity_name": self.entity_name,
            "period_label": self.period_label,
            "ratios": self.ratios,
            "trends": self.trends,
            "interpretation": self.interpretation,
            "evidence_citations": self.evidence_citations,
            "data_completeness": self.data_completeness,
            "requires_human_review": self.requires_human_review,
            "review_reason": self.review_reason,
        }


class FinancialAnalysisAgent:
    """Runs deterministic calculations then asks LLM to interpret them."""

    def __init__(self, llm_service=None):
        self.llm_service = llm_service
        self.calculator = FinancialRatioCalculator()
        self.trend_analyzer = YoYTrendAnalyzer()

    async def analyze(
        self,
        records_current: list[ExtractionResult],
        entity_name: str,
        period_label: str,
        records_prior: Optional[list[ExtractionResult]] = None,
        prior_period_label: Optional[str] = None,
        retrieved_evidence: Optional[list[dict]] = None,
    ) -> AnalysisFinding:
        """Run full financial analysis for one entity and period.

        Args:
            records_current: Normalized financial records for the current period.
            entity_name: Company name.
            period_label: e.g. "FY2024".
            records_prior: Optional records for the previous period (enables YoY).
            prior_period_label: e.g. "FY2023".
            retrieved_evidence: Pre-fetched RAG evidence chunks for context.

        Returns:
            AnalysisFinding with deterministic ratios + LLM interpretation.
        """
        # --- Step 1: Build data dict from extraction records ---
        current_data = self._records_to_dict(records_current)
        prior_data = self._records_to_dict(records_prior) if records_prior else None

        # --- Step 2: Deterministic ratio calculations ---
        ratio_results = self.calculator.calculate_all(current_data)
        ratio_dicts = {name: r.to_dict() for name, r in ratio_results.items()}

        # --- Step 3: YoY trend analysis ---
        trends = None
        if prior_data:
            trends = self.trend_analyzer.compare(
                current_data, prior_data,
                current_label=period_label,
                prior_label=prior_period_label or "Prior Period",
            )

        # --- Step 4: Data completeness audit ---
        completeness = self._check_completeness(current_data)

        # --- Step 5: LLM interpretation ---
        interpretation = await self._interpret(
            entity_name=entity_name,
            period_label=period_label,
            ratio_dicts=ratio_dicts,
            trends=trends,
            evidence=retrieved_evidence or [],
        )

        # --- Step 6: Flag for review if many fields missing ---
        missing_count = sum(1 for v in completeness.values() if not v)
        requires_review = missing_count >= 5
        review_reason = (
            f"{missing_count} canonical financial fields missing — "
            "manual verification recommended."
            if requires_review else None
        )

        return AnalysisFinding(
            entity_name=entity_name,
            period_label=period_label,
            ratios=ratio_dicts,
            trends=trends,
            interpretation=interpretation,
            evidence_citations=retrieved_evidence or [],
            data_completeness=completeness,
            requires_human_review=requires_review,
            review_reason=review_reason,
        )

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _records_to_dict(self, records: list) -> dict[str, Decimal]:
        """Convert extraction records (ORM models or dicts) to {field_name: value}.

        Strategy:
        1. Group records by document_id to identify the primary financial statement.
        2. Prioritize records from the primary document to maintain internal scale consistency.
        3. Fill in any missing fields from secondary documents, aligning scale if multipliers differ.
        """
        if not records:
            return {}

        KEY_FIELDS = {
            "revenue", "net_income", "total_assets", "total_equity",
            "total_current_assets", "total_current_liabilities",
            "operating_profit", "gross_profit", "cost_of_goods_sold",
            "interest_expense", "tax_expense", "depreciation", "ebit", "ebitda"
        }

        method_priority = {
            "table_parse": 30, "docx_table": 30,
            "csv_direct": 25, "text_deterministic": 20,
            "llm_assisted": 10, "llm_unstructured": 10,
        }

        def _get(rec, attr, default=None):
            if hasattr(rec, attr):
                return getattr(rec, attr, default)
            elif isinstance(rec, dict):
                return rec.get(attr, default)
            return default

        # Group records by document_id
        doc_records: dict[str, list] = {}
        for rec in records:
            d_id = str(_get(rec, "document_id", "default") or "default")
            doc_records.setdefault(d_id, []).append(rec)

        # Score each document by count of unique key fields and method quality
        best_doc_id = None
        best_doc_score = -1
        for d_id, recs in doc_records.items():
            fields = {_get(r, "field_name") for r in recs if _get(r, "field_name")}
            key_count = len(fields.intersection(KEY_FIELDS))
            avg_weight = sum(method_priority.get(_get(r, "extraction_method", ""), 0) for r in recs) / max(len(recs), 1)
            doc_score = key_count * 100 + avg_weight
            if doc_score > best_doc_score:
                best_doc_score = doc_score
                best_doc_id = d_id

        primary_recs = doc_records.get(best_doc_id, [])
        other_recs = [r for d_id, recs in doc_records.items() if d_id != best_doc_id for r in recs]

        # Determine primary unit multiplier if any
        from app.extraction.value_parser import UNIT_MULTIPLIERS
        primary_multiplier = None
        for r in primary_recs:
            u = str(_get(r, "unit", "") or "").lower().strip()
            if u in UNIT_MULTIPLIERS:
                primary_multiplier = UNIT_MULTIPLIERS[u]
                break

        data: dict[str, Decimal] = {}
        scores: dict[str, float] = {}

        # First insert records from the primary document
        for rec in primary_recs:
            field = _get(rec, "field_name")
            val_raw = _get(rec, "value")
            if not field or val_raw is None:
                continue
            val = Decimal(str(val_raw))
            conf = float(_get(rec, "confidence", 1.0) or 1.0)
            method = _get(rec, "extraction_method", "unknown") or "unknown"
            score = method_priority.get(method, 0) + conf + 1000  # primary bonus

            if field not in data or score > scores.get(field, 0):
                data[field] = val
                scores[field] = score

        # Next fill in any missing fields from secondary documents with scale alignment
        for rec in other_recs:
            field = _get(rec, "field_name")
            val_raw = _get(rec, "value")
            if not field or val_raw is None:
                continue
            val = Decimal(str(val_raw))
            conf = float(_get(rec, "confidence", 1.0) or 1.0)
            method = _get(rec, "extraction_method", "unknown") or "unknown"
            score = method_priority.get(method, 0) + conf

            sec_unit = str(_get(rec, "unit", "") or "").lower().strip()
            sec_multiplier = UNIT_MULTIPLIERS.get(sec_unit)

            # Scale secondary record if primary was scaled with a unit multiplier
            if primary_multiplier and not sec_multiplier and field in KEY_FIELDS:
                val = val * primary_multiplier

            if field not in data:
                data[field] = val
                scores[field] = score
            elif score > scores[field]:
                data[field] = val
                scores[field] = score

        return data

    def _check_completeness(self, data: dict) -> dict[str, bool]:
        """Check which canonical fields are present in the data."""
        key_fields = [
            "revenue", "cost_of_goods_sold", "gross_profit", "net_income",
            "total_current_assets", "total_current_liabilities",
            "inventory", "total_assets", "total_liabilities",
            "total_debt", "total_equity", "operating_profit", "interest_expense",
        ]
        return {field: field in data for field in key_fields}

    async def _interpret(
        self,
        entity_name: str,
        period_label: str,
        ratio_dicts: dict[str, dict],
        trends: Optional[dict],
        evidence: list[dict],
    ) -> str:
        """Ask the LLM to interpret calculated ratios using retrieved evidence."""
        if self.llm_service is None:
            return self._fallback_interpretation(entity_name, period_label, ratio_dicts)

        # Build ratio summary
        ratio_lines = []
        for name, r in ratio_dicts.items():
            if r["value"] is not None:
                ratio_lines.append(
                    f"- {name.replace('_', ' ').title()}: {r['value_rounded']:.4f} "
                    f"(formula: {r['formula']})"
                )
            elif r["missing"]:
                ratio_lines.append(
                    f"- {name.replace('_', ' ').title()}: N/A "
                    f"(missing: {', '.join(r['missing'])})"
                )

        # Build evidence block
        evidence_lines = []
        for i, ev in enumerate(evidence[:5], 1):
            text = ev.get("passage_text", ev.get("text", ""))
            source = ev.get("document_name", ev.get("source", "unknown"))
            evidence_lines.append(f"[{i}] {source}: {text[:300]}")

        ratio_block = "\n".join(ratio_lines) or "No ratios could be calculated."
        evidence_block = "\n".join(evidence_lines) or "No evidence retrieved."

        prompt = f"""You are a senior financial analyst assistant.

The following ratios were calculated deterministically from {entity_name} financial statements for {period_label}:

{ratio_block}

Using ONLY the retrieved evidence below, interpret these ratios in context.
Rules:
- Do NOT recalculate any numbers — use the exact values provided above.
- Cite evidence sources using [1], [2] etc. where relevant.
- Comment on liquidity, profitability, solvency, and efficiency where data is available.
- Note any missing data that limits the analysis.
- Keep interpretation to 3-5 concise paragraphs.

Evidence:
{evidence_block}

Interpretation:"""

        try:
            return await self.llm_service.generate_text(prompt)
        except Exception as exc:
            logger.error("LLM interpretation failed: %s", exc)
            return self._fallback_interpretation(entity_name, period_label, ratio_dicts)

    def _fallback_interpretation(
        self, entity_name: str, period_label: str, ratio_dicts: dict
    ) -> str:
        """Plain-text fallback when LLM is unavailable."""
        valid = [
            f"{name.replace('_', ' ').title()}: {r['value_rounded']}"
            for name, r in ratio_dicts.items()
            if r.get("value") is not None
        ]
        if not valid:
            return (
                f"Financial ratio calculation for {entity_name} ({period_label}) "
                "could not be completed due to insufficient data."
            )
        ratio_summary = "; ".join(valid)
        return (
            f"Deterministic financial ratios for {entity_name} ({period_label}): "
            f"{ratio_summary}. LLM interpretation unavailable."
        )
