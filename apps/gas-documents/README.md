# apps/gas-documents/

Google Apps Script（GAS）で動く医療文書作成ツール集。デジカルのカルテ画面から
[`extensions/clinical-tools`](../../extensions/clinical-tools/) が患者情報をクエリパラメータとして渡し、
各アプリが厚労省様式のPDFを生成する。すべて非公式のコミュニティ実装。

ソース中の `〇〇内科クリニック` `〇〇県〇〇市〇〇町1-2-3` `03-0000-0000` `〇〇　太郎` などは
**サニタイズ済みのプレースホルダ**。導入時は各医療機関の値に置き換えて使う。

## アプリ一覧

| アプリ | 対象書類 | 場所 |
|---|---|---|
| 統合書類作成アプリ | 主治医意見書 / 訪問看護指示書 / 生活習慣病療養計画書（初回・継続）の4種を1プロジェクトで | [`document-creator/`](./document-creator/) |
| 主治医意見書 | 介護保険 主治医意見書 | [`shujii-ikensho/`](./shujii-ikensho/) |
| 生活習慣病療養計画書 | 別紙様式9（初回）/ 別紙様式9の2（継続） | [`seikatsushukan-plan/`](./seikatsushukan-plan/) |
| 訪問看護指示書 | 別紙様式16 | [`houmon-kango-shijisho/`](./houmon-kango-shijisho/) |
| SOAP録音アプリ | （書類様式ではない）訪問診療の会話音声 → SOAP下書き | [`soap-recorder/`](./soap-recorder/) |
| テンプレートツールキット | xlsx雛形への `{{key}}` 埋め込みスクリプトとPDF出力用GASモジュール | [`template-toolkit/`](./template-toolkit/) |

`document-creator/` は個別3アプリ（`shujii-ikensho` / `seikatsushukan-plan` / `houmon-kango-shijisho`）を
1プロジェクトに統合した後継版で、PDFの作り方が異なる（個別版＝フォーム入力→サーバでPDF生成、
統合版＝Sheetsのライブファイルを医師が直接編集→メニューからPDF出力）。
統合版へ移行した場合の旧アプリの扱いは [`document-creator/SETUP.md`](./document-creator/SETUP.md) の第4章を参照。

## 構成（共通）

```
Google スプレッドシート（共有・1個）
  ├ Config    … Key/Value 設定（医療機関情報・APIキー・テンプレID）
  ├ Doctors   … 医師マスタ（ID / Name）
  ├ Patients  … 患者マスタ（氏名・生年月日・住所…・DigikarPatientId）
  └ 各アプリのログシート（Opinions / VnOrders / LifestylePlans / LiveSheets）

Google Drive
  ├ Sheets形式のテンプレート（厚労省様式に {{key}} を埋めたもの）
  └ 出力PDF / ライブ .gsheet の保存先フォルダ

GAS Webアプリ（doGet）
  └ index.html（Bootstrap 5.3 のフォームUI）
```

- `shujii-ikensho` はスプレッドシートに **bound**（カスタムメニューを持つ）。他はすべて **standalone** で、
  共有スプレッドシートには `SpreadsheetApp.openById()` でアクセスする。
- 患者マスタの `DigikarPatientId` 列にデジカル内部IDを保存し、次回以降の自動マッチに使う。

## 共通のデプロイ手順（要点）

1. [script.google.com](https://script.google.com) で新規プロジェクトを作る
   （`shujii-ikensho` のみ、共有スプレッドシートの「拡張機能 → Apps Script」から作る）
2. 各フォルダの `*.gs` をスクリプトファイルとして、`index.html` を **HTMLファイル名 `index`** として貼り付ける
   （デフォルトの `Code.gs` の中身は全削除してから貼る）
3. アプリごとの初期設定関数を Apps Script エディタから手動実行する（関数名は各READMEの「セットアップ」参照）
4. 「デプロイ → 新しいデプロイ → ウェブアプリ」。実行ユーザー: **自分**、アクセス範囲は用途に応じて選ぶ
5. 初回実行時に権限承認（Drive・スプレッドシート・外部通信）を許可する
6. 発行されたWebアプリURLを呼び出し側に登録する
   （`extensions/clinical-tools` は `src/App.tsx` の `DOC_CREATOR_URL` を書き換えてリビルド）
7. コードを直したら「デプロイの管理 → 編集 → 新バージョン → デプロイ」で再デプロイする
   （新規デプロイを作るとURLが変わるので注意）

## 依存

- **Googleサービス**: SpreadsheetApp / DriveApp / HtmlService / PropertiesService / UrlFetchApp / Utilities / ScriptApp
- **外部AI API**: Google Gemini（`generativelanguage.googleapis.com`）。
  **APIキーは利用者が用意する**（[Google AI Studio](https://aistudio.google.com/apikey) 等）。リポジトリにキーは含まれない
- **CDN**: Bootstrap 5.3（フォームUIのCSS/JS）
- `template-toolkit/` の xlsx 編集スクリプトのみ Python + openpyxl

## 免責

- 生成物の記載内容・医学的判断の**最終責任は記名する医師**にある。AIの出力はあくまで下書きで、
  必ず全項目を目視確認・修正してから交付・提出すること
- 公的様式は改定される。**最新の様式は各自で厚生労働省・自治体の公表資料を確認**し、テンプレートを更新すること
- 患者情報を外部AI APIへ送信する構成のため、利用するAPIの規約・データ取扱い（学習利用の有無）・
  院内規程・関連ガイドラインを確認したうえで、利用者の責任で運用すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
