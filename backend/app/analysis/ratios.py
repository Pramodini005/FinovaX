"""Deterministic financial ratio calculations.

ALL calculations are pure Python / Decimal arithmetic.
The LLM NEVER calculates numbers — it only interprets results.

Each method returns a RatioResult with:
  - value: the computed ratio (or None if inputs missing/invalid)
  - formula: human-readable formula string
  - inputs: the exact values used
  - error: explanation if calculation failed
  - missing: list of missing field names
"""

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional


@dataclass
class RatioResult:
    """Result of a single ratio calculation."""
    name: str
    value: Optional[Decimal]
    formula: str
    inputs: dict[str, Decimal] = field(default_factory=dict)
    error: Optional[str] = None
    missing: list[str] = field(default_factory=list)
    unit: str = "ratio"

    @property
    def is_valid(self) -> bool:
        return self.value is not None

    def rounded(self, places: int = 4) -> Optional[Decimal]:
        if self.value is None:
            return None
        return self.value.quantize(Decimal(10) ** -places, rounding=ROUND_HALF_UP)

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "value": float(self.value) if self.value is not None else None,
            "value_rounded": float(self.rounded(4)) if self.value is not None else None,
            "formula": self.formula,
            "inputs": {k: float(v) for k, v in self.inputs.items()},
            "error": self.error,
            "missing": self.missing,
            "unit": self.unit,
        }


