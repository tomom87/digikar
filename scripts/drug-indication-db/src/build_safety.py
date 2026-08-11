"""drug_indication.dbの全薬剤に対しPMDA電子添文から安全性情報を取得しDBに格納。

戦略:
  1. brand_name テーブルから (yj_code, brand_name, master_yj9, master_yj7) を取得
  2. master_yj9 でグルーピング（同じ master_yj9 = 同じ電子添文）して代表販売名を選ぶ
  3. Playwrightセッション1回で全件処理（PMDAページのリロード回避）
  4. 各 master_yj9 で PMDA を販売名検索 → XML URLを取得 → ZIP DL → パース
  5. drug_safety テーブルへ UPSERT。再開可能（既処理はスキップ）。

実行:
  python src/build_safety.py --limit 10        # テスト10件
  python src/build_safety.py                   # 全件（数時間）
  python src/build_safety.py --resume          # 既存スキップで継続
  python src/build_safety.py --query アムロジン  # 特定薬剤のみ
"""
from __future__ import annotations

import argparse
import io
import json
import re
import sqlite3
import sys
import time
import traceback
import zipfile
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "drug_indication.db"
CACHE_DIR = ROOT / "data" / "pmda_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# fetch_safety.py の抽出ロジックを再利用
sys.path.insert(0, str(ROOT / "src"))
from fetch_safety import parse_eleaflet  # noqa: E402

DDL = """
CREATE TABLE IF NOT EXISTS drug_safety (
    yj_code TEXT PRIMARY KEY,
    master_yj9 TEXT,
    master_yj7 TEXT,
    pmda_xml_url TEXT,
    brand_name TEXT,
    therapeutic_classification TEXT,
    regulatory_classification TEXT,         -- JSON配列
    tags TEXT,                              -- JSON配列 [{label, color, preview?}]
    contraindications TEXT,
    contraindicated_drugs TEXT,             -- JSON [{groups, symptoms, mechanism}]
    contraindicated_drug_names_flat TEXT,   -- JSON配列（拡張で名前マッチ用）
    precautions_for_combination TEXT,
    complications_or_history TEXT,
    use_in_elderly TEXT,
    renal_impairment TEXT,
    hepatic_impairment TEXT,
    use_in_pregnant TEXT,
    use_in_nursing TEXT,
    pediatric_use TEXT,
    important_precautions TEXT,
    fetched_at TEXT,
    error TEXT
);
CREATE INDEX IF NOT EXISTS idx_drug_safety_yj9 ON drug_safety(master_yj9);
CREATE INDEX IF NOT EXISTS idx_drug_safety_yj7 ON drug_safety(master_yj7);
"""


def init_db(con: sqlite3.Connection) -> None:
    con.executescript(DDL)
    con.commit()


def load_targets(con: sqlite3.Connection, query: str | None = None) -> list[dict]:
    """安全性取得対象のリストを (yj_code, brand_name, master_yj9, master_yj7) で返す。

    重複する master_yj9 は1件に絞り、 yj_code は brand_name の最初の出現を採用。
    """
    sql = """
        SELECT b.yj_code, b.brand_name, b.master_yj9, b.master_yj7
        FROM brand_name b
        WHERE b.master_yj9 IS NOT NULL AND b.master_yj9 != ''
    """
    if query:
        sql += " AND b.brand_name LIKE ?"
        rows = con.execute(sql, (f"%{query}%",)).fetchall()
    else:
        rows = con.execute(sql).fetchall()

    seen: set[str] = set()
    targets: list[dict] = []
    for r in rows:
        yj_code, brand, yj9, yj7 = r["yj_code"], r["brand_name"], r["master_yj9"], r["master_yj7"]
        if yj9 in seen:
            continue
        seen.add(yj9)
        targets.append({
            "yj_code": yj_code,
            "brand_name": brand,
            "master_yj9": yj9,
            "master_yj7": yj7,
        })
    return targets


