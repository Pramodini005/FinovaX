import sqlite3

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

print("=== Documents with 'Real World' entity ===")
cur.execute("""
    SELECT id, original_filename, filename, entity_name, reporting_period, document_type, status
    FROM documents
    WHERE entity_name LIKE '%Real%' OR original_filename LIKE '%real%'
""")
for r in cur.fetchall():
    print("  id:", r[0])
    print("  original_filename:", r[1])
    print("  filename:", r[2])
    print("  entity_name:", r[3])
    print("  reporting_period:", r[4])
    print("  document_type:", r[5])
    print("  status:", r[6])
    print()

print("=== Financial data for Real World Corp ===")
cur.execute("""
    SELECT period_label, field_name, value FROM financial_data
    WHERE entity_name = 'Real World Corp' AND period_label = 'FY2025'
    ORDER BY field_name
""")
for r in cur.fetchall():
    print("  {} = {}".format(r[1], r[2]))

conn.close()
