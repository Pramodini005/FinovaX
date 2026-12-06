import sqlite3
conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()
cur.execute("SELECT original_filename, entity_name, reporting_period FROM documents WHERE original_filename LIKE '%real%' OR entity_name = 'Real World'")
print("Real World docs:")
for r in cur.fetchall():
    print(" ", r)
print("\nUnknown Entity all fields:")
cur.execute("SELECT field_name, value FROM financial_data WHERE entity_name = 'Unknown Entity'")
for r in cur.fetchall():
    print(" ", r)
conn.close()
