import pymupdf
import sys

doc = pymupdf.open(r"finnovaxsynopsis.pdf")
with open("synopsis_text.txt", "w", encoding="utf-8") as f:
    for page in doc:
        f.write(page.get_text())
        f.write("\n--- PAGE BREAK ---\n")
print("Done. Output written to synopsis_text.txt")
