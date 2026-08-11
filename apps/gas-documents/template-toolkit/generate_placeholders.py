"""
オリジナルxlsxを読み込み、特定セルを {{placeholder}} に置換した版を生成する。

入力：Originals/*.xlsx
出力：WithPlaceholders/*.xlsx

ルール：
- セル単位で文字列置換。書式・列幅・マージは保持。
- 各フォームごとに REPLACEMENTS マッピングを定義。
- (セル座標, 元の値, 新しいプレースホルダ文字列) のタプルで指定。元の値が一致しない場合はスキップしてWARN。
"""
import openpyxl
from pathlib import Path
import sys
import io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

ROOT = Path(r"C:\path\to\digikar\Templates")
ORIG = ROOT / "Originals"
OUT = ROOT / "WithPlaceholders"
OUT.mkdir(exist_ok=True)

# 共通フィールド（全フォームで使う）：
# {{patientName}}      患者氏名（漢字）
# {{patientKana}}      患者カナ
# {{birthDate}}        生年月日（例：平成02年01月01日）
# {{age}}              年齢（数値のみ）
# {{patientTel}}       患者電話
# {{patientAddress}}   患者住所
# {{patientZip}}       〒
# {{gender}}           性別（男/女）
# {{recordDate}}       記入日（令和YY年MM月DD日 形式）
# {{doctorName}}       医師氏名
# {{institutionName}}  医療機関名
# {{institutionAddr}}  医療機関所在地
# {{institutionTel}}   医療機関TEL
# {{institutionFax}}   医療機関FAX

# (シート名, セル, 期待される元値, 新値). 規約：
#   expected = 文字列   → 元値が一致する場合のみ置換
#   expected = ""       → 元セルが空の場合のみ書き込み（None or 空文字）
#   expected = None     → 強制上書き（注意して使う）
REPLACEMENTS = {
    "02_主治医意見書_2026年4月改定版.xlsx": [
        # ヘッダ（既存サンプル値を置換）
        ("　表　", "AA1", "令和08年05月02日", "{{recordDate}}"),
        ("　表　", "H3",  "テスト　ヨヤク", "{{patientKana}}"),
        ("　表　", "E4",  "てすと　よやく", "{{patientName}}"),
        ("　表　", "T3",  "", "{{patientZip}}"),       # 〒 (S3) の右隣マージ T3:AE3 — 空セル
        ("　表　", "S4",  "", "{{patientAddress}}"),   # 住所 マージ S4:AE5 — 空セル
        ("　表　", "E6",  "平成02年01月01日", "{{birthDate}}"),
        ("　表　", "P6",  "36", "{{age}}"),
        ("　表　", "V6",  "080-1234-6578", "{{patientTel}}"),
        # 医師・医療機関
        ("　表　", "F9",  "", "{{doctorName}}"),       # 医師氏名 (C9 label) のマージ F9:J9 — 空セル
        ("　表　", "F10", "〇〇内科クリニック", "{{institutionName}}"),
        ("　表　", "V10", "03-0000-0000", "{{institutionTel}}"),
        ("　表　", "G11", "〇〇県〇〇市〇〇町1-2-3 〇〇ビル", "{{institutionAddr}}"),
        ("　表　", "V11", "03-0000-0001", "{{institutionFax}}"),
    ],
    "03_生活習慣病療養計画書_初回_様式9.xlsx": [
        ("初回", "W3",  "(記入日：令和08年05月02日）", "(記入日：{{recordDate}}）"),
        ("初回", "A4",  "患者氏名：てすと　よやく　（女性）", "患者氏名：{{patientName}}　（{{gender}}性）"),
        ("初回", "A5",  "生年月日：平成02年01月01日生（36才）", "生年月日：{{birthDate}}生（{{age}}才）"),
        ("初回", "O43", "〇〇　太郎", "{{doctorName}}"),
    ],
    "04_生活習慣病療養計画書_継続_様式9の2.xlsx": [
        ("継続", "U3",  "(記入日：令和08年05月02日）", "(記入日：{{recordDate}}）"),
        ("継続", "V3",  "（ ）回目", "（{{visitCount}}）回目"),
        ("継続", "A4",  "患者氏名：てすと　よやく　（女性）", "患者氏名：{{patientName}}　（{{gender}}性）"),
        ("継続", "A5",  "生年月日：平成02年01月01日生（36才）", "生年月日：{{birthDate}}生（{{age}}才）"),
        ("継続", "O47", "〇〇　太郎", "{{doctorName}}"),
    ],
    "05_訪問看護指示書_様式16.xlsx": [
        # 様式シート（メイン）
        ("様式", "AT5", "令和　　年　　月　　日", "{{vnFrom}}"),
        ("様式", "BG5", "令和　　年　　月　　日", "{{vnTo}}"),
        ("様式", "AT6", "令和　　年　　月　　日", "{{ivFrom}}"),
        ("様式", "BG6", "令和　　年　　月　　日", "{{ivTo}}"),
        ("様式", "H8",  "テスト　ヨヤク\nてすと　よやく", "{{patientKana}}\n{{patientName}}"),
        ("様式", "AM8", "平成02年01月01日", "{{birthDate}}"),
        ("様式", "BN8", "36", "{{age}}"),
        ("様式", "H10", "", "{{patientAddress}}"),    # 患者住所 (A10:G12 label) のマージ H10:BA12 — 空セル
        ("様式", "BF10", "080-1234-6578", "{{patientTel}}"),
        ("様式", "BQ58", "令和08年05月02日", "{{recordDate}}"),
        ("様式", "AU60", "〇〇内科クリニック", "{{institutionName}}"),
        ("様式", "AU61", "〇〇県〇〇市〇〇町1-2-3 〇〇ビル", "{{institutionAddr}}"),
        ("様式", "AU62", "03-0000-0000", "{{institutionTel}}"),
        ("様式", "AU63", "03-0000-0001", "{{institutionFax}}"),
        ("様式", "AU64", "〇〇　太郎", "{{doctorName}}"),
    ],
}

