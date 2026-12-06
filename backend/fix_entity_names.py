"""Fix entity names in financial_data to be clean and canonical."""
import sqlite3

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

print("=== BEFORE: All entity_names ===")
cur.execute("SELECT entity_name, COUNT(*) FROM financial_data GROUP BY entity_name ORDER BY entity_name")
for r in cur.fetchall():
    print("  '{}' -- {} records".format(r[0], r[1]))

# Merge rules: (old_name, canonical_name)
merge_rules = [
    ("Tcs Ancials Copy",            "Tata Consultancy Services"),
    ("Tcs Ancials",                 "Tata Consultancy Services"),
    ("Tcs Ovax Style Copy",         "Tata Consultancy Services"),
    ("Tcs Ovax Style",              "Tata Consultancy Services"),
    ("Tcs Summ Y",                  "Tata Consultancy Services"),
    ("Tcs Ancial Intelligence Set", "Tata Consultancy Services"),
    ("Readme Ovax Tcs Corpus",      "Tata Consultancy Services"),
    ("Google Canonical Ancials",    "Google"),
    ("Google Master Ancials",       "Google"),
]

for old_name, new_name in merge_rules:
    cur.execute(
        "UPDATE financial_data SET entity_name = ? WHERE entity_name = ?",
        (new_name, old_name)
    )
    print("  Merged '{}' -> '{}' ({} rows)".format(old_name, new_name, cur.rowcount))

print("\n=== 'Unknown Entity' periods & sample fields ===")
cur.execute("SELECT DISTINCT period_label FROM financial_data WHERE entity_name = 'Unknown Entity'")
unknown_periods = [r[0] for r in cur.fetchall()]
print("Periods:", unknown_periods)
cur.execute("SELECT period_label, field_name, value FROM financial_data WHERE entity_name = 'Unknown Entity' LIMIT 15")
for r in cur.fetchall():
    print("  ", r)

conn.commit()

print("\n=== AFTER: All entity_names ===")
cur.execute("SELECT entity_name, COUNT(*) FROM financial_data GROUP BY entity_name ORDER BY entity_name")
for r in cur.fetchall():
    print("  '{}' -- {} records".format(r[0], r[1]))

conn.close()
print("\nDONE")
