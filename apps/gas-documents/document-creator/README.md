# 統合書類作成アプリ（Document Creator）

主治医意見書・訪問看護指示書・生活習慣病療養計画書（初回／継続）の**4書類を1つのGASプロジェクト**で扱う統合版。
最小限のフォームで患者と書類種別を選ぶと、テンプレートを複製した「ライブ .gsheet」がDriveに作られる。
医師はそのスプレッドシートを直接編集し、シートのメニュー **「★PDF出力」** からPDFを患者フォルダへ保存する。

個別アプリ（[`../shujii-ikensho/`](../shujii-ikensho/) など）がフォーム入力→サーバでPDF生成だったのに対し、
本アプリは**Sheets上で直接編集**する方式で、患者×書類ごとに1つのライブファイルを永続保持する。

## 機能

- 1プロジェクトで4種の書類に対応（`DOC_TYPES`: `shujii` / `vnOrder` / `lifestyleInit` / `lifestyleCont`）
  - 主治医意見書はテンプレートSSの `主治医意見書_表` `主治医意見書_裏` の2シートを使い、自然に2ページPDFになる
- Webアプリ（`doGet`）のクエリパラメータで `docType` と患者情報を受け取り、書類種別とフォームの初期値に反映する
  （[`extensions/clinical-tools`](../../../extensions/clinical-tools/) のサイドパネルから起動する想定）
- 患者の同定は「フォームの `patientId` → `digikarId` の一致 → 新規作成」の順。新規なら `Patients` シートに行を追加し、
  既存行に `DigikarPatientId` が空なら埋める
- 書類種別に応じてフォームの入力欄が切り替わる（訪問看護指示書＝指示期間4欄、生活習慣病継続＝「回数」欄）
- 訪問看護指示期間（自）を入力すると、（至）が未入力なら6ヶ月後の前日を自動セット
- **ライブシートの作成／再開**（`openOrCreateLiveSheet`）
  - 初回: テンプレSSを患者フォルダへコピー → 対象シート以外を削除 → ヘッダの `{{key}}` を置換 →
    非表示の `_meta` シート（患者名・患者ID・書類種別・書類ラベル・作成日時）を追加
  - 2回目以降: 既存ファイルを開き直し、`令和/平成/昭和 XX年XX月XX日` 形式の日付と残存 `{{recordDate}}` を**今日の日付に更新**（ロールフォワード）
  - 患者フォルダ（`患者_氏名_patID`）はライブ保存先フォルダ配下に自動作成される
- **PDF出力エンドポイント**（`doGet?action=exportPdf&sheetId=...`）
  - Drive Export URL でPDF化（A4縦・余白0.2インチ・`scale=4`＝ページに合わせる・グリッド線/シート名/ページ番号なし）
  - `_meta` を隠したうえで、`患者名_yyyyMMdd_書類ラベル.pdf` としてライブシートと同じ患者フォルダに保存。
    同日に複数回出力しても `(2)` `(3)` … を付けて重複を避ける
  - 完了画面／エラー画面をHTMLで返す（PDFを開くリンク・患者フォルダを開くリンク付き）
  - PDF生成ロジックは中央GAS側に集約されているため、ページ設定を直したいときは中央GASを再デプロイするだけで
    既存の全ライブシートに反映される（各ライブシートの bound script は書き換え不要）
- **履歴表示**: 患者フォルダ内のPDFを書類ラベルで絞り込み、新しい順に一覧（ファイル名＋リンク）
- 中央GASと対になる bound script は [`../template-toolkit/bound.gs`](../template-toolkit/bound.gs)。
  テンプレSSに貼っておくと `makeCopy()` で各ライブシートにも複製され、「★PDF出力」メニューを提供する

## 構成

```
[Chrome拡張 clinical-tools]
      │ docType=shujii&name=…&digikarId=… で新タブを開く
      ▼
[中央GAS Webアプリ（このアプリ）]
   doGet → index.html（最小フォーム）
   「シートを開く」→ openOrCreateLiveSheet
      │
      ▼
[Drive: ライブ保存先フォルダ/患者_氏名_pat_xxx/]
   氏名_主治医意見書.gsheet   ← テンプレ複製＋ヘッダ埋込。bound.gs の「★PDF出力」メニュー付き
      │ 医師がSheets上で直接編集 → メニュー実行 → 中央GASの exportPdf を呼ぶ
      ▼
   氏名_yyyyMMdd_主治医意見書.pdf  ← 同じ患者フォルダに保存
```

