"""Write the sample supplier quote as an Excel file from quote.json.

Usage: python3 scripts/make-xlsx.py <quote.json> <out.xlsx>
"""
import json
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

src, out = sys.argv[1], sys.argv[2]
with open(src, encoding="utf-8") as f:
    q = json.load(f)

wb = Workbook()
ws = wb.active
ws.title = "Quotation"
meta = q["meta"]

ws["A1"] = meta["supplier"]
ws["A1"].font = Font(size=14, bold=True, color="1D4F7A")
ws["A2"] = meta["address"]
ws["A3"] = "Fictional supplier, sample document for a product demo"
ws["A3"].font = Font(italic=True, color="666666")
ws["F1"], ws["G1"] = "Quotation No.", meta["number"]
ws["F2"], ws["G2"] = "Date", meta["date"]
ws["F3"], ws["G3"] = "Valid until", meta["validUntil"]
ws["A5"] = f"Prepared for: {meta['customer']}"

headers = ["#", "Description", "CAS No.", "Pack", "Qty", "Unit price (ILS)", "Line total (ILS)"]
head_row = 7
for col, text in enumerate(headers, start=1):
    c = ws.cell(row=head_row, column=col, value=text)
    c.font = Font(bold=True, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor="1D4F7A")

row = head_row
for r in q["rows"]:
    row += 1
    ws.cell(row=row, column=1, value=r["n"])
    ws.cell(row=row, column=2, value=r["description"])
    ws.cell(row=row, column=3, value=r["cas"])
    ws.cell(row=row, column=4, value=r["pack"])
    ws.cell(row=row, column=5, value=r["qty"])
    ws.cell(row=row, column=6, value=r["unit"]).number_format = "#,##0.00"
    ws.cell(row=row, column=7, value=r["total"]).number_format = "#,##0.00"

# Plain values, not formulas, so every viewer shows the same numbers.
for i, (label, value) in enumerate(
    (("Subtotal (ILS)", q["subtotal"]), ("VAT 18%", q["vat"]), ("Total (ILS)", q["total"]))
):
    row = row + 2 if i == 0 else row + 1
    ws.cell(row=row, column=6, value=label).alignment = Alignment(horizontal="right")
    c = ws.cell(row=row, column=7, value=value)
    c.number_format = "#,##0.00"
    if label.startswith("Total"):
        c.font = Font(bold=True)
        ws.cell(row=row, column=6).font = Font(bold=True)

ws.cell(row=row + 2, column=1, value=meta["terms"]).font = Font(color="666666")
for col, width in zip("ABCDEFG", (5, 44, 14, 10, 7, 18, 18)):
    ws.column_dimensions[col].width = width

wb.save(out)
print(f"wrote {out}")
