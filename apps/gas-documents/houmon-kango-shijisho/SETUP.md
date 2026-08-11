# 訪問看護指示書作成ツール — セットアップ手順

別紙様式16（厚労省）に基づく訪問看護指示書のGAS（standalone）アプリ。

---

## 前提
- 共有スプレッドシート「〇〇内科_文書作成」が既に存在
- `Patients` `Doctors` `Config` シートが共有されている（主治医意見書アプリで作成済）
- Drive上に Google Sheets 形式のテンプレート（`05_訪問看護指示書_様式16`）がアップ済

---

## 1. Apps Script プロジェクト作成（standalone）

1. [script.google.com](https://script.google.com) → 新規プロジェクト
2. プロジェクト名「訪問看護指示書」
3. デフォルトの `Code.gs` を全削除
4. このフォルダの以下4ファイルをそれぞれペースト：
   - `Code.gs`
   - `AI.gs`（`+` → スクリプト → 名前 `AI`）
   - `templatePdf.gs`（`+` → スクリプト → 名前 `templatePdf`）
   - `index.html`（`+` → HTML → 名前 `index`）

> **注**：このアプリはスプレッドシート bound ではなく **standalone**。共有SSへは `SpreadsheetApp.openById(SHARED_SS_ID)` でアクセス。

## 2. 初期設定

Apps Script エディタで以下の関数を**手動実行**：

### a. `initialSetup`
- 共有スプレッドシート「〇〇内科_文書作成」の **ID** をプロンプトに貼り付け
- URLの `https://docs.google.com/spreadsheets/d/【ここがID】/edit` 部分

### b. `setTemplateId`
- Drive上の Google Sheets テンプレート「05_訪問看護指示書_様式16」の **ID** をプロンプトに貼り付け
- このIDは `Config` シートの `TPL_VN_ORDER` キーに保存される

### c. `setApiKey`
- Gemini APIキーを登録（主治医意見書と同じものでOK）
- `Config` の `GEMINI_API_KEY` に保存

> 主治医意見書アプリで既に `GEMINI_API_KEY` を登録済なら省略可。

## 3. デプロイ

1. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」
2. 実行ユーザー：自分
3. アクセス：自分のみ（暫定）
4. デプロイURLを控える → 診療補助拡張機能の設定タブの「訪問看護指示書」欄に登録

## 4. 動作確認

1. デジカルでテスト患者カルテを開く
2. 診療補助拡張機能 → ツールタブ → 「カルテから患者情報を取得」 → 「訪問看護指示書」
3. 新タブでこのアプリが開く（患者情報自動入力）
4. メモ欄に患者サマリーを入力 → 「AIで一括入力」
5. 「保存 + PDF出力」 → PDFがダウンロード
6. 共有SSの `VnOrders` シートに行が追加されることを確認
7. テンプレ未マッピング項目（チェックボックス系：寝たきり度・認知症・装着医療機器など）はPDFに `{{chk_xxx}}` がそのまま出る → Phase C で対応

---

## シート

新規作成される（既存のシートは触らない）：

### `VnOrders`
| 列 | A | B | C | D | E | F | G |
|---|---|---|---|---|---|---|---|
| ヘッダ | ID | Date | PatientID | PatientName | PrivateMemo | DetailJSON | IsDraft |

`Patients` `Doctors` `Config` は主治医意見書アプリと共有。

---

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| 「SHARED_SS_ID未設定」 | `initialSetup()` を再実行 |
| 「テンプレートIDが未設定」 | `setTemplateId()` を実行 |
| PDFに `{{...}}` がそのまま出る | フォームに該当キーが値を持っていない → Phase C で完全対応 |
| 「テンプレートが開けません」 | テンプレートが Sheets形式（.gsheet）になっているか確認、IDが正しいか確認 |
| 401/403 エラー | デプロイのアクセス権限・実行ユーザー設定を確認 |
