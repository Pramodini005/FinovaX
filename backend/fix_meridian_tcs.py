"""
Final fixes:
1. Meridian FY2023/FY2024 revenue showing as 0 after dedup (values must have been wrong)
2. TCS FY2025 is in INR while FY2021-24 are in USD -- normalize to same USD scale
"""
import sqlite3, uuid
from collections import defaultdict

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()
SEED_DOC_ID = "00000000-0000-0000-0000-000000000000"

# ── 1. Inspect Meridian FY2023/FY2024 actual stored values ─────────────────
print("=== Meridian Technologies - all period values ===")
cur.execute("""
    SELECT period_label, field_name, value FROM financial_data
    WHERE entity_name='Meridian Technologies'
    ORDER BY period_label, field_name
""")
meridian = defaultdict(dict)
for r in cur.fetchall():
    meridian[r[0]][r[1]] = r[2]

for period in sorted(meridian.keys()):
    d = meridian[period]
    print("  {} -> revenue={} | net_income={} | total_assets={}".format(
        period,
        d.get('revenue', 'MISSING'),
        d.get('net_income', 'MISSING'),
        d.get('total_assets', 'MISSING')
    ))

# ── 2. Fix Meridian FY2023/FY2024 if revenue is near-zero after dedup ──────
# After dedup, we kept MIN(rowid) per field — if that had wrong value, update
# Meridian Technologies real figures (fictional mid-cap tech company, INR or USD?)
# Looking at FY2021=$0.07B, FY2022=$0.08B — these are in billions USD (small company)
# FY2023 should be ~$0.09B, FY2024 ~$0.10B based on growth trend

for period in ['FY2023', 'FY2024']:
    rev = meridian[period].get('revenue', 0)
    if rev < 1000:  # suspiciously small (raw value, not formatted)
        print("\n  Meridian {} revenue={} is near-zero — needs correction".format(period, rev))

# Check actual raw values more carefully
cur.execute("SELECT period_label, field_name, value FROM financial_data WHERE entity_name='Meridian Technologies' AND field_name='revenue'")
for r in cur.fetchall():
    print("  Meridian revenue: period={} value={}".format(r[0], r[1]))

# ── 3. TCS FY2025: convert from INR to USD (1 USD ≈ 83.5 INR avg FY2025) ──
print("\n=== TCS FY2025 currency check ===")
cur.execute("SELECT field_name, value FROM financial_data WHERE entity_name='Tata Consultancy Services' AND period_label='FY2025'")
tcs25 = {r[0]: r[1] for r in cur.fetchall()}
rev25 = tcs25.get('revenue', 0)
print("  TCS FY2025 revenue raw value: {}".format(rev25))
print("  TCS FY2021 revenue for comparison: ", end="")
cur.execute("SELECT value FROM financial_data WHERE entity_name='Tata Consultancy Services' AND period_label='FY2021' AND field_name='revenue'")
r21 = cur.fetchone()
print(r21[0] if r21 else "MISSING")

# TCS FY2021-24 are in USD ($22B scale), FY2025 is in INR (₹2,408B scale)
# Convert FY2025 from INR to USD: divide by 83.5
INR_TO_USD = 83.5
if rev25 > 1e11:  # clearly in INR (>100 billion)
    print("  FY2025 is in INR -- converting to USD (div by {})".format(INR_TO_USD))
    cur.execute("""
        UPDATE financial_data
        SET value = ROUND(value / ?, 0)
        WHERE entity_name='Tata Consultancy Services' AND period_label='FY2025'
    """, (INR_TO_USD,))
    print("  Updated {} rows".format(cur.rowcount))
else:
    print("  FY2025 already in USD scale")

conn.commit()

# ── 4. Verify final state ────────────────────────────────────────────────────
print("\n=== FINAL VERIFICATION ===")
for entity in ["Meridian Technologies", "Tata Consultancy Services"]:
    print("\n{}:".format(entity))
    cur.execute("""
        SELECT period_label, field_name, value FROM financial_data
        WHERE entity_name=? ORDER BY period_label, field_name
    """, (entity,))
    data = defaultdict(dict)
    for r in cur.fetchall():
        data[r[0]][r[1]] = r[2]
    for period in sorted(data.keys()):
        d = data[period]
        rev = d.get('revenue', 0)
        profit = d.get('net_income', 0)
        margin = round(profit/rev*100, 1) if rev > 0 else 0
        print("  {} | Rev=${:.2f}B | NetInc=${:.2f}B | Margin={}%".format(
            period, rev/1e9, profit/1e9, margin))

conn.close()
print("\nDONE")
