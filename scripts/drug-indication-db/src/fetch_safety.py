"""PMDA電子添文XMLから安全性情報を抽出する（Phase 1サンプル実装）。

入力: YJコード（13桁）または電子添文XMLダウンロードURL
出力: data/safety_samples/{yj_code}.json

PMDA医薬品検索（https://www.pmda.go.jp/PmdaSearch/iyakuSearch/）はJS依存の
ためPlaywrightで操作する。検索結果ページに含まれる
`/PmdaSearch/iyakuDetail/ResultDataSetXML/{管理番号}_{YJコード}_{rev}`
URLが電子添文XML一式（ZIP）のダウンロードリンク。

XMLは厚労省告示「医療用医薬品の電子添文の記載要領」のXSD準拠。
主要セクション（XSDタグ名）:
  ContraIndications                       禁忌（特定疾患・既往歴を含む）
  ContraIndicatedCombinations             併用禁忌（構造化された薬剤リスト）
  PrecautionsForCombinations              併用注意
  ImportantPrecautions                    重要な基本的注意（運転注意等）
  UseInTheElderly                         高齢者
  PatientsWithRenalImpairment             腎機能障害患者
  PatientsWithHepaticImpairment           肝機能障害患者
  UseInPregnant                           妊婦・産婦
  UseInNursing                            授乳婦
  PediatricUse                            小児
  UseInPatientsWithComplicationsOrHistoryOfDiseasesEtc  合併症・既往歴
  RegulatoryClassification                規制区分（劇薬・麻薬・向精神薬等）
"""
from __future__ import annotations

import io
import json
import re
import sys
import time
import zipfile
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data" / "pmda_cache"
OUT_DIR = ROOT / "data" / "safety_samples"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)

# 規制区分コード（PMDA電子添文XSD・経験的マッピング）
# 局長通知の選択肢順に基づく推定。コード11/12は実例（アムロジン=2+12、
# レバチオ=11単独）から両者とも「処方箋医薬品」扱いとして表示。
# 公式XSD取得後に Phase 2 で精緻化予定。
REGULATORY_CODE = {
    "1": "毒薬",
    "2": "劇薬",
    "3": "麻薬",
    "4": "向精神薬",
    "5": "覚せい剤",
    "6": "覚せい剤原料",
    "7": "習慣性医薬品",
    "8": "特例承認医薬品",
    "9": "生物由来製品",
    "10": "特定生物由来製品",
    "11": "処方箋医薬品",
    "12": "処方箋医薬品",
}

# 食事関連の相互作用パターン（Interactions セクション本文から検出）
FOOD_INTERACTION_PATTERNS: list[tuple[str, str]] = [
    (r"グレープフルーツ", "グレープフルーツ注意"),
    (r"アルコール|飲酒", "アルコール注意"),
    (r"納豆|クロレラ|青汁|ビタミンK含有食品", "Vit.K含有食品注意"),
    (r"乳製品|牛乳|ミルク|カルシウム含有食品", "乳製品注意"),
    (r"セイヨウオトギリソウ|セント[\s・]?ジョ[ョー]?[\s・]?ンズ", "セント・ジョーンズ・ワート注意"),
    (r"喫煙|タバコ|たばこ", "喫煙注意"),
    (r"カフェイン|コーヒー|緑茶|紅茶|お茶|エナジードリンク|栄養ドリンク", "カフェイン/コーヒー注意"),
    (r"チラミン|チーズ", "チラミン含有食品注意"),
    (r"高脂肪食|脂肪食|食事の影響", "高脂肪食注意"),
    (r"鉄剤|鉄含有", "鉄剤注意"),
]


