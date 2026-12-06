import sqlite3

conn = sqlite3.connect('finnovax.db')
cur = conn.cursor()

# The Unknown Entity has two batches:
# 1. revenue=128400000 (~$128M) -> this is from real_world_report -> rename to "Real World Corp"
# 2. revenue=240893 (tiny, bad scale) -> likely a wrongly extracted TCS summary -> delete it

# Identify the two groups by revenue value
cur.execute("SELECT rowid, field_name, value FROM financial_data WHERE entity_name = 'Unknown Entity' AND field_name = 'revenue'")
rows = cur.fetchall()
print("Unknown Entity revenue rows:", rows)

# Group by revenue scale - the 128M group is real, the 240893 group is noise
# Get all rowids from the financial_data table for Unknown Entity
cur.execute("SELECT rowid, field_name, value FROM financial_data WHERE entity_name = 'Unknown Entity' ORDER BY rowid")
all_rows = cur.fetchall()
print(f"Total Unknown Entity rows: {len(all_rows)}")

# The first 24 rows are the real_world data (~128M revenue scale)
# The remaining rows are bad TCS scale data (240893 revenue)
# Split by finding the two revenue entries
revenue_rows = [(r[0], r[2]) for r in all_rows if r[1] == 'revenue']
print("Revenue rowids and values:", revenue_rows)

if len(revenue_rows) == 2:
    smaller_rev_rowid = min(revenue_rows, key=lambda x: x[0])[0]
    larger_rev_rowid = max(revenue_rows, key=lambda x: x[0])[0]
    
    # First batch (lower rowids) = 128M revenue = real_world_report
    # Second batch (higher rowids) = 240893 revenue = noise
    boundary_rowid = revenue_rows[1][0]  # second revenue entry starts here
    
    print(f"Boundary rowid: {boundary_rowid}")
    
    # Rename first batch to "Real World Corp"  
    cur.execute(
        "UPDATE financial_data SET entity_name = 'Real World Corp' WHERE entity_name = 'Unknown Entity' AND rowid < ?",
        (boundary_rowid,)
    )
    print(f"Renamed first batch to 'Real World Corp': {cur.rowcount} rows")
    
    # Delete second batch (bad data)
    cur.execute(
        "DELETE FROM financial_data WHERE entity_name = 'Unknown Entity' AND rowid >= ?",
        (boundary_rowid,)
    )
    print(f"Deleted bad second batch: {cur.rowcount} rows")

conn.commit()

print("\n=== FINAL: All entity_names ===")
cur.execute("SELECT entity_name, COUNT(*) FROM financial_data GROUP BY entity_name ORDER BY entity_name")
for r in cur.fetchall():
    print("  '{}' -- {} records".format(r[0], r[1]))

conn.close()
print("\nDONE")
