# 訪問看護指示書作成ツール

厚労省 **別紙様式16** の訪問看護指示書を作成するGASアプリ（standalone）。
傷病名・現在の状況・留意事項をフォームに入力（またはAIで下書き）し、Drive上のSheetsテンプレートに
`{{key}}` 置換をかけてPDFを出力する。患者・医師マスタは他の書類アプリと共有スプレッドシートを共用する。

## 機能

- Webアプリ（`doGet`）のクエリパラメータで患者情報を受け取り、フォームの初期値に流し込む。
  `digikarId` が `Patients` シートの `DigikarPatientId` 列と一致すれば患者を自動選択し、履歴を表示する
- 患者名のサジェスト入力と既存患者の基本情報自動補完
- **指示期間の自動計算**: 訪問看護指示期間（自）を入力すると、（至）が未入力なら6ヶ月後の前日を自動セット
- 点滴注射指示期間（自・至）も別途入力可能
- **AIで一括入力**: 自由記述の患者サマリーを Gemini に渡し、傷病名1〜3・現在の病状/治療状況・投与中の薬剤・
  意識状態・寝たきり度・認知症の状況・要介護認定・褥瘡・装着使用医療機器・
  留意事項および指示事項（I〜V）・点滴注射の指示・緊急時連絡先・不在時の対応・特記すべき留意事項をJSONで受け取る（`AI.gs`）
  - プロンプト側で「選択肢は厳密に選ぶ」「記載がない項目は空文字（推測で埋めない）」を指示している
- フォーム構成: 患者情報 / 過去の指示書 / 指示書情報（記入医師・訪問看護ステーション名・各指示期間）/
  AI自動入力・メモ / 1. 主たる傷病名 / 2. 現在の状況 / 3. 留意事項及び指示事項 / 4. 在宅患者訪問点滴注射に関する指示 / 5. 緊急時・特記
- **下書き保存** と **保存 + PDF出力**。下書きは履歴に「下書き」バッジ付きで並び、「この下書きを編集する」で編集モードに復帰できる
- 過去の指示書を選んで内容をコピーして再利用
- 生成PDFは base64 でブラウザに返され、そのままダウンロードされる（`yyyyMMdd_患者名_訪問看護指示書.pdf`）
- テンプレート置換は**ヘッダ＋指示期間＋本文テキスト項目**に対応。寝たきり度・認知症ランク・装着医療機器などの
  チェックボックス系（`chk_*`）はテンプレート側が未対応で、値が渡らないと `{{...}}` がPDFに残る（[SETUP.md](./SETUP.md) のトラブルシューティング参照）

> フォームの「緊急時の連絡先」には初期値としてサニタイズ済みのプレースホルダ文字列が入っている。
> 導入時に各医療機関の名称・電話番号へ書き換えること。

## 構成

```
共有 Google スプレッドシート（ScriptProperties の SHARED_SS_ID で参照）
  ├ Config    Key/Value（SETUP_DONE / INSTITUTION_* / GEMINI_API_KEY / TPL_VN_ORDER）
  ├ Doctors   ID | Name（他アプリと共有）
  ├ Patients  ID | Name | Kana | … | DigikarPatientId（他アプリと共有）
  └ VnOrders  ID | Date | PatientID | PatientName | PrivateMemo | DetailJSON | IsDraft

Apps Script（standalone。共有SSへは SpreadsheetApp.openById でアクセス）
  ├ Code.gs        設定・マスタ取得・履歴・保存・テンプレート置換マップ生成
  ├ AI.gs          Gemini 呼び出しと出力スキーマ定義
  ├ templatePdf.gs テンプレート複製 → {{key}} 置換 → PDF（チェックボックス・和暦変換ヘルパ付き）
  └ index.html     入力フォームUI（Bootstrap 5.3）

Drive
  └ 訪問看護指示書テンプレート（Sheets形式・別紙様式16・{{key}} 入り）
```

`VnOrders` シートは実行時に自動作成される。`Patients` `Doctors` `Config` は共有前提（既存シートには手を加えない）。

## セットアップ

詳細な手順とトラブルシューティングは [SETUP.md](./SETUP.md) を参照。要点のみ:

**前提**: 共有スプレッドシート（`Patients` / `Doctors` / `Config`）と、Drive上のSheets形式テンプレート
（別紙様式16に `{{key}}` を埋めたもの）が用意されていること。

1. [script.google.com](https://script.google.com) で新規プロジェクトを作り、デフォルトの `Code.gs` を全削除してから
   `Code.gs` `AI.gs` `templatePdf.gs` と `index.html`（HTMLファイル名は `index`）を貼り付ける
2. `initialSetup` を実行 — 共有スプレッドシートのID（URLの `/d/【ここ】/edit`）を登録。
   IDは ScriptProperties の `SHARED_SS_ID` に保存される
3. `setTemplateId` を実行 — テンプレートのファイルIDを登録（→ `Config.TPL_VN_ORDER`）
4. （任意）`setApiKey` を実行 — Gemini APIキー（→ `Config.GEMINI_API_KEY`）。他の書類アプリと同じキーでよい
5. 「デプロイ → 新しいデプロイ → ウェブアプリ」。実行ユーザー: 自分、アクセス範囲は用途に応じて選ぶ
6. 発行されたURLを呼び出し側（Chrome拡張の設定など）に登録する

テンプレートが Sheets形式（`.gsheet`）になっていること、IDが正しいことが動作の前提。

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

- 指示書の記載内容・医学的判断の**最終責任は記名する主治医**にある。AIの出力は下書きにすぎず、
  指示期間・薬剤・処置内容は必ず目視で確認・修正してから交付すること
- 指示書の様式は改定される。**最新の様式は各自で厚生労働省の公表資料を確認**し、テンプレートを更新すること
- 患者情報を外部AI APIへ送信する構成である。利用するAPIの規約・データ取扱い（学習利用の有無）と
  院内規程を確認したうえで、利用者の責任で運用すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
