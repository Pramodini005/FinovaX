"""Milestone 2 Integration Tests.

Tests:
  - Financial data extraction (CSV, generic table)
  - Field label mapping (deterministic regex)
  - Numeric value parsing (currencies, negatives, multipliers)
  - Deterministic ratio calculations (all 9 ratios + edge cases)
  - YoY trend analysis
  - Financial Analysis Agent (end-to-end without LLM)

Run:
    pytest backend/tests/test_m2_integration.py -vv
"""

import sys
import os
from decimal import Decimal
from pathlib import Path
import asyncio
import pytest

# Add backend to sys.path
sys.path.insert(0, str(Path(__file__).parent.parent))
os.chdir(str(Path(__file__).parent.parent))

# ---------------------------------------------------------------------------
# Field Mapper Tests
# ---------------------------------------------------------------------------

class TestFieldMapper:
    """Deterministic label → canonical field mapping."""

    def test_revenue_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Total Revenue") == "revenue"
        assert map_label_to_field("Net Sales") == "revenue"
        assert map_label_to_field("total sales") == "revenue"

    def test_net_income_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Net Profit") == "net_income"
        assert map_label_to_field("Net Income") == "net_income"
        assert map_label_to_field("Profit After Tax") == "net_income"
        assert map_label_to_field("PAT") == "net_income"

    def test_cogs_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Cost of Goods Sold") == "cost_of_goods_sold"
        assert map_label_to_field("COGS") == "cost_of_goods_sold"

    def test_operating_profit_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Operating Profit (EBIT)") == "operating_profit"
        assert map_label_to_field("EBIT") == "operating_profit"
        assert map_label_to_field("Operating Income") == "operating_profit"

    def test_current_assets_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Total Current Assets") == "total_current_assets"
        assert map_label_to_field("Current Assets") == "total_current_assets"

    def test_equity_labels(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("Shareholders' Equity") == "total_equity"
        assert map_label_to_field("Net Worth") == "total_equity"
        assert map_label_to_field("Total Equity") == "total_equity"

    def test_unknown_label_returns_none(self):
        from app.extraction.field_mapper import map_label_to_field
        assert map_label_to_field("XYZ Random Field 99") is None
        assert map_label_to_field("") is None


# ---------------------------------------------------------------------------
# Value Parser Tests
# ---------------------------------------------------------------------------

class TestValueParser:
    """Deterministic numeric value parsing."""

    def test_plain_number(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("125000000")
        assert val == Decimal("125000000")
        assert conf == 1.0

    def test_comma_separated(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("1,25,000")
        assert val == Decimal("125000")

    def test_currency_symbol_stripped(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("₹1,234.56")
        assert val == Decimal("1234.56")
        assert conf == 1.0

    def test_parenthetical_negative(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("(500,000)")
        assert val == Decimal("-500000")

    def test_crore_multiplier(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("125 Cr")
        assert val == Decimal("125") * Decimal("10000000")
        assert "Cr" in unit

    def test_million_multiplier(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("12.5 million")
        assert val == Decimal("12500000")

    def test_empty_returns_none(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("")
        assert val is None
        assert conf == 0.0

    def test_dash_returns_none(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("-")
        assert val is None

    def test_na_returns_none(self):
        from app.extraction.value_parser import parse_numeric_value
        val, unit, conf = parse_numeric_value("N/A")
        assert val is None


# ---------------------------------------------------------------------------
# Ratio Calculator Tests
# ---------------------------------------------------------------------------

class TestRatioCalculator:
    """Deterministic ratio calculations with known inputs."""

    @pytest.fixture
    def meridian_fy2024(self) -> dict:
        """Ground truth data for Meridian FY2024."""
        return {
            "revenue":                    Decimal("125000000"),
            "cost_of_goods_sold":         Decimal("75000000"),
            "gross_profit":               Decimal("50000000"),
            "operating_expenses":         Decimal("20000000"),
            "operating_profit":           Decimal("30000000"),
            "interest_expense":           Decimal("5000000"),
            "tax_expense":                Decimal("6250000"),
            "net_income":                 Decimal("18750000"),
            "total_current_assets":       Decimal("42000000"),
            "total_current_liabilities":  Decimal("22700000"),
            "inventory":                  Decimal("8500000"),
            "cash_and_equivalents":       Decimal("12000000"),
            "total_assets":               Decimal("95000000"),
            "total_liabilities":          Decimal("55000000"),
            "total_debt":                 Decimal("35000000"),
            "total_equity":               Decimal("40000000"),
        }

    def test_current_ratio(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.current_ratio(meridian_fy2024)
        assert result.is_valid
        expected = Decimal("42000000") / Decimal("22700000")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_quick_ratio(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.quick_ratio(meridian_fy2024)
        assert result.is_valid
        expected = (Decimal("42000000") - Decimal("8500000")) / Decimal("22700000")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_net_profit_margin(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.net_profit_margin(meridian_fy2024)
        assert result.is_valid
        expected = (Decimal("18750000") / Decimal("125000000")) * Decimal("100")
        assert abs(result.value - expected) < Decimal("0.0001")
        assert result.unit == "%"

    def test_gross_profit_margin(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.gross_profit_margin(meridian_fy2024)
        assert result.is_valid
        expected = (Decimal("50000000") / Decimal("125000000")) * Decimal("100")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_return_on_assets(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.return_on_assets(meridian_fy2024)
        assert result.is_valid
        expected = (Decimal("18750000") / Decimal("95000000")) * Decimal("100")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_return_on_equity(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.return_on_equity(meridian_fy2024)
        assert result.is_valid
        expected = (Decimal("18750000") / Decimal("40000000")) * Decimal("100")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_debt_to_equity(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.debt_to_equity(meridian_fy2024)
        assert result.is_valid
        expected = Decimal("35000000") / Decimal("40000000")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_interest_coverage(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.interest_coverage(meridian_fy2024)
        assert result.is_valid
        expected = Decimal("30000000") / Decimal("5000000")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_asset_turnover(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.asset_turnover(meridian_fy2024)
        assert result.is_valid
        expected = Decimal("125000000") / Decimal("95000000")
        assert abs(result.value - expected) < Decimal("0.0001")

    def test_missing_field_returns_missing_list(self):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.current_ratio({})  # empty data
        assert not result.is_valid
        assert "total_current_assets" in result.missing
        assert "total_current_liabilities" in result.missing

    def test_division_by_zero_returns_error(self):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        result = calc.current_ratio({
            "total_current_assets": Decimal("5000"),
            "total_current_liabilities": Decimal("0"),
        })
        assert not result.is_valid
        assert result.error is not None
        assert "zero" in result.error.lower()

    def test_calculate_all_returns_all_ratios(self, meridian_fy2024):
        from app.analysis.ratios import FinancialRatioCalculator
        calc = FinancialRatioCalculator()
        results = calc.calculate_all(meridian_fy2024)
        assert len(results) == 9
        # With complete data, all should be valid
        for name, r in results.items():
            assert r.is_valid, f"Expected {name} to be valid but got error: {r.error}, missing: {r.missing}"


# ---------------------------------------------------------------------------
# YoY Trend Tests
# ---------------------------------------------------------------------------

class TestYoYTrend:
    """Year-over-year comparison analysis."""

    def test_revenue_growth(self):
        from app.analysis.ratios import YoYTrendAnalyzer
        analyzer = YoYTrendAnalyzer()
        current = {"revenue": Decimal("125000000")}
        prior = {"revenue": Decimal("110000000")}
        trends = analyzer.compare(current, prior, "FY2024", "FY2023")
        assert "revenue" in trends
        t = trends["revenue"]
        assert t["direction"] == "up"
        assert abs(t["change_pct"] - 13.64) < 0.1

    def test_decline_detected(self):
        from app.analysis.ratios import YoYTrendAnalyzer
        analyzer = YoYTrendAnalyzer()
        trends = analyzer.compare(
            {"net_income": Decimal("10000")},
            {"net_income": Decimal("20000")},
        )
        assert trends["net_income"]["direction"] == "down"

    def test_flat_detected(self):
        from app.analysis.ratios import YoYTrendAnalyzer
        analyzer = YoYTrendAnalyzer()
        trends = analyzer.compare(
            {"revenue": Decimal("100000")},
            {"revenue": Decimal("100000")},
        )
        assert trends["revenue"]["direction"] == "flat"
        assert trends["revenue"]["change_pct"] == 0.0


# ---------------------------------------------------------------------------
# CSV Extraction Tests
# ---------------------------------------------------------------------------

class TestCSVExtraction:
    """Financial data extraction from CSV format."""

    @pytest.mark.asyncio
    async def test_extract_meridian_fy2024_csv(self):
        from app.extraction.normalizer import FinancialDataNormalizer

        normalizer = FinancialDataNormalizer()
        test_rows = [
            {"label": "Total Revenue", "value": "125000000"},
            {"label": "Cost of Goods Sold", "value": "75000000"},
            {"label": "Gross Profit", "value": "50000000"},
            {"label": "Operating Profit (EBIT)", "value": "30000000"},
            {"label": "Interest Expense", "value": "5000000"},
            {"label": "Net Profit", "value": "18750000"},
        ]

        results = await normalizer.extract_from_csv(
            rows=test_rows,
            document_id="test-doc-001",
            entity_name="Meridian Technologies",
            period_label="FY2024",
        )

        assert len(results) == 6

        # Verify extracted values match source exactly
        field_values = {r.field_name: r.value for r in results}
        assert field_values["revenue"] == Decimal("125000000")
        assert field_values["cost_of_goods_sold"] == Decimal("75000000")
        assert field_values["net_income"] == Decimal("18750000")
        assert field_values["operating_profit"] == Decimal("30000000")

    @pytest.mark.asyncio
    async def test_confidence_is_1_for_clean_csv(self):
        from app.extraction.normalizer import FinancialDataNormalizer

        normalizer = FinancialDataNormalizer()
        results = await normalizer.extract_from_csv(
            rows=[{"label": "Net Profit", "value": "18750000"}],
            document_id="test-doc-001",
            entity_name="Test Corp",
            period_label="FY2024",
        )
        assert results[0].confidence == 1.0

    @pytest.mark.asyncio
    async def test_unknown_labels_are_skipped(self):
        from app.extraction.normalizer import FinancialDataNormalizer

        normalizer = FinancialDataNormalizer()
        results = await normalizer.extract_from_csv(
            rows=[
                {"label": "Net Profit", "value": "18750000"},
                {"label": "Random Unknown Field XYZ", "value": "999"},
            ],
            document_id="test-doc-001",
            entity_name="Test Corp",
            period_label="FY2024",
        )
        # Only the known field should be extracted
        assert len(results) == 1
        assert results[0].field_name == "net_income"


# ---------------------------------------------------------------------------
# Financial Analysis Agent Tests (no LLM)
# ---------------------------------------------------------------------------

class TestFinancialAnalysisAgent:
    """End-to-end agent test — no LLM required."""

    @pytest.mark.asyncio
    async def test_analyze_fy2024(self):
        from app.extraction.normalizer import FinancialDataNormalizer, ExtractionResult
        from app.agents.financial_analysis import FinancialAnalysisAgent
        from decimal import Decimal

        # Build extraction records manually (no DB needed)
        def make_record(field, value):
            r = ExtractionResult(
                document_id="doc-001",
                chunk_id=None,
                entity_name="Meridian Technologies",
                period_label="FY2024",
                field_name=field,
                value=Decimal(str(value)),
                unit="USD",
                source_page=None,
                source_sheet=None,
                source_row=field,
                extraction_method="csv_direct",
                confidence=1.0,
            )
            return r

        records = [
            make_record("revenue", 125000000),
            make_record("cost_of_goods_sold", 75000000),
            make_record("gross_profit", 50000000),
            make_record("operating_profit", 30000000),
            make_record("interest_expense", 5000000),
            make_record("net_income", 18750000),
            make_record("total_current_assets", 42000000),
            make_record("total_current_liabilities", 22700000),
            make_record("inventory", 8500000),
            make_record("total_assets", 95000000),
            make_record("total_debt", 35000000),
            make_record("total_equity", 40000000),
        ]

        agent = FinancialAnalysisAgent(llm_service=None)
        finding = await agent.analyze(
            records_current=records,
            entity_name="Meridian Technologies",
            period_label="FY2024",
        )

        # All core ratios should be valid
        assert finding.ratios["current_ratio"]["value"] is not None
        assert finding.ratios["net_profit_margin"]["value"] is not None
        assert finding.ratios["debt_to_equity"]["value"] is not None

        # Interpretation fallback should still work
        assert "Meridian" in finding.interpretation or "deterministic" in finding.interpretation.lower()

    @pytest.mark.asyncio
    async def test_yoy_analysis(self):
        from app.extraction.normalizer import ExtractionResult
        from app.agents.financial_analysis import FinancialAnalysisAgent

        def make_record(field, value, period):
            return ExtractionResult(
                document_id="doc-001", chunk_id=None,
                entity_name="Meridian", period_label=period,
                field_name=field, value=Decimal(str(value)), unit="USD",
                source_page=None, source_sheet=None, source_row=field,
                extraction_method="csv_direct", confidence=1.0,
            )

        records_24 = [make_record("revenue", 125000000, "FY2024"),
                      make_record("net_income", 18750000, "FY2024")]
        records_23 = [make_record("revenue", 110000000, "FY2023"),
                      make_record("net_income", 14625000, "FY2023")]

        agent = FinancialAnalysisAgent(llm_service=None)
        finding = await agent.analyze(
            records_current=records_24,
            entity_name="Meridian",
            period_label="FY2024",
            records_prior=records_23,
            prior_period_label="FY2023",
        )

        assert finding.trends is not None
        assert "revenue" in finding.trends
        assert finding.trends["revenue"]["direction"] == "up"


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