def already_done_yj9s(con: sqlite3.Connection) -> set[str]:
    """drug_safety に「成功」もしくは「明示的失敗」で記録済みの master_yj9 セット。"""
    return {
        r[0] for r in con.execute(
            "SELECT master_yj9 FROM drug_safety "
            "WHERE master_yj9 IS NOT NULL AND (error IS NULL OR error != '')"
        )
    }


_ZEN_TO_HAN = str.maketrans({
    "０": "0", "１": "1", "２": "2", "３": "3", "４": "4",
    "５": "5", "６": "6", "７": "7", "８": "8", "９": "9",
    "．": ".", "ｍ": "m", "ｇ": "g", "ｋ": "k", "ｌ": "l",
    "％": "%", "　": " ",
})


def search_query_candidates(brand_name: str) -> list[str]:
    """販売名から PMDA 検索クエリの候補を優先順で生成。

    PMDAは全角数字・規格表記まで含む完全一致が苦手なので、段階的に短くする:
      1. 半角化した完全販売名
      2. 剤形マーカー（錠・カプセル・散・末・液・注・顆粒等）まで
      3. 剤形マーカー無し時は数字・空白前まで
    """
    half = brand_name.translate(_ZEN_TO_HAN).strip()
    candidates = [half]

    m = re.match(r"^(.+?[錠カプセル散末液注顆粒貼吸入軟膏液剤腟坐])", half)
    if m and m.group(1) != half:
        candidates.append(m.group(1))

    m2 = re.match(r"^([^\d\s「」]+)", half)
    if m2 and m2.group(1) not in candidates:
        candidates.append(m2.group(1))

    # 重複除去
    seen: set[str] = set()
    out: list[str] = []
    for c in candidates:
        c = c.strip()
        if c and c not in seen:
            seen.add(c)
            out.append(c)
    return out


def _do_search_once(page, query: str) -> list[dict]:
    page.fill('input[name="nameWord"]', query)
    page.check('input[name="howtoMatchRadioValue"][value="2"]')
    with page.expect_navigation(wait_until="domcontentloaded", timeout=60000):
        page.evaluate("""() => {
            const f = document.querySelector('form');
            const i = document.createElement('input');
            i.type = 'hidden'; i.name = 'btnA'; i.value = '検索';
            f.appendChild(i); f.submit();
        }""")
    page.wait_for_timeout(800)

    anchors = page.eval_on_selector_all(
        'a[href*="ResultDataSetXML"]',
        "els => els.map(e => e.href)",
    )
    results: list[dict] = []
    for href in anchors:
        m = re.search(r"/ResultDataSetXML/(\d+)_(\d+[A-Z]\d+)_(\d+)_(\d+)", href)
        if m:
            results.append({"url": href, "yj_code": m.group(2)})
    return results


def search_pmda_for_target(page, target: dict) -> list[dict]:
    """販売名候補を順に試し、master_yj9 に一致するXMLが得られたら早期終了。"""
    yj9 = target["master_yj9"]
    yj7 = target["master_yj7"]

    accumulated: list[dict] = []
    for q in search_query_candidates(target["brand_name"]):
        try:
            results = _do_search_once(page, q)
        except Exception:
            results = []
        for r in results:
            if r not in accumulated:
                accumulated.append(r)
        # yj9 一致が見つかれば即終了
        if any(r["yj_code"].startswith(yj9) for r in accumulated):
            break
        # 戻る（次クエリのため）
        try:
            page.go_back(wait_until="domcontentloaded", timeout=20000)
            page.wait_for_timeout(300)
        except Exception:
            page.goto("https://www.pmda.go.jp/PmdaSearch/iyakuSearch/", wait_until="networkidle")

    # 検索フォームに戻す
    try:
        page.goto("https://www.pmda.go.jp/PmdaSearch/iyakuSearch/", wait_until="domcontentloaded", timeout=30000)
    except Exception:
        pass

    return accumulated


