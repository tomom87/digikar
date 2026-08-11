# 主治医意見書作成ツール

介護保険の**主治医意見書**を、フォーム入力（＋AIによる下書き自動入力）からPDFまで作成するGASアプリ。
Googleスプレッドシートにバインドして使い、患者マスタ・医師マスタ・過去の意見書をそのスプレッドシートで管理する。
スタッフが下書きを保存し、医師が続きを埋めて確定・PDF出力する運用を想定している。

## 機能

- スプレッドシートのカスタムメニュー **「★主治医意見書」**（`ツールを起動` / `初期設定（医療機関情報）` / `医師を追加` / `Gemini APIキーの登録`）
- Webアプリ（`doGet`）としても起動可能。クエリパラメータ（`digikarId` `name` `kana` `gender` `birthEra` `birthY` `birthM` `birthD` `age` `zip` `address` `tel` `insurerNo` `insuredNo`）で患者情報を受け取り、フォームの初期値に流し込む
- `digikarId` が `Patients` シートの `DigikarPatientId` 列と一致すれば、その患者を自動選択して履歴を表示。未登録なら保存時に列へ書き込む
- 患者名のサジェスト入力（`Patients` シートから候補生成）、既存患者は基本情報を自動補完
- **AIで一括入力**: 自由記述のサマリーを Gemini に渡し、意見書の各フィールドをJSONで受け取ってフォームへ流し込む（`AI.gs`）
  - 対象は傷病名・発症年月日、安定性、経過及び治療内容、特別な医療、障害/認知症高齢者の日常生活自立度、
    短期記憶・認知能力・伝達能力、BPSD、麻痺・拘縮・筋力低下等の身体状況、移動・栄養・摂食、
    現在あるかまたは今後発生の可能性の高い状態とその対処方針、医療系サービスの必要性、サービス提供時の留意事項、感染症、特記すべき事項
- フォームは厚労省様式に沿った5セクション構成（1. 傷病に関する意見 / 2. 特別な医療（過去14日間） / 3. 心身の状態に関する意見 / 4. 生活機能とサービスに関する意見 / 5. 特記すべき事項）
- **一時保存（下書き）** と **保存 + PDF出力** の2系統。下書きは履歴に「下書き」バッジ付きで並び、「この下書きを編集する」で編集モードに復帰できる
- 過去の意見書を選んで「コピーして入力」で内容を再利用
- PDF生成は2方式
  - 既定: `PDF.gs` がHTMLを組み立てて `getAs(MimeType.PDF)` でPDF化（A4・表裏2ページ相当のレイアウトを自前で描画）
  - `Config` の `PDF_METHOD` が `template` かつ `TPL_SHUJII`（テンプレートSheetsのファイルID）があるとき: `templatePdf.gs` の `generatePdfFromTemplate()` がテンプレートを複製して `{{key}}` を置換しPDF化。現状マッピング済みなのは**ヘッダ項目**（記入日・氏名・ふりがな・〒・住所・電話・生年月日・年齢・性別・医師名・医療機関情報）まで
- 生成PDFはブラウザへ base64 で返し、そのままダウンロードされる。ファイル名は `yyyyMMdd_患者名_主治医意見書.pdf`

## 構成

```
Google スプレッドシート（このアプリをバインドする先）
  ├ Config    Key/Value（SETUP_DONE / INSTITUTION_* / GEMINI_API_KEY / PDF_METHOD / TPL_SHUJII）
  ├ Doctors   ID | Name
  ├ Patients  ID | Name | Kana | Gender | BirthEra | BirthY | BirthM | BirthD | Age
  │           | Zip | Address | Tel | InsurerNo | InsuredNo | DigikarPatientId
  └ Opinions  ID | Date | PatientID | PatientName | PrivateMemo | DetailJSON | IsDraft

Apps Script（スプレッドシートに bound）
  ├ Code.gs        メニュー・設定・マスタ取得・履歴・保存・PDF方式の振り分け
  ├ AI.gs          Gemini 呼び出しと出力スキーマ定義
  ├ PDF.gs         HTML組み立て → PDF（既定方式）
  ├ templatePdf.gs Sheetsテンプレート方式のPDF生成（任意）
  └ index.html     入力フォームUI（Bootstrap 5.3）

Drive（テンプレート方式を使う場合のみ）
  └ 主治医意見書テンプレート（Sheets形式・{{key}} 入り）
```

シート `Config` `Doctors` `Patients` `Opinions` はいずれも実行時に自動作成される。

## セットアップ

詳細な手順とシート定義は [SETUP.md](./SETUP.md) を参照。要点のみ:

1. **スプレッドシートを作る** → 「拡張機能 → Apps Script」を開く
2. `Code.gs` `AI.gs` `PDF.gs` `index.html`（HTMLファイル名は `index`）を貼り付ける。
   デフォルトの `myFunction()` は削除する。テンプレート方式PDFを使う場合は `templatePdf.gs` も追加する
3. 保存してスプレッドシートをリロード → メニュー **「★主治医意見書」** が出る
4. **初期設定（医療機関情報）** を実行 — 医療機関名・所在地・電話・FAXを入力（`Config` に保存される）
5. **医師を追加** を実行 — 意見書を記入する医師を登録（後からいつでも追加可）
6. （任意）**Gemini APIキーの登録** — AI自動入力を使う場合のみ。使わないなら未設定でよい
7. 起動は「ツールを起動」（モーダル）か、「デプロイ → 新しいデプロイ → ウェブアプリ」（別タブ／拡張機能連携）

テンプレート方式を使う場合は、`Config` シートに `PDF_METHOD` = `template`、`TPL_SHUJII` = テンプレートのファイルID を追加する。

## 依存

- **SpreadsheetApp** — マスタ・履歴・設定の読み書き、カスタムメニューとダイアログ
- **HtmlService** — フォームUIの配信（モーダル／Webアプリ）
- **DriveApp** — テンプレート方式PDFでのテンプレート複製・一時ファイル削除（`templatePdf.gs`）
- **UrlFetchApp** — Gemini API の呼び出し
- **Utilities** — UUID・日付整形・base64エンコード・Blob生成
- **外部AI API**: Google Gemini（`gemini-2.5-pro` / `generativelanguage.googleapis.com`）。
  **APIキーは利用者が用意する**（[Google AI Studio](https://aistudio.google.com/apikey)）。メニューから登録すると `Config` シートの `GEMINI_API_KEY` に保存される
- **CDN**: Bootstrap 5.3

## 免責

- 意見書の記載内容・医学的判断の**最終責任は記名する主治医**にある。AIの出力は下書きにすぎず、
  全項目を目視で確認・修正してから提出すること
- 主治医意見書の様式は改定される。**最新の様式は各自で厚生労働省・保険者の公表資料を確認**し、
  テンプレート／PDFレイアウトを更新すること
- 患者情報を外部AI APIへ送信する構成である。利用するAPIの規約・データ取扱い（学習利用の有無）と
  院内規程を確認したうえで、利用者の責任で運用すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
