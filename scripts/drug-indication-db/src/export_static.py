"""SQLiteデータベースからGitHub Pages用の静的JSONファイルを生成する."""
import json
import sqlite3
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DB_PATH = DATA_DIR / "drug_indication.db"
DOCS_DIR = Path(__file__).resolve().parent.parent / "docs"
API_DIR = DOCS_DIR / "api"


def export():
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    c = conn.cursor()

    # 出力ディレクトリ作成
    API_DIR.mkdir(parents=True, exist_ok=True)
    (API_DIR / "drugs").mkdir(exist_ok=True)
    (API_DIR / "byomei").mkdir(exist_ok=True)

    # --- 0. 販売名マップ構築 ---
    brand_map = {}  # yj_code -> [brand_names]
    try:
        c.execute("SELECT yj_code, brand_name, brand_kana FROM brand_name")
        for row in c.fetchall():
            yj = row["yj_code"]
            if yj not in brand_map:
                brand_map[yj] = []
            brand_map[yj].append({"name": row["brand_name"], "kana": row["brand_kana"]})
    except Exception:
        pass  # brand_nameテーブルがない場合はスキップ

    # --- 0b. 安全性マップ（drug_safetyテーブルが存在する場合のみ） ---
    safety_map: dict = {}
    try:
        c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='drug_safety'")
        if c.fetchone():
            c.execute("SELECT * FROM drug_safety WHERE error IS NULL OR error = ''")
            for row in c.fetchall():
                d = dict(row)
                for fld in (
                    "regulatory_classification", "tags",
                    "contraindicated_drugs", "contraindicated_drug_names_flat",
                ):
                    if d.get(fld):
                        try:
                            d[fld] = json.loads(d[fld])
                        except Exception:
                            pass
                safety_map[d["yj_code"]] = d
    except Exception:
        pass

    # --- 1. 薬剤一覧（販売名+軽量safety付き） ---
    c.execute("SELECT yj_code, name, generic_name, category FROM drug ORDER BY category, name")
    drugs = []
    for row in c.fetchall():
        d = dict(row)
        d["brands"] = brand_map.get(d["yj_code"], [])
        s = safety_map.get(d["yj_code"])
        if s:
            d["safety_tags"] = s.get("tags") or []
            d["has_safety"] = True
            d["contraindicated_count"] = len(s.get("contraindicated_drug_names_flat") or [])
        else:
            d["safety_tags"] = []
            d["has_safety"] = False
            d["contraindicated_count"] = 0
        drugs.append(d)
    write_json(API_DIR / "drugs.json", drugs)

    # --- 2. 各薬剤の適応病名 ---
    for drug in drugs:
        yj = drug["yj_code"]
        c.execute("""
            SELECT b.code, b.name, b.kana, b.icd10
            FROM indication i
            JOIN byomei b ON i.byomei_code = b.code
            WHERE i.yj_code = ?
            ORDER BY b.name
        """, (yj,))
        indications = [dict(row) for row in c.fetchall()]
        write_json(API_DIR / "drugs" / f"{yj}.json", {
            "drug": drug,
            "indications": indications,
        })

    # --- 3. 病名→薬剤の逆引きインデックス ---
    c.execute("""
        SELECT DISTINCT b.code, b.name, b.kana, b.icd10
        FROM indication i
        JOIN byomei b ON i.byomei_code = b.code
        ORDER BY b.name
    """)
    byomei_list = [dict(row) for row in c.fetchall()]
    write_json(API_DIR / "byomei.json", byomei_list)

    for byo in byomei_list:
        code = byo["code"]
        c.execute("""
            SELECT d.yj_code, d.name, d.generic_name, d.category
            FROM indication i
            JOIN drug d ON i.yj_code = d.yj_code
            WHERE i.byomei_code = ?
            ORDER BY d.category, d.name
        """, (code,))
        drug_list = [dict(row) for row in c.fetchall()]
        write_json(API_DIR / "byomei" / f"{code}.json", {
            "byomei": byo,
            "drugs": drug_list,
        })

    # --- 4. 全マッピングのフラットテーブル（検索用） ---
    c.execute("""
        SELECT d.yj_code, d.name as drug_name, d.generic_name, d.category,
               b.code as byomei_code, b.name as byomei_name, b.icd10
        FROM indication i
        JOIN drug d ON i.yj_code = d.yj_code
        JOIN byomei b ON i.byomei_code = b.code
        ORDER BY d.name, b.name
    """)
    all_mappings = [dict(row) for row in c.fetchall()]
    write_json(API_DIR / "mappings.json", all_mappings)

    # --- 5. 統計 ---
    c.execute("SELECT COUNT(*) FROM drug")
    drug_count = c.fetchone()[0]
    c.execute("SELECT COUNT(*) FROM indication")
    indication_count = c.fetchone()[0]
    c.execute("SELECT COUNT(DISTINCT yj_code) FROM indication")
    mapped_drug_count = c.fetchone()[0]
    c.execute("SELECT category, COUNT(*) as count FROM drug GROUP BY category ORDER BY count DESC")
    categories = [dict(row) for row in c.fetchall()]

    write_json(API_DIR / "stats.json", {
        "drug_count": drug_count,
        "indication_count": indication_count,
        "mapped_drug_count": mapped_drug_count,
        "byomei_with_drugs": len(byomei_list),
        "categories": categories,
        "safety_count": len(safety_map),
    })

    # --- 6. 詳細safety（薬剤ごと） ---
    SAFETY_DIR = API_DIR / "safety"
    SAFETY_DIR.mkdir(exist_ok=True)
    for yj, s in safety_map.items():
        out = {k: v for k, v in s.items() if v is not None}
        write_json(SAFETY_DIR / f"{yj}.json", out)

    # --- 7. interactions.json（Chrome拡張の禁忌チェック用） ---
    interactions = {}
    for yj, s in safety_map.items():
        names = s.get("contraindicated_drug_names_flat") or []
        if names:
            interactions[yj] = {
                "brand_name": s.get("brand_name"),
                "contraindicated": names,
                "groups": s.get("contraindicated_drugs") or [],
            }
    write_json(API_DIR / "interactions.json", interactions)

    # --- 8. name-index.json（販売名・一般名 → yj_code 逆引き、Chrome拡張用） ---
    def normalize(s: str) -> str:
        if not s:
            return ""
        return s.strip().lower()

    name_index: dict = {}

    def add_name(name, yj):
        n = normalize(name)
        if not n:
            return
        name_index.setdefault(n, [])
        if yj not in name_index[n]:
            name_index[n].append(yj)

    for d in drugs:
        add_name(d.get("name"), d["yj_code"])
        add_name(d.get("generic_name"), d["yj_code"])
        for b in d.get("brands", []):
            add_name(b.get("name"), d["yj_code"])
            add_name(b.get("kana"), d["yj_code"])
    write_json(API_DIR / "name-index.json", name_index)

    conn.close()

    print(f"エクスポート完了:")
    print(f"  薬剤数: {drug_count}")
    print(f"  マッピング数: {indication_count}")
    print(f"  適応病名数: {len(byomei_list)}")
    print(f"  安全性情報: {len(safety_map)}件")
    print(f"  併用禁忌マップ: {len(interactions)}件")
    print(f"  名称インデックス: {len(name_index)}件")
    print(f"  出力先: {API_DIR}")


def write_json(path: Path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


if __name__ == "__main__":
    export()