# 統合テンプレSSへインポート後の最終シート名にリネーム＆不要シート削除。
# キー：原本ファイル名、値：{ 旧シート名 → 新シート名 }
SHEET_RENAMES = {
    "02_主治医意見書_2026年4月改定版.xlsx": {
        "　表　": "主治医意見書_表",
        "　裏　": "主治医意見書_裏",
    },
    "03_生活習慣病療養計画書_初回_様式9.xlsx": {
        "初回": "生活習慣病_初回",
    },
    "04_生活習慣病療養計画書_継続_様式9の2.xlsx": {
        "継続": "生活習慣病_継続",
    },
    "05_訪問看護指示書_様式16.xlsx": {
        "様式": "訪問看護指示書",
    },
}

# このシート名は不要なので削除（旧版や別書式）
SHEETS_TO_DELETE = {
    "05_訪問看護指示書_様式16.xlsx": ["Sheet1"],  # 旧版・別紙様式12
}


def process(filename, replacements):
    src = ORIG / filename
    dst = OUT / filename
    if not src.exists():
        print(f"[SKIP] {filename} not found")
        return
    wb = openpyxl.load_workbook(src)
    print(f"\n=== {filename} ===")
    # 1. プレースホルダ置換（元のシート名で）
    for sheet_name, coord, expected, new_value in replacements:
        if sheet_name not in wb.sheetnames:
            print(f"  [WARN] sheet not found: {sheet_name}")
            continue
        ws = wb[sheet_name]
        cell = ws[coord]
        actual = cell.value
        # 空セル想定（expected=""）：実セルが None または空文字でなければスキップ
        if expected == "":
            if actual not in (None, ""):
                print(f"  [WARN] {sheet_name}!{coord} expected empty but actual={actual!r} — SKIP")
                continue
        elif expected is not None:
            if actual != expected:
                print(f"  [WARN] {sheet_name}!{coord} expected={expected!r} but actual={actual!r} — SKIP")
                continue
        # else expected is None → unconditional overwrite
        cell.value = new_value
        print(f"  [OK]   {sheet_name}!{coord}  {actual!r} → {new_value!r}")
    # 2. 不要シート削除
    for sheet_to_del in SHEETS_TO_DELETE.get(filename, []):
        if sheet_to_del in wb.sheetnames:
            del wb[sheet_to_del]
            print(f"  [DEL]  sheet '{sheet_to_del}' removed")
    # 3. シート名リネーム（最終的に統合テンプレSSで使う名前に揃える）
    for old, new in SHEET_RENAMES.get(filename, {}).items():
        if old in wb.sheetnames:
            wb[old].title = new
            print(f"  [REN]  '{old}' → '{new}'")
        elif new in wb.sheetnames:
            pass  # already renamed (idempotent)
        else:
            print(f"  [WARN] rename skipped: '{old}' not found")
    wb.save(dst)
    print(f"  saved: {dst}")

for filename, replacements in REPLACEMENTS.items():
    process(filename, replacements)

print("\nAll done.")
