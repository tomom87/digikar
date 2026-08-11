# テンプレートツールキット

厚労省様式の xlsx 雛形に **`{{key}}` プレースホルダを埋め込む**ためのPythonスクリプトと、
埋め込んだテンプレートからPDFを生成するGASモジュール群。
[`../document-creator/`](../document-creator/) および個別の書類作成アプリが使うテンプレートは、ここの手順で作る。

対象様式は、主治医意見書 / 生活習慣病療養計画書（別紙様式9・様式9の2）/ 訪問看護指示書（別紙様式16）。
**xlsx の原本と生成物はこのリポジトリに含まれない**（各自が厚労省・自治体の公表様式を入手して配置する）。

## 機能

| ファイル | 役割 |
|---|---|
| `generate_placeholders.py` | 原本xlsxのセル値を `{{key}}` に置換した版を生成する。書式・列幅・結合セルは保持 |
| `inspect_with_merges.py` | xlsxの結合セル範囲と左上セルの値を一覧化し、どのセルに何が入っているかを可視化する |
| `merge_inspect.txt` | `inspect_with_merges.py` の出力サンプル（対象4様式のシート構成・結合セル・既存値の一覧） |
| `SCHEMA.md` | プレースホルダの一覧・命名規約・様式別の反映状況・チェックボックスの扱い |
| `bound.gs` | テンプレSS（およびその複製）にバインドする薄いスクリプト。`★PDF出力` メニューを追加する |
| `templatePdf.gs` | Sheetsテンプレートを複製 → `{{key}}` 置換 → PDF化する共通モジュール |

**`generate_placeholders.py`**

- `REPLACEMENTS` に「(シート名, セル座標, 期待される元の値, 新しい値)」を列挙して一括置換する
- 期待値の照合規約: 文字列＝一致した場合のみ置換 / `""`＝元セルが空のときだけ書き込み / `None`＝強制上書き。
  一致しなければ `[WARN]` を出してスキップするので、様式改定で座標がずれた場合に気づける
- 併せて不要シートの削除（`SHEETS_TO_DELETE`）と、統合テンプレSSで使う名前へのシート名変更（`SHEET_RENAMES`）を行う。
  リネームは冪等（すでに新名なら何もしない）
- スクリプト冒頭の `ROOT` は各自の環境のパスに書き換えて使う。入力は `Originals/`、出力は `WithPlaceholders/`

**`templatePdf.gs`**（個別の書類作成アプリが利用）

- `generatePdfFromTemplate(templateId, replacements, fileName)` — テンプレートを一時コピーし、
  全シートを走査して `{{key}}` を置換 → PDF Blob を返し、一時ファイルを削除する
- `normalizeReplacements_()` — `chk_*` / `r_*` のキーは truthy を `☑`、falsy を `☐` に正規化。真偽値もそのまま扱える
- `buildRadioMap(prefix, options, selected)` / `buildCheckMap(prefix, options, selectedCsv)` — 単一選択・複数選択の☑/☐展開ヘルパ
- `formatJpDate(input)` — `YYYY-MM-DD` または `Date` を `令和XX年XX月XX日` 形式へ（令和／平成／昭和に対応）

**`bound.gs`**（統合テンプレSS＋そこから複製されたライブシートが利用）

- `onOpen` でメニュー **「★PDF出力」→「現在の書類をPDF化して保存」** を追加する
- 中央GASの `?action=exportPdf&sheetId=...` を新しいタブで開くだけの薄いプロキシ。
  PDF生成の本体ロジックは中央GAS側にあるため、ページ設定を直しても bound script の再配布は不要
- `CENTRAL_GAS_URL` が `REPLACE_ME` のままなら、その旨を警告ダイアログで通知する

## 構成

```
（利用者が用意するローカル作業ディレクトリ）
  ├ Originals/          厚労省様式の原本xlsx（不変。リポジトリには含まれない）
  ├ WithPlaceholders/   generate_placeholders.py の出力（Driveへインポートする対象）
  ├ generate_placeholders.py
  └ inspect_with_merges.py

Google Drive
  └ 統合テンプレSS ← WithPlaceholders/ の各xlsxを「シートを追加」でインポート
       ├ 主治医意見書_表 / 主治医意見書_裏 / 訪問看護指示書 / 生活習慣病_初回 / 生活習慣病_継続
       └ bound.gs（拡張機能 → Apps Script に貼る。★PDF出力メニュー）

Apps Script
  ├ 中央GAS（document-creator）… テンプレSSを複製してライブシートを作り、PDFを出力
  └ 個別アプリ（shujii-ikensho など）… templatePdf.gs でテンプレートを複製してPDF化
```