def search_xml_url(query: str) -> list[dict]:
    """PMDA医薬品検索を実行し、検索結果のXMLダウンロードリンクを返す。

    `query` には販売名・一般名・YJコード先頭7桁などを指定。
    Playwrightで実ブラウザを動かす（PMDA検索はJSレンダリング）。
    """
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        ctx = b.new_context(locale="ja-JP")
        page = ctx.new_page()
        page.goto("https://www.pmda.go.jp/PmdaSearch/iyakuSearch/", wait_until="networkidle")
        page.fill('input[name="nameWord"]', query)
        page.check('input[name="howtoMatchRadioValue"][value="2"]')  # 部分一致
        with page.expect_navigation(wait_until="domcontentloaded", timeout=60000):
            page.evaluate("""() => {
                const f = document.querySelector('form');
                const i = document.createElement('input');
                i.type = 'hidden'; i.name = 'btnA'; i.value = '検索';
                f.appendChild(i); f.submit();
            }""")
        page.wait_for_timeout(2000)

        rows = page.eval_on_selector_all(
            "table tr",
            "trs => trs.map(tr => tr.innerText)",
        )
        xml_anchors = page.eval_on_selector_all(
            'a[href*="ResultDataSetXML"]',
            "els => els.map(e => ({href: e.href, label: (e.innerText||'').trim()}))",
        )
        # 同じ行に書かれている薬剤名（販売名）と紐付ける
        results = []
        for a in xml_anchors:
            m = re.search(r"/ResultDataSetXML/(\d+)_(\d+[A-Z]\d+)_(\d+)_(\d+)", a["href"])
            if not m:
                continue
            results.append({
                "url": a["href"],
                "company_id": m.group(1),
                "yj_code": m.group(2),
                "rev_major": m.group(3),
                "rev_minor": m.group(4),
            })
        b.close()
        return results


def download_eleaflet_xml(xml_url: str, cache_key: str) -> str | None:
    """電子添文ZIPをダウンロードしXML本文を返す。"""
    cache_path = CACHE_DIR / f"eleaflet_{cache_key}.xml"
    if cache_path.exists():
        return cache_path.read_text(encoding="utf-8")

    r = requests.get(xml_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=60)
    r.raise_for_status()
    z = zipfile.ZipFile(io.BytesIO(r.content))
    xml_name = next((n for n in z.namelist() if n.endswith(".xml")), None)
    if not xml_name:
        return None
    text = z.read(xml_name).decode("utf-8")
    cache_path.write_text(text, encoding="utf-8")
    time.sleep(1)  # rate limit
    return text


def extract_section_plain(xml_text: str, tag: str) -> str | None:
    """指定タグの内側をプレーンテキストで返す。"""
    m = re.search(rf"<{tag}[\s>][\s\S]*?</{tag}>", xml_text)
    if not m:
        return None
    body = m.group(0)
    plain = re.sub(r"<[^>]+>", " ", body)
    plain = re.sub(r"\s+", " ", plain).strip()
    return plain or None


def _strip_tags(s: str) -> str:
    """XML/特殊タグを除去してプレーンテキスト化。<?enter?>は読点に変換する。"""
    # PMDA電子添文では <?enter?> が縦書き列挙の改行＝薬剤区切りとして使われる
    s = re.sub(r"<\?enter\?>", "、", s)
    s = re.sub(r"<\?[^?]*\?>", " ", s)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def _split_drug_name_section(dn_body: str) -> list[dict]:
    """DrugName内を「クラス名 + 続く SimpleList の個別薬剤」のペアに分解。

    PMDA電子添文では、1つの<DrugName>に複数の薬剤クラスとそれぞれの
    具体例（商品名等）が以下のように交互に並ぶ:
      <Detail><Lang>リトナビル含有製剤</Lang></Detail>
      <SimpleList><Item><Detail><Lang>（ノービア、カレトラ、...）</Lang>...
      <Detail><Lang>ダルナビル含有製剤</Lang></Detail>
      <SimpleList><Item><Detail><Lang>（プリジスタ、プレジコビックス）</Lang>...
    """
    # トークン化: Detail/Lang と SimpleList を出現順に取得
    tokens: list[tuple[str, str]] = []  # (type, content)
    for m in re.finditer(
        r'<Detail>\s*<Lang xml:lang="ja">([\s\S]*?)</Lang>\s*</Detail>'
        r'|<SimpleList>([\s\S]*?)</SimpleList>',
        dn_body,
    ):
        if m.group(1) is not None:
            plain = _strip_tags(m.group(1))
            if plain and not plain.startswith("HDR_") and not plain.isspace():
                tokens.append(("class", plain))
        elif m.group(2) is not None:
            tokens.append(("list", m.group(2)))

    groups: list[dict] = []
    current: dict | None = None  # {"class_name": str, "drug_names": [...]}
    for kind, val in tokens:
        if kind == "class":
            # 「（〜）」で始まる class は直前クラスの商品名（同義列挙）として併合
            if current is not None and re.match(r"^[（(]", val):
                inner = re.sub(r"^[（(]\s*|\s*[）)]\s*$", "", val)
                for p in re.split(r"[、,]", inner):
                    p = p.strip().strip("（）()")
                    p = re.sub(r"等$", "", p).strip()
                    if p:
                        current["drug_names"].append(p)
            else:
                if current is not None:
                    groups.append(current)
                current = {"class_name": val, "drug_names": []}
        else:  # list
            drugs = _parse_drug_list(val)
            if current is None:
                current = {"class_name": None, "drug_names": drugs}
            else:
                current["drug_names"].extend(drugs)
    if current is not None:
        groups.append(current)

    return groups


