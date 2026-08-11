"""
各シートの「ラベルセルとその右隣・下のセル」をマージ範囲考慮で並べる。
空のマージセルにプレースホルダを入れたいので、構造を可視化する。
"""
import openpyxl
from pathlib import Path
import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

ROOT = Path(r"C:\path\to\digikar\Templates")
ORIG = ROOT / "Originals"
OUT = ROOT / "merge_inspect.txt"

files = ORIG.glob("*.xlsx")

with open(OUT, 'w', encoding='utf-8') as out:
    for f in sorted(files):
        out.write(f"\n{'='*80}\n{f.name}\n{'='*80}\n")
        wb = openpyxl.load_workbook(f)
        for ws in wb.worksheets:
            out.write(f"\n[Sheet] {ws.title}\n")
            # for each merged range, print top-left cell and value
            merges = sorted(ws.merged_cells.ranges, key=lambda r: (r.min_row, r.min_col))
            out.write(f"--- Merged ranges ({len(merges)}) with top-left value ---\n")
            for mr in merges:
                top_left = ws.cell(row=mr.min_row, column=mr.min_col)
                v = top_left.value
                vs = '' if v is None else str(v).replace('\n', ' / ')[:80]
                out.write(f"  {mr}  TL={top_left.coordinate}  '{vs}'\n")

print(f"Written {OUT}")
