import os
import sqlite3
import uuid

base_dir = os.path.dirname(os.path.abspath(__file__))
db_paths = [
    os.path.join(base_dir, 'backend', 'finnovax.db'),
    r'C:\Users\Asus\OneDrive\Desktop\MP\finnovax\backend\finnovax.db'
]

records = [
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

for p in db_paths:
    if not os.path.exists(p):
        continue
    conn = sqlite3.connect(p)
    cur = conn.cursor()
    cur.execute("SELECT id FROM documents WHERE entity_name LIKE '%Meridian%' LIMIT 1")
    row = cur.fetchone()
    doc_id = row[0] if row else str(uuid.uuid4())
    cur.execute("DELETE FROM financial_data WHERE entity_name = ? AND period_label = ?", ('Meridian Technologies', 'FY2021'))
    for f, v, s in records:
        cur.execute("""
            INSERT INTO financial_data (
                id, document_id, entity_name, period_label, field_name, value, unit,
                source_row, extraction_method, confidence, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        """, (str(uuid.uuid4()), doc_id, 'Meridian Technologies', 'FY2021', f, v, 'USD', s, 'csv_direct', 1.0))
    conn.commit()
    conn.close()
    print("Populated FY2021 in:", p)
