# drug-indication-db

医療用医薬品の**保険適応病名マッピングDB**を構築するスクリプト群。
公開マスタ（傷病名マスター・医薬品マスター）と手動キュレーションのシードデータから SQLite DB を作り、
静的JSON API・ローカルREST API・単一HTMLの検索UIを生成する。

**DB本体・マスタファイル・生成済みJSONはリポジトリに含まれない。**
リポジトリにあるのはビルドスクリプトとシードデータだけで、利用者が自分でマスタを入手してビルドする構成。

## 機能

### DB構築

- 傷病名マスター（支払基金）をパースして SQLite に取り込み、`byomei` / `drug` / `indication` テーブルを作成
- 手動キュレーションのシード（一般名 → 効能・効果テキスト → 保険病名）を傷病名マスターと突合。
  突合は「完全一致 → 末尾に『症』『病』を補完して完全一致 → 1〜2文字の補完（GLOB）→ 前方一致（長さ差が小さいもの優先）」の順で、
  誤マッチの原因になる部分一致は使わない
- シードは3層構成（基本／拡張／用量別）で、**用量・剤形で保険適応が異なる薬剤**は用量別エントリが上書きする
  （同一成分でも用量によって適応が違うケースに対応）
- 医薬品マスターから販売名（先発・後発）を抽出し、YJコードで一般名に紐づけて `brand_name` テーブルを作成
- 未キュレーションの品目を、薬効分類コード（YJコード先頭4桁）→ 適応病名グループの対応表で一括登録

### 安全性情報（任意）

- PMDA の医療用医薬品電子添文XMLから安全性情報を取得して `drug_safety` テーブルへ格納
- 抽出項目は禁忌・併用禁忌（構造化された薬剤リスト）・併用注意・重要な基本的注意・
  高齢者／腎機能障害／肝機能障害／妊婦・産婦／授乳婦／小児・合併症／既往歴・規制区分
- 同一の電子添文を共有する品目をグループ化して重複取得を避ける。既処理をスキップして再開できる

### 出力

- **静的JSON API** — `docs/api/` 配下に書き出す。GitHub Pages 等の静的ホスティングでそのまま配信できる

  | ファイル | 内容 |
  |---|---|
  | `drugs.json` | 薬剤一覧（販売名・軽量な安全性情報付き） |
  | `drugs/{yj_code}.json` | 薬剤ごとの適応病名 |
  | `byomei.json` | 適応病名一覧 |
  | `byomei/{code}.json` | 病名 → 適応薬剤の逆引き |
  | `mappings.json` | 全マッピングのフラットテーブル |
  | `stats.json` | 統計情報 |
  | `safety/{yj_code}.json` | 薬剤ごとの詳細な安全性情報 |
  | `interactions.json` | 併用禁忌マップ（Chrome拡張の禁忌チェック用） |
  | `name-index.json` | 販売名・一般名・カナ → YJコードの逆引きインデックス |

- **ローカルREST API**（FastAPI） — `/drugs`、`/drugs/{yj_code}/indications`、`/byomei/search`、
  `/byomei/{byomei_code}/drugs`、`/lookup`（薬剤名・病名の横断検索）、`/stats`
- **検索UI**（`docs/index.html`、単一HTML） — 一般名・販売名での検索、ひらがな入力からのカタカナ自動変換、
  病名からの逆引き、安全性情報の表示。誤りの報告は GitHub Issue の新規作成URLを組み立てて飛ばす

## 入力データ

| 入力 | 置き場所 | 入手元 |
|---|---|---|
| 傷病名マスター | `data/byomei/b_YYYYMMDD.txt`（cp932のCSV） | 社会保険診療報酬支払基金 |
| 医薬品マスター | `data/iyakuhin/y_YYYYMMDD.csv`（cp932） | 厚生労働省 レセプト電算処理システム |
| 電子添文 | オンライン取得。`data/pmda_cache/` にキャッシュ | PMDA 医療用医薬品情報検索 |

**入力マスタも、生成される SQLite DB（`data/drug_indication.db`）も、
スクレイピング済みJSON（`data/safety_samples/`・`data/pmda_cache/`）も、
書き出される静的JSON（`docs/api/`）も、すべてリポジトリに含まれない**（`.gitignore` で除外）。
マスタを自分で入手し、下記の手順でビルドすること。

ファイル名は各スクリプト冒頭の定数（`BYOMEI_FILE` / `IYAKUHIN_FILE`）に直書きされている。
入手したマスタの版に合わせて書き換える。