class FinancialRatioCalculator:
    """Deterministic financial ratio calculations.

    Usage:
        data = {"total_current_assets": Decimal("4200"), ...}
        calc = FinancialRatioCalculator()
        result = calc.current_ratio(data)
    """

    def _get(self, data: dict, *keys: str) -> tuple[Optional[Decimal], list[str]]:
        """Fetch required fields, return (values_tuple_or_None, missing_list)."""
        values = []
        missing = []
        for key in keys:
            val = data.get(key)
            if val is None:
                missing.append(key)
            else:
                values.append(Decimal(str(val)))
        if missing:
            return None, missing
        return tuple(values), []

    # ------------------------------------------------------------------
    # Liquidity Ratios
    # ------------------------------------------------------------------

    def current_ratio(self, data: dict) -> RatioResult:
        """Current Assets / Current Liabilities"""
        vals, missing = self._get(data, "total_current_assets", "total_current_liabilities")
        if missing:
            return RatioResult("current_ratio", None,
                               "Current Assets / Current Liabilities", missing=missing)
        ca, cl = vals
        if cl == 0:
            return RatioResult("current_ratio", None,
                               "Current Assets / Current Liabilities",
                               inputs={"total_current_assets": ca, "total_current_liabilities": cl},
                               error="Division by zero: current liabilities = 0")
        return RatioResult(
            "current_ratio",
            ca / cl,
            "Current Assets / Current Liabilities",
            inputs={"total_current_assets": ca, "total_current_liabilities": cl},
        )

    def quick_ratio(self, data: dict) -> RatioResult:
        """(Current Assets - Inventory) / Current Liabilities"""
        vals, missing = self._get(
            data, "total_current_assets", "inventory", "total_current_liabilities"
        )
        if missing:
            return RatioResult("quick_ratio", None,
                               "(Current Assets - Inventory) / Current Liabilities",
                               missing=missing)
        ca, inv, cl = vals
        if cl == 0:
            return RatioResult("quick_ratio", None,
                               "(Current Assets - Inventory) / Current Liabilities",
                               inputs={"total_current_assets": ca, "inventory": inv,
                                       "total_current_liabilities": cl},
                               error="Division by zero: current liabilities = 0")
        return RatioResult(
            "quick_ratio",
            (ca - inv) / cl,
            "(Current Assets - Inventory) / Current Liabilities",
            inputs={"total_current_assets": ca, "inventory": inv,
                    "total_current_liabilities": cl},
        )

    # ------------------------------------------------------------------
    # Profitability Ratios
    # ------------------------------------------------------------------

    def net_profit_margin(self, data: dict) -> RatioResult:
        """Net Income / Revenue × 100"""
        vals, missing = self._get(data, "net_income", "revenue")
        if missing:
            return RatioResult("net_profit_margin", None,
                               "Net Income / Revenue × 100", missing=missing, unit="%")
        ni, rev = vals
        if rev == 0:
            return RatioResult("net_profit_margin", None,
                               "Net Income / Revenue × 100",
                               inputs={"net_income": ni, "revenue": rev},
                               error="Division by zero: revenue = 0", unit="%")
        return RatioResult(
            "net_profit_margin",
            (ni / rev) * Decimal("100"),
            "Net Income / Revenue × 100",
            inputs={"net_income": ni, "revenue": rev},
            unit="%",
        )

    def gross_profit_margin(self, data: dict) -> RatioResult:
        """Gross Profit / Revenue × 100"""
        # Try direct gross_profit first; otherwise compute from revenue - COGS
        gp = data.get("gross_profit")
        rev = data.get("revenue")
        cogs = data.get("cost_of_goods_sold")

        if gp is None and (rev is None or cogs is None):
            return RatioResult("gross_profit_margin", None,
                               "Gross Profit / Revenue × 100",
                               missing=["gross_profit", "revenue", "cost_of_goods_sold"],
                               unit="%")
        if rev is None:
            return RatioResult("gross_profit_margin", None,
                               "Gross Profit / Revenue × 100",
                               missing=["revenue"], unit="%")

        rev_d = Decimal(str(rev))
        if gp is not None:
            gp_d = Decimal(str(gp))
        else:
            gp_d = Decimal(str(rev)) - Decimal(str(cogs))

        if rev_d == 0:
            return RatioResult("gross_profit_margin", None,
                               "Gross Profit / Revenue × 100",
                               inputs={"gross_profit": gp_d, "revenue": rev_d},
                               error="Division by zero: revenue = 0", unit="%")

        return RatioResult(
            "gross_profit_margin",
            (gp_d / rev_d) * Decimal("100"),
            "Gross Profit / Revenue × 100",
            inputs={"gross_profit": gp_d, "revenue": rev_d},
            unit="%",
        )

    def return_on_assets(self, data: dict) -> RatioResult:
        """Net Income / Total Assets × 100"""
        vals, missing = self._get(data, "net_income", "total_assets")
        if missing:
            return RatioResult("return_on_assets", None,
                               "Net Income / Total Assets × 100", missing=missing, unit="%")
        ni, ta = vals
        if ta == 0:
            return RatioResult("return_on_assets", None,
                               "Net Income / Total Assets × 100",
                               inputs={"net_income": ni, "total_assets": ta},
                               error="Division by zero: total_assets = 0", unit="%")
        return RatioResult(
            "return_on_assets",
            (ni / ta) * Decimal("100"),
            "Net Income / Total Assets × 100",
            inputs={"net_income": ni, "total_assets": ta},
            unit="%",
        )

    def return_on_equity(self, data: dict) -> RatioResult:
        """Net Income / Total Equity × 100"""
        vals, missing = self._get(data, "net_income", "total_equity")
        if missing:
            return RatioResult("return_on_equity", None,
                               "Net Income / Total Equity × 100", missing=missing, unit="%")
        ni, eq = vals
        if eq == 0:
            return RatioResult("return_on_equity", None,
                               "Net Income / Total Equity × 100",
                               inputs={"net_income": ni, "total_equity": eq},
                               error="Division by zero: total_equity = 0", unit="%")
        return RatioResult(
            "return_on_equity",
            (ni / eq) * Decimal("100"),
            "Net Income / Total Equity × 100",
            inputs={"net_income": ni, "total_equity": eq},
            unit="%",
        )

    # ------------------------------------------------------------------
    # Solvency / Leverage Ratios
    # ------------------------------------------------------------------

    def debt_to_equity(self, data: dict) -> RatioResult:
        """Total Debt / Total Equity"""
        vals, missing = self._get(data, "total_debt", "total_equity")
        if missing:
            return RatioResult("debt_to_equity", None,
                               "Total Debt / Total Equity", missing=missing)
        debt, eq = vals
        if eq == 0:
            return RatioResult("debt_to_equity", None,
                               "Total Debt / Total Equity",
                               inputs={"total_debt": debt, "total_equity": eq},
                               error="Division by zero: total_equity = 0")
        return RatioResult(
            "debt_to_equity",
            debt / eq,
            "Total Debt / Total Equity",
            inputs={"total_debt": debt, "total_equity": eq},
        )

    def interest_coverage(self, data: dict) -> RatioResult:
        """Operating Profit (EBIT) / Interest Expense"""
        ebit = (
            data["operating_profit"]
            if data.get("operating_profit") is not None
            else data.get("ebit")
        )
        interest = data.get("interest_expense")

        missing = []
        if ebit is None:
            missing.append("operating_profit/ebit")
        if interest is None:
            missing.append("interest_expense")
        if missing:
            return RatioResult("interest_coverage", None,
                               "EBIT / Interest Expense", missing=missing)

        ebit_d = Decimal(str(ebit))
        int_d = Decimal(str(interest))

        if int_d == 0:
            return RatioResult("interest_coverage", None,
                               "EBIT / Interest Expense",
                               inputs={"ebit": ebit_d, "interest_expense": int_d},
                               error="Division by zero: interest_expense = 0")
        return RatioResult(
            "interest_coverage",
            ebit_d / int_d,
            "EBIT / Interest Expense",
            inputs={"ebit": ebit_d, "interest_expense": int_d},
        )

    # ------------------------------------------------------------------
    # Efficiency Ratios
    # ------------------------------------------------------------------

    def asset_turnover(self, data: dict) -> RatioResult:
        """Revenue / Total Assets"""
        vals, missing = self._get(data, "revenue", "total_assets")
        if missing:
            return RatioResult("asset_turnover", None,
                               "Revenue / Total Assets", missing=missing)
        rev, ta = vals
        if ta == 0:
            return RatioResult("asset_turnover", None,
                               "Revenue / Total Assets",
                               inputs={"revenue": rev, "total_assets": ta},
                               error="Division by zero: total_assets = 0")
        return RatioResult(
            "asset_turnover",
            rev / ta,
            "Revenue / Total Assets",
            inputs={"revenue": rev, "total_assets": ta},
        )

    # ------------------------------------------------------------------
    # Convenience: calculate all ratios at once
    # ------------------------------------------------------------------

    def calculate_all(self, data: dict) -> dict[str, RatioResult]:
        """Calculate all supported ratios from a flat data dict.

        Args:
            data: {field_name: numeric_value} mapping

        Returns:
            {ratio_name: RatioResult}
        """
        return {
            "current_ratio":       self.current_ratio(data),
            "quick_ratio":         self.quick_ratio(data),
            "net_profit_margin":   self.net_profit_margin(data),
            "gross_profit_margin": self.gross_profit_margin(data),
            "return_on_assets":    self.return_on_assets(data),
            "return_on_equity":    self.return_on_equity(data),
            "debt_to_equity":      self.debt_to_equity(data),
            "interest_coverage":   self.interest_coverage(data),
            "asset_turnover":      self.asset_turnover(data),
        }