主治医意見書だけ表裏2シート構成なのは、原本がA4両面1枚で xlsx も2シートに分かれているため。
Sheets→PDF は全シートを連結出力するので、1ファイルに2シート置くだけで2ページPDFになる。

## セットアップ

### 1. プレースホルダ入りxlsxを作る

1. 作業ディレクトリに `Originals/` を作り、厚労省様式の xlsx を置く
2. `generate_placeholders.py` の `ROOT` を自分の環境のパスに書き換える
3. 対象ファイルのセル座標・期待値を `REPLACEMENTS` に定義する
   - 座標の当たりを付けるには `inspect_with_merges.py` を実行し、結合セルと既存値の一覧（`merge_inspect.txt` 形式）を見る
   - 空の結合セルにプレースホルダを置く場合は、期待値に `""` を指定して左上セルへ書き込む
4. `pip install openpyxl` → `python generate_placeholders.py` を実行し、`[WARN]` が出ていないか確認する
5. 出力は `WithPlaceholders/` に生成される

### 2. 統合テンプレSSを作る

1. Google Drive で新規スプレッドシートを作る
2. 「ファイル → インポート → アップロード」で `WithPlaceholders/` の各xlsxを **「シートを追加」** でインポートする
3. シート名を `主治医意見書_表` / `主治医意見書_裏` / `訪問看護指示書` / `生活習慣病_初回` / `生活習慣病_継続` に正確に揃え、
   新規作成時の `Sheet1` や旧様式のシートは削除する（最終的に5シート）
4. 「拡張機能 → Apps Script」でデフォルトの `Code.gs` を全削除し、`bound.gs` を貼り付ける
5. `CENTRAL_GAS_URL` を中央GAS（[`../document-creator/`](../document-creator/)）のデプロイURLに書き換えて保存する
6. テンプレSSをリロードし、メニューに「★PDF出力」が出れば完了
7. テンプレSSのファイルIDを控え、中央GASの初期設定（`TPL_SS_ID`）に登録する

> bound script は `makeCopy()` で各ライブシートにも複製される。テンプレSS側で更新しても
> **既存のライブシートには反映されない**（新規作成分から反映）。

### 3. テンプレートを直したいとき

- **レイアウト微調整（罫線・列幅・印刷範囲）**: テンプレSSを直接編集する。コード変更は不要。既存ライブシートには反映されない
- **様式改定への対応**: 新しい原本を `Originals/` に置き、必要なら `REPLACEMENTS` を更新して再生成 →
  テンプレSSの該当シートを削除して再インポート → シート名を戻す
- **プレースホルダの追加**: `SCHEMA.md` で対象セルを特定 → `REPLACEMENTS` に追記 → 再生成 → シート差し替え →
  GAS側の置換マップ（`document-creator/Code.gs` の `buildHeaderReplacements_()` など）にも同じキーを追加する。
  キー名は対応するアプリの `index.html` のフォーム `name` 属性と一致させる

プレースホルダ名の一覧、様式別の反映状況、チェックボックス（`{{chk_*}}` → `☑`/`☐`）の扱いは [SCHEMA.md](./SCHEMA.md) を参照。

## 依存

- **Python 3** + **openpyxl** — `generate_placeholders.py` / `inspect_with_merges.py`
- **GAS: SpreadsheetApp**（`createTextFinder` による置換・カスタムメニュー・ダイアログ）
- **GAS: DriveApp**（テンプレートの複製と一時ファイルの削除）
- **GAS: HtmlService**（`bound.gs` が中央GASを新しいタブで開くためのダイアログ）
- **GAS: Utilities**（Blob生成）
- 外部AI APIは使用しない
- xlsx の原本・生成物・Sheetsテンプレートは利用者が用意する（リポジトリには含まれない）

## 免責

- テンプレートから生成される書類の記載内容・医学的判断の**最終責任は記名する医師**にある
- **公的様式は改定される。最新の様式は各自で厚生労働省・自治体の公表資料を確認**し、原本を差し替えて再生成すること。
  座標ベースの置換なので、様式が変わると `REPLACEMENTS` の見直しが必要になる
- `SCHEMA.md` やスクリプト中に現れる医療機関名・住所・電話番号・氏名はすべて**サニタイズ済みのプレースホルダ**。
  各医療機関の値に置き換えて使うこと
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
