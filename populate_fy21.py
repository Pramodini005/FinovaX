"""Update Meridian sample documents and populate FY2021 data."""
import os
import sqlite3
import uuid

base_dir = os.path.dirname(os.path.abspath(__file__))
sample_dir = os.path.join(base_dir, 'data', 'sample_documents')

fy21_txt = """MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2021

MANAGEMENT DISCUSSION & ANALYSIS
FY2021 was an established foundation year for Meridian Technologies. We established our core enterprise product lines in our primary domestic market.
Our Total Revenue reached $68,000,000, demonstrating strong market adoption. Cost of Goods Sold was $30,000,000, generating a Gross Profit of $38,000,000. We successfully controlled our Operating Expenses at $26,000,000, resulting in an Operating Profit of $12,000,000 and a Net Income of $7,000,000.

FINANCIAL POSITION
Our balance sheet remains conservative and healthy. Total Current Assets reached $26,000,000 and Total Assets closed at $78,000,000.
On the liabilities side, Total Current Liabilities were $20,000,000, while Total Liabilities were $46,000,000. Total Debt stood at $30,000,000, leaving a resilient Total Equity position of $32,000,000.
"""

fy22_txt = """MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2022

MANAGEMENT DISCUSSION & ANALYSIS
FY2022 demonstrated consistent acceleration and margin stability for Meridian Technologies.
Total Revenue reached $82,000,000, while Cost of Goods Sold was $36,000,000, generating a Gross Profit of $46,000,000. After Operating Expenses of $30,000,000, Operating Profit was $16,000,000 and Net Income closed at $10,000,000.

FINANCIAL POSITION
Our liquidity remained solid throughout the year. Total Current Assets were $30,000,000 out of Total Assets of $90,000,000.
Total Current Liabilities were reported at $24,000,000, and Total Liabilities at $52,000,000, with Total Debt of $36,000,000. Total Equity ended the year at $38,000,000.
"""

fy23_txt = """MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2023

MANAGEMENT DISCUSSION & ANALYSIS
FY2023 was a year of rapid expansion and high profitability for Meridian Technologies.
Our Total Revenue grew to $105,000,000. Cost of Goods Sold was $44,000,000, giving a Gross Profit of $61,000,000. Operating Expenses were $35,000,000, yielding Operating Profit of $26,000,000 and a record Net Income of $17,000,000.

FINANCIAL POSITION
Our balance sheet expanded substantially. Total Current Assets were $36,000,000 and Total Assets reached $108,000,000.
Total Current Liabilities were $28,000,000, while Total Liabilities were $60,000,000. Total Debt stood at $42,000,000. Total Equity rose to $48,000,000.
"""

fy24_txt = """MERIDIAN TECHNOLOGIES - ANNUAL REPORT FY2024

MANAGEMENT DISCUSSION & ANALYSIS
FY2024 marked top-line expansion alongside substantial investments into new regional markets and infrastructure.
Our Total Revenue reached $125,000,000. Cost of Goods Sold was $52,000,000, resulting in a Gross Profit of $73,000,000. Operating Expenses expanded to $55,000,000, leading to Operating Profit of $18,000,000. Elevated interest expenses of $15,000,000 compressed Net Income to $1,000,000.

FINANCIAL POSITION
Capital expansion increased our asset footprint. We ended the year with Total Current Assets of $42,000,000 and Total Assets of $140,000,000.
On the liabilities side, Total Current Liabilities stood at $35,000,000, while Total Liabilities reached $115,000,000. Total Debt increased to $85,000,000, leaving Total Equity at $25,000,000.

OUTLOOK
We anticipate continued growth in FY2025, targeting a 10% increase in revenue with focused debt reduction.
"""

fy21_csv = """label,value
Total Revenue,68000000
Cost of Goods Sold,30000000
Gross Profit,38000000
Operating Expenses,26000000
Operating Profit,12000000
Interest Expense,2500000
Tax Expense,2500000
Net Income,7000000
Total Current Assets,26000000
Total Current Liabilities,20000000
Inventory,8000000
Cash and Cash Equivalents,12000000
Accounts Receivable,6000000
Total Assets,78000000
Total Liabilities,46000000
Total Debt,30000000
Total Equity,32000000
Operating Cash Flow,14000000
Capital Expenditure,7000000
Depreciation,3000000
"""

with open(os.path.join(sample_dir, 'meridian_annual_report_FY2021.txt'), 'w', encoding='utf-8') as f:
    f.write(fy21_txt)

with open(os.path.join(sample_dir, 'meridian_annual_report_FY2022.txt'), 'w', encoding='utf-8') as f:
    f.write(fy22_txt)

with open(os.path.join(sample_dir, 'meridian_annual_report_FY2023.txt'), 'w', encoding='utf-8') as f:
    f.write(fy23_txt)

with open(os.path.join(sample_dir, 'meridian_annual_report_FY2024.txt'), 'w', encoding='utf-8') as f:
    f.write(fy24_txt)

with open(os.path.join(sample_dir, 'meridian_financials_FY2021.csv'), 'w', encoding='utf-8') as f:
    f.write(fy21_csv)

print("Sample text and CSV documents updated successfully.")

# Now populate FY2021 into finnovax.db for Meridian Technologies
db_path = os.path.join(base_dir, 'backend', 'finnovax.db')
conn = sqlite3.connect(db_path)
cursor = conn.cursor()

# Get document_id from an existing meridian document or create one
cursor.execute("SELECT id FROM documents WHERE entity_name LIKE '%Meridian%' LIMIT 1")
row = cursor.fetchone()
doc_id = row[0] if row else str(uuid.uuid4())

# Delete existing FY2021 for Meridian Technologies if any
cursor.execute("DELETE FROM financial_data WHERE entity_name = ? AND period_label = ?", ('Meridian Technologies', 'FY2021'))

fy21_records = [
    ('revenue', 68000000, 'Total Revenue'),
    ('cost_of_goods_sold', 30000000, 'Cost of Goods Sold'),
    ('gross_profit', 38000000, 'Gross Profit'),
    ('operating_expenses', 26000000, 'Operating Expenses'),
    ('operating_profit', 12000000, 'Operating Profit'),
    ('interest_expense', 2500000, 'Interest Expense'),
    ('tax_expense', 2500000, 'Tax Expense'),
    ('net_income', 7000000, 'Net Income'),
    ('total_current_assets', 26000000, 'Total Current Assets'),
    ('total_current_liabilities', 20000000, 'Total Current Liabilities'),
    ('inventory', 8000000, 'Inventory'),
    ('cash_and_equivalents', 12000000, 'Cash and Cash Equivalents'),
    ('accounts_receivable', 6000000, 'Accounts Receivable'),
    ('total_assets', 78000000, 'Total Assets'),
    ('total_liabilities', 46000000, 'Total Liabilities'),
    ('total_debt', 30000000, 'Total Debt'),
    ('total_equity', 32000000, 'Total Equity'),
    ('operating_cash_flow', 14000000, 'Operating Cash Flow'),
    ('capital_expenditure', 7000000, 'Capital Expenditure'),
    ('depreciation', 3000000, 'Depreciation'),
]

for field, val, source in fy21_records:
    rec_id = str(uuid.uuid4())
    cursor.execute("""
        INSERT INTO financial_data (
            id, document_id, entity_name, period_label, field_name, value, unit,
            source_row, extraction_method, confidence, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    """, (rec_id, doc_id, 'Meridian Technologies', 'FY2021', field, val, 'USD', source, 'csv_direct', 1.0))

conn.commit()
print(f"Inserted {len(fy21_records)} FY2021 records for Meridian Technologies into DB.")