def pick_xml_url(results: list[dict], target: dict) -> str | None:
    """検索結果から master_yj9 と一致するXML URLを選ぶ。"""
    yj9 = target["master_yj9"]
    yj7 = target["master_yj7"]
    # yj9 を含むもの優先（13桁YJの先頭9桁が一致）
    for r in results:
        if r["yj_code"].startswith(yj9):
            return r["url"]
    # 次善: yj7 一致
    for r in results:
        if r["yj_code"].startswith(yj7):
            return r["url"]
    # 最後: 結果先頭
    return results[0]["url"] if results else None


def download_xml(xml_url: str, cache_key: str) -> str | None:
    cache = CACHE_DIR / f"eleaflet_{cache_key}.xml"
    if cache.exists():
        return cache.read_text(encoding="utf-8")
    try:
        r = requests.get(xml_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=60)
        r.raise_for_status()
    except Exception as e:
        return f"__ERROR__: download failed: {e}"
    try:
        z = zipfile.ZipFile(io.BytesIO(r.content))
        xml_name = next((n for n in z.namelist() if n.endswith(".xml")), None)
        if not xml_name:
            return "__ERROR__: no xml in zip"
        text = z.read(xml_name).decode("utf-8")
    except Exception as e:
        return f"__ERROR__: zip parse failed: {e}"
    cache.write_text(text, encoding="utf-8")
    return text