def _parse_drug_list(simplelist_body: str) -> list[str]:
    """SimpleList から個別薬剤名を抽出（括弧除去・区切り文字で分割）。"""
    drugs: list[str] = []
    for item_match in re.finditer(r"<Item>([\s\S]*?)</Item>", simplelist_body):
        item_body = item_match.group(1)
        for raw in re.findall(r'<Lang xml:lang="ja">([\s\S]*?)</Lang>', item_body):
            plain = _strip_tags(raw)
            # 全体を囲む括弧を除去
            plain = re.sub(r"^[（(]\s*", "", plain)
            plain = re.sub(r"\s*[）)]$", "", plain)
            # 「、」「,」「等」などで分割
            for part in re.split(r"[、,]", plain):
                part = part.strip().strip("（）()")
                # 「等」は終端マーカーなので末尾の「等」を除去
                part = re.sub(r"等$", "", part).strip()
                if part:
                    drugs.append(part)
    return drugs


def extract_contraindicated_drugs(xml_text: str) -> list[dict]:
    """ContraIndicatedCombinations から構造化された併用禁忌情報を抽出。

    返り値の各要素:
      {
        "groups": [{"class_name": "...", "drug_names": ["..."]}, ...],
        "symptoms": "...",       # 臨床症状・処置 (ClinSymptomsAndMeasures)
        "mechanism": "...",      # 機序・危険因子 (MechanismAndRiskFactors)
      }
    """
    m = re.search(r"<ContraIndicatedCombinations[\s>][\s\S]*?</ContraIndicatedCombinations>", xml_text)
    if not m:
        return []
    body = m.group(0)

    results: list[dict] = []
    for drug_match in re.finditer(r"<Drug>([\s\S]*?)</Drug>", body):
        drug_body = drug_match.group(1)
        drug_name_match = re.search(r"<DrugName>([\s\S]*?)</DrugName>", drug_body)
        if not drug_name_match:
            continue

        groups = _split_drug_name_section(drug_name_match.group(1))
        if not groups:
            continue

        symp = re.search(r"<ClinSymptomsAndMeasures>[\s\S]*?<Lang xml:lang=\"ja\">([\s\S]*?)</Lang>", drug_body)
        mech = re.search(r"<MechanismAndRiskFactors>[\s\S]*?<Lang xml:lang=\"ja\">([\s\S]*?)</Lang>", drug_body)

        results.append({
            "groups": groups,
            "symptoms": _strip_tags(symp.group(1)) if symp else None,
            "mechanism": _strip_tags(mech.group(1)) if mech else None,
        })
    return results


def flatten_contraindicated_drug_names(records: list[dict]) -> list[str]:
    """併用禁忌の全薬剤名（クラス名+個別名）を重複除去フラット配列で返す。"""
    seen: set[str] = set()
    out: list[str] = []
    for r in records:
        for g in r.get("groups", []):
            for name in [g.get("class_name")] + g.get("drug_names", []):
                if name and name not in seen:
                    seen.add(name)
                    out.append(name)
    return out