class YoYTrendAnalyzer:
    """Year-over-year trend analysis from two period data dicts."""

    def compare(
        self,
        current: dict,
        prior: dict,
        current_label: str = "Current",
        prior_label: str = "Prior",
    ) -> dict[str, dict]:
        """Compare financial metrics across two periods.

        Returns a dict of {field: {current, prior, change, change_pct, direction}}
        """
        all_fields = set(current.keys()) | set(prior.keys())
        trends = {}

        for field in all_fields:
            cur_val = current.get(field)
            pri_val = prior.get(field)

            if cur_val is None and pri_val is None:
                continue

            cur_d = Decimal(str(cur_val)) if cur_val is not None else None
            pri_d = Decimal(str(pri_val)) if pri_val is not None else None

            change = None
            change_pct = None
            direction = "unknown"

            if cur_d is not None and pri_d is not None:
                change = cur_d - pri_d
                if pri_d != 0:
                    change_pct = (change / abs(pri_d)) * Decimal("100")
                direction = "up" if change > 0 else ("down" if change < 0 else "flat")

            trends[field] = {
                current_label: float(cur_d) if cur_d is not None else None,
                prior_label: float(pri_d) if pri_d is not None else None,
                "change": float(change) if change is not None else None,
                "change_pct": float(change_pct.quantize(Decimal("0.01")))
                              if change_pct is not None else None,
                "direction": direction,
            }

        return trends