```
共有 Google スプレッドシート（ScriptProperties の SHARED_SS_ID で参照）
  ├ Config      Key/Value（SETUP_DONE / TPL_SS_ID / LIVE_FOLDER_ID / INSTITUTION_*）
  ├ Doctors     ID | Name
  ├ Patients    ID | Name | Kana | … | DigikarPatientId
  └ LiveSheets  PatientID | DocType | FileID | FolderID | CreatedAt | UpdatedAt

Drive
  ├ 統合テンプレSS（5シート: 主治医意見書_表 / 主治医意見書_裏 / 訪問看護指示書 /
  │                 生活習慣病_初回 / 生活習慣病_継続）＋ bound.gs
  └ ライブ保存先フォルダ（患者ごとのサブフォルダに .gsheet と .pdf）

Apps Script（standalone）
  ├ Code.gs     設定・ライブシート管理・PDF出力エンドポイント
  └ index.html  最小フォームUI（Bootstrap 5.3）
```

`Doctors` `Patients` `LiveSheets` は実行時に自動作成される。

## セットアップ

全体像・移行手順・ページ崩れ時の対処は [SETUP.md](./SETUP.md) を参照。要点のみ:

1. **統合テンプレSSを作る** — 4つのxlsx雛形を「シートを追加」でインポートし、シート名を
   `主治医意見書_表` / `主治医意見書_裏` / `訪問看護指示書` / `生活習慣病_初回` / `生活習慣病_継続` に正確に揃える（最終的に5シート）。
   雛形の作り方は [`../template-toolkit/README.md`](../template-toolkit/README.md)
2. **テンプレSSに bound script を追加** — 「拡張機能 → Apps Script」に [`../template-toolkit/bound.gs`](../template-toolkit/bound.gs) を貼り、
   `CENTRAL_GAS_URL` を手順5のデプロイURLに書き換える（**編集するのはここだけ**）。リロードして「★PDF出力」メニューが出ればOK
3. **ライブ保存先フォルダを作る** — Driveに新規フォルダを作り、フォルダIDを控える
4. **中央GASを作る** — [script.google.com](https://script.google.com) で新規プロジェクトを作り、
   `Code.gs` と `index.html`（HTMLファイル名は `index`）を貼り付ける
5. **初期設定を実行** — standalone なので `SpreadsheetApp.getUi()` のプロンプトは使えない。
   `initialSetup()` 関数の先頭にある `SHARED_SS_ID` / `TPL_SS_ID` / `LIVE_FOLDER_ID` の3変数に値を書き込んで保存し、
   エディタから `initialSetup` を実行する（初回は権限承認）。実行ログに `=== 初期設定 完了 ===` が出れば成功
6. **医療機関情報を登録** — `setInstitution()` の変数を書き換えて実行するか、共有SSの `Config` シートに
   `INSTITUTION_NAME` / `INSTITUTION_ADDR` / `INSTITUTION_TEL` / `INSTITUTION_FAX` を直接記入する（値は各医療機関のものに置き換える）
7. **医師を登録** — 共有SSの `Doctors` シートに `ID` / `Name` を直接記入する
8. **デプロイ** — 「デプロイ → 新しいデプロイ → ウェブアプリ」。実行ユーザー: 自分、アクセス範囲は用途に応じて選ぶ。
   URLを控えて手順2の `CENTRAL_GAS_URL` と拡張機能側（`extensions/clinical-tools` の `DOC_CREATOR_URL`）に設定する

## 依存

- **SpreadsheetApp** — 共有SS・テンプレSS・ライブシートの読み書き（`openById`）、`createTextFinder` による `{{key}}` 置換
- **DriveApp** — テンプレSSの複製、患者フォルダの作成、PDFファイルの作成・列挙
- **PropertiesService** — `SHARED_SS_ID` の保持
- **HtmlService** — フォームUI・PDF出力の完了／エラー画面の配信
- **UrlFetchApp** + **ScriptApp**（`getOAuthToken`） — Drive Export URL を叩いてPDFを生成
- **Utilities** — 日付整形
- **外部AI API**: 使用しない（このアプリ自体はAIを呼ばない。書類本体は医師がSheets上で記入する）
- **CDN**: Bootstrap 5.3

## 免責

- 書類の記載内容・医学的判断の**最終責任は記名する医師**にある。ライブシートは前回内容を引き継ぐため、
  **前回の記載がそのまま残る**点に注意し、毎回すべての項目を見直すこと（自動更新されるのは日付だけ）
- 公的様式は改定される。**最新の様式は各自で厚生労働省の公表資料を確認**し、テンプレSSを更新すること。
  テンプレSSの修正は新規に作られるライブシートから反映され、既存のライブシートには反映されない
- ライブシートとPDFはDrive上に蓄積される。共有範囲・保存期間・アクセス権限は院内規程に従って各自で管理すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