def detect_food_interactions(interactions_text: str | None) -> list[str]:
    """相互作用本文から食事関連の警告を検出してタグ化。"""
    if not interactions_text:
        return []
    found: list[str] = []
    for pattern, label in FOOD_INTERACTION_PATTERNS:
        if re.search(pattern, interactions_text):
            if label not in found:
                found.append(label)
    return found


def extract_regulatory(xml_text: str) -> list[str]:
    m = re.search(r"<RegulatoryClassification[\s>][\s\S]*?</RegulatoryClassification>", xml_text)
    if not m:
        return []
    codes = re.findall(r"<RegulatoryClassificationCode>(\d+)</RegulatoryClassificationCode>", m.group(0))
    return [REGULATORY_CODE.get(c, f"区分{c}") for c in codes]


def extract_brand_name(xml_text: str) -> str | None:
    m = re.search(
        r"<ApprovalBrandName>[\s\S]*?<Lang[^>]*>([^<]+)</Lang>",
        xml_text,
    )
    return m.group(1).strip() if m else None


def extract_therapeutic_class(xml_text: str) -> str | None:
    m = re.search(
        r"<TherapeuticClassification>[\s\S]*?<Lang[^>]*>([\s\S]*?)</Lang>",
        xml_text,
    )
    if not m:
        return None
    return re.sub(r"<[^>]+>", " ", m.group(1)).strip()


def derive_tags(
    sections: dict,
    regulatory: list[str],
    ci_drug_count: int,
    food_tags: list[str] | None = None,
) -> list[dict]:
    """セクション存在有無からUI表示用タグを生成。

    color:
      red    = 処方判断を変えうる警告（禁忌・麻薬等）
      orange = 用量・適応に影響する注意
      blue   = 情報（運転注意・規制区分・特性）
    """
    tags: list[dict] = []

    if ci_drug_count:
        tags.append({"label": f"併用禁忌 ({ci_drug_count})", "color": "red"})

    if sections.get("contraindications"):
        tags.append({
            "label": "特定疾患禁忌",
            "color": "red",
            "preview": sections["contraindications"][:120],
        })

    if "麻薬" in regulatory:
        tags.append({"label": "麻薬", "color": "red"})
    if "向精神薬" in regulatory:
        tags.append({"label": "向精神薬", "color": "red"})
    if "毒薬" in regulatory:
        tags.append({"label": "毒薬", "color": "red"})

    if sections.get("precautions_for_combination"):
        tags.append({"label": "併用注意", "color": "orange"})
    if sections.get("complications_or_history"):
        tags.append({"label": "合併症・既往注意", "color": "orange"})
    if sections.get("use_in_elderly"):
        tags.append({"label": "高齢者慎重投与", "color": "orange"})
    if sections.get("renal_impairment"):
        tags.append({"label": "腎機能注意", "color": "orange"})
    if sections.get("hepatic_impairment"):
        tags.append({"label": "肝機能注意", "color": "orange"})
    if sections.get("use_in_pregnant"):
        tags.append({"label": "妊婦注意", "color": "orange"})
    if sections.get("use_in_nursing"):
        tags.append({"label": "授乳注意", "color": "orange"})
    if sections.get("pediatric_use"):
        tags.append({"label": "小児用法あり", "color": "blue"})

    ip = sections.get("important_precautions") or ""
    if re.search(r"運転|機械|高所", ip):
        tags.append({"label": "自動車運転注意", "color": "blue"})

    if "劇薬" in regulatory:
        tags.append({"label": "劇薬", "color": "blue"})

    for label in food_tags or []:
        tags.append({"label": label, "color": "yellow"})

    return tags


