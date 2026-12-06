import sqlite3

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

print("=== Google financial_data records ===")
cur.execute("SELECT entity_name, period_label, field_name, value FROM financial_data WHERE entity_name = 'Google' ORDER BY period_label, field_name")
rows = cur.fetchall()
for r in rows:
    print("  period={} | field={} | value={}".format(r[1], r[2], r[3]))

print("\n=== Total Google records: {} ===".format(len(rows)))

print("\n=== Google periods ===")
cur.execute("SELECT DISTINCT period_label FROM financial_data WHERE entity_name = 'Google' ORDER BY period_label")
for r in cur.fetchall():
    print("  ", r[0])

print("\n=== Google documents uploaded ===")
cur.execute("SELECT original_filename, entity_name, reporting_period, document_type, status FROM documents WHERE original_filename LIKE '%google%' OR original_filename LIKE '%Google%' OR entity_name LIKE '%Google%' OR entity_name LIKE '%google%'")
for r in cur.fetchall():
    print("  ", r)

conn.close()
