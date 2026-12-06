import sqlite3
conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()
cur.execute("PRAGMA table_info(financial_data)")
for r in cur.fetchall():
    print(r)
conn.close()