def parse_eleaflet(xml_text: str, yj_code: str, xml_url: str) -> dict:
    """電子添文XMLから安全性情報構造体を生成。"""

    section_tags = {
        "contraindications": "ContraIndications",
        "interactions": "Interactions",
        "precautions_for_combination": "PrecautionsForCombinations",
        "use_in_elderly": "UseInTheElderly",
        "renal_impairment": "PatientsWithRenalImpairment",
        "hepatic_impairment": "PatientsWithHepaticImpairment",
        "use_in_pregnant": "UseInPregnant",
        "use_in_nursing": "UseInNursing",
        "pediatric_use": "PediatricUse",
        "important_precautions": "ImportantPrecautions",
        "complications_or_history": "UseInPatientsWithComplicationsOrHistoryOfDiseasesEtc",
    }
    sections = {key: extract_section_plain(xml_text, tag) for key, tag in section_tags.items()}

    contraindicated_drugs = extract_contraindicated_drugs(xml_text)
    ci_drug_names = flatten_contraindicated_drug_names(contraindicated_drugs)

    regulatory = extract_regulatory(xml_text)
    brand_name = extract_brand_name(xml_text)
    therapeutic_class = extract_therapeutic_class(xml_text)

    # 食品相互作用は Interactions 全体本文から検出（併用注意+併用禁忌どちらも含む）
    food_tags = detect_food_interactions(sections.get("interactions"))

    tags = derive_tags(sections, regulatory, len(ci_drug_names), food_tags=food_tags)

    return {
        "yj_code": yj_code,
        "brand_name": brand_name,
        "therapeutic_classification": therapeutic_class,
        "regulatory_classification": regulatory,
        "tags": tags,
        "contraindications": sections.get("contraindications"),
        "contraindicated_drugs": contraindicated_drugs,
        "contraindicated_drug_names_flat": ci_drug_names,
        "precautions_for_combination": sections.get("precautions_for_combination"),
        "complications_or_history": sections.get("complications_or_history"),
        "use_in_elderly": sections.get("use_in_elderly"),
        "renal_impairment": sections.get("renal_impairment"),
        "hepatic_impairment": sections.get("hepatic_impairment"),
        "use_in_pregnant": sections.get("use_in_pregnant"),
        "use_in_nursing": sections.get("use_in_nursing"),
        "pediatric_use": sections.get("pediatric_use"),
        "important_precautions": sections.get("important_precautions"),
        "source_url": xml_url,
    }


def fetch_safety(yj_code: str, xml_url: str | None = None, query: str | None = None) -> dict:
    """YJコード（または直接URL）から安全性情報JSONを生成。"""
    if not xml_url:
        results = search_xml_url(query or yj_code[:7])
        match = next((r for r in results if r["yj_code"] == yj_code), None) or (results[0] if results else None)
        if not match:
            return {"yj_code": yj_code, "error": "XML URL not found via PMDA search"}
        xml_url = match["url"]

    xml_text = download_eleaflet_xml(xml_url, yj_code)
    if not xml_text:
        return {"yj_code": yj_code, "error": "XML not found in ZIP"}

    return parse_eleaflet(xml_text, yj_code, xml_url)


SAMPLES = [
    # (yj_code, xml_url, output_filename, label)
    (
        "2171022F1045",
        "https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetXML/400093_2171022F1045_3_22",
        "amlodin_25mg.json",
        "アムロジン錠2.5mg（Ca拮抗薬・グレープフルーツ注意想定）",
    ),
    (
        "2190028F1021",
        "https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetXML/671450_2190028F1021_4_08",
        "revatio.json",
        "レバチオ錠20mg（シルデナフィル・併用禁忌あり）",
    ),
    (
        "3332001D1023",
        "https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetXML/300119_3332001D1023_2_01",
        "warfarin.json",
        "ワーファリン錠（納豆・Vit.K注意想定）",
    ),
]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    for yj, url, fname, label in SAMPLES:
        print(f"\n=== {label} (YJ {yj}) ===")
        result = fetch_safety(yj, xml_url=url)
        out = OUT_DIR / fname
        out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"  written: {out}")
        if "error" in result:
            print(f"  ERROR: {result['error']}")
            continue
        print(f"  brand: {result.get('brand_name')}")
        print(f"  class: {result.get('therapeutic_classification')}")
        print(f"  regulatory: {result.get('regulatory_classification')}")
        print(f"  tags: {[t['label'] for t in result.get('tags', [])]}")
        ci_names = result.get("contraindicated_drug_names_flat", [])
        if ci_names:
            print(f"  contraindicated_drugs ({len(ci_names)}): {ci_names[:8]}{'...' if len(ci_names) > 8 else ''}")
        else:
            print(f"  contraindicated_drugs: なし")


if __name__ == "__main__":
    main()
