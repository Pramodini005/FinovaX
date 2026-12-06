"""Full audit of all entities in financial_data."""
import sqlite3
from collections import defaultdict

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

REQUIRED_FIELDS = [
    "revenue", "gross_profit", "operating_expenses", "operating_profit",
    "net_income", "total_assets", "total_liabilities", "total_equity",
    "total_debt", "cash_and_equivalents", "ebit", "ebitda",
    "cost_of_goods_sold", "interest_expense", "tax_expense",
    "operating_cash_flow", "capital_expenditure", "depreciation"
]

cur.execute("SELECT DISTINCT entity_name FROM financial_data ORDER BY entity_name")
entities = [r[0] for r in cur.fetchall()]

for entity in entities:
    print("\n" + "="*70)
    print("ENTITY: {}".format(entity))
    print("="*70)

    cur.execute("""
        SELECT period_label, field_name, value
        FROM financial_data WHERE entity_name = ?
        ORDER BY period_label, field_name
    """, (entity,))
    rows = cur.fetchall()

    # Group by period
    by_period = defaultdict(dict)
    for r in rows:
        by_period[r[0]][r[1]] = r[2]

    periods = sorted(by_period.keys())
    print("Periods: {}".format(periods))
    print("Total records: {}".format(len(rows)))

    # Check duplicates
    cur.execute("""
        SELECT period_label, field_name, COUNT(*) as cnt
        FROM financial_data WHERE entity_name = ?
        GROUP BY period_label, field_name
        HAVING cnt > 1
    """, (entity,))
    dups = cur.fetchall()
    if dups:
        print("DUPLICATES FOUND: {}".format(dups))
    else:
        print("Duplicates: None")

    # Check missing required fields per period
    for period in periods:
        fields = by_period[period]
        missing = [f for f in REQUIRED_FIELDS if f not in fields]
        rev = fields.get("revenue", 0)
        profit = fields.get("net_income", 0)
        margin = round(profit/rev*100, 1) if rev > 0 else 0
        assets = fields.get("total_assets", 0)
        debt = fields.get("total_debt", 0)
        print("  {} | Rev=${:.1f}B | NetInc=${:.1f}B | Margin={}% | Assets=${:.1f}B | Debt=${:.1f}B | Fields={}/{}{}".format(
            period,
            rev/1e9, profit/1e9, margin,
            assets/1e9, debt/1e9,
            len(fields), len(REQUIRED_FIELDS),
            " | MISSING: {}".format(missing) if missing else " [OK]"
        ))

conn.close()
print("\nAUDIT COMPLETE")
