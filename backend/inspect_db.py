import sqlite3, json

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

print("=== documents entity_name & original_filename ===")
cur.execute("SELECT id, original_filename, entity_name, reporting_period, document_type FROM documents LIMIT 30")
for r in cur.fetchall():
    print(r)

print("\n=== financial_data: ALL distinct entity_names + record count (RAW, unfiltered) ===")
cur.execute("SELECT entity_name, COUNT(*) as cnt FROM financial_data GROUP BY entity_name ORDER BY entity_name")
for r in cur.fetchall():
    print(f"  '{r[0]}' — {r[1]} records")

print("\n=== financial_data sample for Tata Consultancy Services ===")
cur.execute("SELECT entity_name, period_label, field_name, value FROM financial_data WHERE entity_name = 'Tata Consultancy Services' LIMIT 20")
for r in cur.fetchall():
    print(r)

print("\n=== financial_data sample for Google entities ===")
cur.execute("SELECT entity_name, period_label, field_name, value FROM financial_data WHERE entity_name LIKE '%Google%' LIMIT 20")
for r in cur.fetchall():
    print(r)

print("\n=== agent_executions columns ===")
cur.execute("PRAGMA table_info(agent_executions)")
cols = [c[1] for c in cur.fetchall()]
print("Columns:", cols)
cur.execute("SELECT id, workflow_id, agent_name, status FROM agent_executions LIMIT 10")
for r in cur.fetchall():
    print(r)

conn.close()
print("\nDONE")