def upsert(con: sqlite3.Connection, row: dict) -> None:
    con.execute(
        """
        INSERT OR REPLACE INTO drug_safety (
            yj_code, master_yj9, master_yj7, pmda_xml_url,
            brand_name, therapeutic_classification, regulatory_classification,
            tags, contraindications, contraindicated_drugs,
            contraindicated_drug_names_flat,
            precautions_for_combination, complications_or_history,
            use_in_elderly, renal_impairment, hepatic_impairment,
            use_in_pregnant, use_in_nursing, pediatric_use,
            important_precautions, fetched_at, error
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        (
            row["yj_code"], row.get("master_yj9"), row.get("master_yj7"),
            row.get("pmda_xml_url"), row.get("brand_name"),
            row.get("therapeutic_classification"),
            json.dumps(row.get("regulatory_classification") or [], ensure_ascii=False),
            json.dumps(row.get("tags") or [], ensure_ascii=False),
            row.get("contraindications"),
            json.dumps(row.get("contraindicated_drugs") or [], ensure_ascii=False),
            json.dumps(row.get("contraindicated_drug_names_flat") or [], ensure_ascii=False),
            row.get("precautions_for_combination"),
            row.get("complications_or_history"),
            row.get("use_in_elderly"), row.get("renal_impairment"),
            row.get("hepatic_impairment"), row.get("use_in_pregnant"),
            row.get("use_in_nursing"), row.get("pediatric_use"),
            row.get("important_precautions"),
            time.strftime("%Y-%m-%dT%H:%M:%S"),
            row.get("error"),
        ),
    )
    con.commit()


def run(limit: int | None, resume: bool, query: str | None) -> None:
    sys.stdout.reconfigure(encoding="utf-8")

    con = sqlite3.connect(str(DB_PATH))
    con.row_factory = sqlite3.Row
    con.text_factory = lambda b: b.decode("utf-8", errors="replace")
    init_db(con)

    targets = load_targets(con, query=query)
    print(f"targets (unique master_yj9): {len(targets)}")

    if resume:
        done = already_done_yj9s(con)
        before = len(targets)
        targets = [t for t in targets if t["master_yj9"] not in done]
        print(f"resume: {before - len(targets)} already done, {len(targets)} remaining")

    if limit:
        targets = targets[:limit]
        print(f"limit: processing {len(targets)} only")

    if not targets:
        print("nothing to do")
        return

    from playwright.sync_api import sync_playwright

    success = 0
    failed = 0

    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        ctx = b.new_context(locale="ja-JP")
        page = ctx.new_page()
        page.goto("https://www.pmda.go.jp/PmdaSearch/iyakuSearch/", wait_until="networkidle")

        for i, t in enumerate(targets, 1):
            yj9 = t["master_yj9"]
            try:
                results = search_pmda_for_target(page, t)
                xml_url = pick_xml_url(results, t)
                if not xml_url:
                    upsert(con, {
                        "yj_code": t["yj_code"],
                        "master_yj9": yj9, "master_yj7": t["master_yj7"],
                        "brand_name": t["brand_name"],
                        "error": "no XML URL found",
                    })
                    failed += 1
                    print(f"[{i}/{len(targets)}] {t['brand_name']} ({yj9}) NO_URL")
                    continue

                xml_text = download_xml(xml_url, yj9)
                if xml_text and xml_text.startswith("__ERROR__"):
                    upsert(con, {
                        "yj_code": t["yj_code"],
                        "master_yj9": yj9, "master_yj7": t["master_yj7"],
                        "pmda_xml_url": xml_url,
                        "brand_name": t["brand_name"],
                        "error": xml_text,
                    })
                    failed += 1
                    print(f"[{i}/{len(targets)}] {t['brand_name']} ({yj9}) {xml_text}")
                    continue
                if not xml_text:
                    upsert(con, {
                        "yj_code": t["yj_code"],
                        "master_yj9": yj9, "master_yj7": t["master_yj7"],
                        "pmda_xml_url": xml_url,
                        "brand_name": t["brand_name"],
                        "error": "empty xml",
                    })
                    failed += 1
                    continue

                parsed = parse_eleaflet(xml_text, t["yj_code"], xml_url)
                row = {
                    "yj_code": t["yj_code"],
                    "master_yj9": yj9,
                    "master_yj7": t["master_yj7"],
                    "pmda_xml_url": xml_url,
                    "brand_name": parsed.get("brand_name") or t["brand_name"],
                    "therapeutic_classification": parsed.get("therapeutic_classification"),
                    "regulatory_classification": parsed.get("regulatory_classification"),
                    "tags": parsed.get("tags"),
                    "contraindications": parsed.get("contraindications"),
                    "contraindicated_drugs": parsed.get("contraindicated_drugs"),
                    "contraindicated_drug_names_flat": parsed.get("contraindicated_drug_names_flat"),
                    "precautions_for_combination": parsed.get("precautions_for_combination"),
                    "complications_or_history": parsed.get("complications_or_history"),
                    "use_in_elderly": parsed.get("use_in_elderly"),
                    "renal_impairment": parsed.get("renal_impairment"),
                    "hepatic_impairment": parsed.get("hepatic_impairment"),
                    "use_in_pregnant": parsed.get("use_in_pregnant"),
                    "use_in_nursing": parsed.get("use_in_nursing"),
                    "pediatric_use": parsed.get("pediatric_use"),
                    "important_precautions": parsed.get("important_precautions"),
                    "error": None,
                }
                upsert(con, row)
                success += 1
                tag_labels = [tag["label"] for tag in (parsed.get("tags") or [])]
                print(f"[{i}/{len(targets)}] {t['brand_name']} ({yj9}) OK  tags={len(tag_labels)} ci={len(parsed.get('contraindicated_drug_names_flat') or [])}")
            except Exception as e:
                tb = traceback.format_exc().splitlines()[-1]
                upsert(con, {
                    "yj_code": t["yj_code"],
                    "master_yj9": yj9, "master_yj7": t["master_yj7"],
                    "brand_name": t["brand_name"],
                    "error": f"exception: {e} | {tb}",
                })
                failed += 1
                print(f"[{i}/{len(targets)}] {t['brand_name']} ({yj9}) EXCEPTION: {e}")

        b.close()

    print(f"\n=== summary ===")
    print(f"  success: {success}")
    print(f"  failed:  {failed}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--query", type=str, default=None, help="brand_name LIKE filter")
    args = ap.parse_args()
    run(limit=args.limit, resume=args.resume, query=args.query)


if __name__ == "__main__":
    main()
