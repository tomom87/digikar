# 生活習慣病療養計画書作成ツール — セットアップ手順

別紙様式9（初回）／別紙様式9の2（継続）対応のGAS（standalone）アプリ。

---

## 前提
- 共有スプレッドシート「〇〇内科_文書作成」が既に存在
- Drive上に Sheets形式テンプレートが2つアップ済：
  - `03_生活習慣病療養計画書_初回_様式9`
  - `04_生活習慣病療養計画書_継続_様式9の2`

## 1. Apps Script プロジェクト作成

1. [script.google.com](https://script.google.com) → 新規プロジェクト
2. プロジェクト名「生活習慣病療養計画書」
3. 以下4ファイルをペースト：
   - `Code.gs`
   - `AI.gs`
   - `templatePdf.gs`
   - `index.html`（HTML として追加）

## 2. 初期設定（Apps Scriptで手動実行）

### a. `initialSetup`
- 共有スプレッドシートのIDをプロンプトに貼り付け

### b. `setTemplateIdInit`
- 初回テンプレート（03_様式9）のSheets IDを登録 → `Config.TPL_LIFESTYLE_INIT`

### c. `setTemplateIdCont`
- 継続テンプレート（04_様式9の2）のSheets IDを登録 → `Config.TPL_LIFESTYLE_CONT`

### d. `setApiKey`
- Gemini APIキー（既存の主治医意見書アプリと同じものでOK）

## 3. デプロイ

1. デプロイ → 新しいデプロイ → ウェブアプリ
2. 実行ユーザー：自分 / アクセス：自分のみ
3. デプロイURL → 診療補助拡張機能の設定タブ「生活習慣病療養計画書」欄に登録

## 4. 動作確認

1. デジカルでテスト患者カルテを開く
2. 診療補助拡張機能 → 「生活習慣病療養計画書」
3. 新タブで開く（患者情報自動入力）
4. **様式切替**：上部で「初回」「継続」を選択（継続時は「回数」入力欄が現れる）
5. 検査値入力（または AIで一括入力）
6. 「保存 + PDF出力」 → 該当様式のテンプレが使われてPDF生成
7. 共有SSの `LifestylePlans` シートに行が追加

---

## シート

新規作成される：

### `LifestylePlans`
| 列 | A | B | C | D | E | F | G |
|---|---|---|---|---|---|---|---|
| ヘッダ | ID | Date | PatientID | PatientName | PrivateMemo | DetailJSON | IsDraft |

`Patients` `Doctors` `Config` は既存共有。

---

## 様式切替の仕組み

- フォーム上部の `formType` ラジオで `init`/`cont` を選択
- `saveRecord` 内で `formType` を判定し、対応するテンプレートIDを使い分け
- 出力PDFファイル名にも `_初回` `_継続` が付く
- `Config` の `TPL_LIFESTYLE_INIT` `TPL_LIFESTYLE_CONT` 両方が必要

---

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| 「テンプレートID（初回）が未設定」 | `setTemplateIdInit()` を実行 |
| 「テンプレートID（継続）が未設定」 | `setTemplateIdCont()` を実行 |
| 検査値（数値）がPDFで表示されない | フォーム入力の確認、`Config`のテンプレIDが正しいか |
| AIで「単位込み」の値が返る | プロンプトを再調整、または手動修正 |
