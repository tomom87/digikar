# 生活習慣病療養計画書作成ツール

**別紙様式9（初回）/ 別紙様式9の2（継続）** の生活習慣病療養計画書を作成するGASアプリ（standalone）。
検査値と目標をフォームに入力（またはAIで下書き）し、Drive上のSheetsテンプレートに `{{key}}` 置換をかけてPDFを出力する。
患者・医師マスタは他の書類アプリと共有スプレッドシートを共用する。

## 機能

- 画面上部で **初回 / 継続** を切り替え（`formType` = `init` / `cont`）。継続を選ぶと「回数」欄と「前回目標の達成状況」欄が表示される
- 様式に応じてテンプレートを自動的に使い分ける（`Config` の `TPL_LIFESTYLE_INIT` / `TPL_LIFESTYLE_CONT`）。
  出力ファイル名にも `_初回` `_継続` が付く（`yyyyMMdd_患者名_生活習慣病療養計画書_初回.pdf`）
- Webアプリ（`doGet`）のクエリパラメータで患者情報を受け取り、フォームの初期値に流し込む。
  `digikarId` が `Patients` シートの `DigikarPatientId` 列と一致すれば患者を自動選択し、履歴を表示する
- 患者名のサジェスト入力と既存患者の基本情報自動補完
- **AIで一括入力**: 自由記述の患者サマリーを Gemini に渡し、主病・体重・BMI・血圧・HbA1c・空腹時血糖・
  総コレステロール・中性脂肪・HDL・LDL・達成目標・行動目標・達成状況・栄養状態・特記事項をJSONで受け取る（`AI.gs`）
  - プロンプト側で「単位を付けず数値のみ」「記載がない項目は空文字（推測で埋めない）」を指示している
- フォーム構成: 患者情報 / 主病・記入医師 / AI自動入力・メモ / 検査値（採血日を含む）/ 目標 / その他（栄養状態・特記事項）
- **下書き保存** と **保存 + PDF出力**。下書きは履歴に「下書き」バッジ付きで並び、「この下書きを編集する」で編集モードに復帰できる
- 過去の計画書を選んで内容をコピーして再利用
- 履歴の一覧には様式（初回/継続）・主病・体重・HbA1c・血圧の要約を表示
- 生成PDFは base64 でブラウザに返され、そのままダウンロードされる

## 構成

```
共有 Google スプレッドシート（ScriptProperties の SHARED_SS_ID で参照）
  ├ Config          Key/Value（SETUP_DONE / INSTITUTION_* / GEMINI_API_KEY /
  │                 TPL_LIFESTYLE_INIT / TPL_LIFESTYLE_CONT）
  ├ Doctors         ID | Name（他アプリと共有）
  ├ Patients        ID | Name | Kana | … | DigikarPatientId（他アプリと共有）
  └ LifestylePlans  ID | Date | PatientID | PatientName | PrivateMemo | DetailJSON | IsDraft

Apps Script（standalone。共有SSへは SpreadsheetApp.openById でアクセス）
  ├ Code.gs        設定・マスタ取得・履歴・保存・様式別テンプレートの振り分け
  ├ AI.gs          Gemini 呼び出しと出力スキーマ定義
  ├ templatePdf.gs テンプレート複製 → {{key}} 置換 → PDF（チェックボックス・和暦変換ヘルパ付き）
  └ index.html     入力フォームUI（Bootstrap 5.3）

Drive
  ├ 初回テンプレート（Sheets形式・別紙様式9）
  └ 継続テンプレート（Sheets形式・別紙様式9の2）
```

`LifestylePlans` シートは実行時に自動作成される。`Patients` `Doctors` `Config` は共有前提。

## セットアップ

詳細な手順とトラブルシューティングは [SETUP.md](./SETUP.md) を参照。要点のみ:

**前提**: 共有スプレッドシート（`Patients` / `Doctors` / `Config`）と、Drive上にSheets形式のテンプレート2種
（初回＝様式9、継続＝様式9の2。`{{key}}` を埋めたもの）が用意されていること。

1. [script.google.com](https://script.google.com) で新規プロジェクトを作り、
   `Code.gs` `AI.gs` `templatePdf.gs` と `index.html`（HTMLファイル名は `index`）を貼り付ける
2. `initialSetup` を実行 — 共有スプレッドシートのID（URLの `/d/【ここ】/edit`）を登録。
   IDは ScriptProperties の `SHARED_SS_ID` に、`SETUP_DONE` は `Config` シートに保存される
3. `setTemplateIdInit` を実行 — 初回テンプレートのファイルID（→ `Config.TPL_LIFESTYLE_INIT`）
4. `setTemplateIdCont` を実行 — 継続テンプレートのファイルID（→ `Config.TPL_LIFESTYLE_CONT`）
5. （任意）`setApiKey` を実行 — Gemini APIキー（→ `Config.GEMINI_API_KEY`）。他の書類アプリと同じキーでよい
6. 「デプロイ → 新しいデプロイ → ウェブアプリ」。実行ユーザー: 自分、アクセス範囲は用途に応じて選ぶ
7. 発行されたURLを呼び出し側（Chrome拡張の設定など）に登録する

## 依存

- **SpreadsheetApp** — 共有スプレッドシートの読み書き（`openById`）
- **PropertiesService** — `SHARED_SS_ID` の保持
- **HtmlService** — フォームUIの配信
- **DriveApp** — テンプレートの複製と一時ファイルの削除（`templatePdf.gs`）
- **UrlFetchApp** — Gemini API の呼び出し
- **Utilities** — UUID・日付整形・base64エンコード・Blob生成
- **外部AI API**: Google Gemini（`gemini-2.5-pro` / `generativelanguage.googleapis.com`）。
  **APIキーは利用者が用意する**（[Google AI Studio](https://aistudio.google.com/apikey)）。リポジトリにキーは含まれない
- **CDN**: Bootstrap 5.3

## 免責

- 計画書の記載内容・医学的判断の**最終責任は記名する医師**にある。AIが埋めた検査値・目標は必ず原データと突き合わせて確認すること
- 療養計画書の様式・算定要件は改定される。**最新の様式は各自で厚生労働省の公表資料を確認**し、テンプレートを更新すること
- 患者情報を外部AI APIへ送信する構成である。利用するAPIの規約・データ取扱い（学習利用の有無）と
  院内規程を確認したうえで、利用者の責任で運用すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