## 使い方

Python 3.10+（`str | None` 記法を使用）。

```bash
pip install -r requirements.txt

# data/byomei/ と data/iyakuhin/ にマスタを配置してから、この順で実行する
python src/parse_byomei_master.py   # 傷病名マスター取込 ＋ テーブル作成
python src/build_db.py              # 手動キュレーション分のマッピング構築
python src/build_brand_names.py     # 販売名の紐づけ
python src/build_all_drugs.py       # 医薬品マスター全品目を薬効分類ベースで追加
python src/export_static.py         # docs/api/ に静的JSONを生成
```

安全性情報を取り込む場合（任意。PMDAへのアクセスが発生し、全件では長時間かかる）。

```bash
python src/build_safety.py --limit 10        # 動作確認
python src/build_safety.py --resume          # 既処理をスキップして継続
python src/build_safety.py --query <販売名>  # 特定薬剤のみ
python src/export_static.py                  # 取り込み後にもう一度エクスポート
```

ローカルREST APIを起動する場合。

```bash
cd src && uvicorn api:app --host 0.0.0.0 --port 8100 --reload
```

検索UIは `docs/index.html` を、`export_static.py` が生成した `docs/api/` と同じ階層で配信する
（`index.html` は自分と同じディレクトリの `api/*.json` を相対パスで読む）。

### 依存パッケージ

`requirements.txt`（requests / beautifulsoup4 / lxml / fastapi / uvicorn）。
`fastapi` と `uvicorn` はローカルREST APIを使うときだけ必要。

`fetch_safety.py` / `build_safety.py` は PMDA の検索がJavaScript依存のため **Playwright** を使う。
`requirements.txt` には含まれていないので、安全性情報を取り込む場合は別途インストールする。

```bash
pip install playwright && playwright install chromium
```

## ファイル構成

| ファイル | 役割 |
|---|---|
| `src/parse_byomei_master.py` | 傷病名マスターをパースして SQLite に格納。テーブルの初期化もここ |
| `src/build_db.py` | シードデータを傷病名マスターと突合して `indication` テーブルを構築 |
| `src/build_brand_names.py` | 医薬品マスターから販売名を抽出し、一般名（YJコード）と紐づける |
| `src/build_all_drugs.py` | 未キュレーションの全品目を、薬効分類コード → 適応病名グループで一括登録 |
| `src/fetch_pmda.py` | PMDA添付文書検索から効能・効果テキストを取得（検索結果はキャッシュ） |
| `src/fetch_safety.py` | PMDA電子添文XMLから安全性情報を抽出する単体実装（サンプル／パース処理の本体） |
| `src/build_safety.py` | DB内の全薬剤に対して安全性情報を取得し `drug_safety` テーブルへ格納。再開可能 |
| `src/export_static.py` | SQLite から静的JSON API 一式を `docs/api/` に書き出す |
| `src/api.py` | FastAPI によるローカルREST API |
| `src/drug_seed.py` | 内科頻用薬＋ツムラ漢方の薬剤シード（一般名, カテゴリ） |
| `src/drug_seed_ext.py` | 薬剤シードの追加分（`drug_seed.py` に無いもののみ） |
| `src/drug_seed_dosage.py` | 用量・剤形で適応が異なる薬剤の薬剤シード、および置換ルール |
| `src/indication_seed.py` | 薬剤 → 効能・効果 → 保険病名のシード（基本） |
| `src/indication_seed_ext.py` | 同上（拡張分） |
| `src/indication_seed_dosage.py` | 同上（用量別。基本・拡張を上書きする） |
| `docs/index.html` | 静的JSON APIを読む単一HTMLの検索UI |
| `requirements.txt` | 依存パッケージ |

## 免責

- **マッピングは参考値であり、最終判断は処方医師が行う。**
  特に薬効分類コードベースで自動登録された品目は、分類から機械的に割り当てた病名であって
  添付文書の効能・効果そのものではない。処方・レセプト病名の根拠にする前に必ず添付文書を確認すること
- **保険適応と各種マスタは改定される。** 傷病名マスター・医薬品マスター・電子添文はいずれも更新されるので、
  利用者が最新版を入手して再ビルドすること。ビルド時点より後の改定は反映されない
- 手動キュレーション部分にも誤り・記載漏れがありうる。誤りを見つけたら Issue で報告してほしい
- 本リポジトリは M3 / エムスリーデジカル株式会社、PMDA、支払基金とは無関係の非公式コミュニティプロジェクト
- MIT License 通り無保証
