# L-FIMS（Local-First Inventory Management System）

バーコードスキャンで医薬品・医療材料・検査キット等の在庫を管理する、ローカルファーストの在庫管理アプリ。
フロントエンドは単一HTML（IndexedDB でローカル保存）、バックエンドは Google Apps Script ＋ Google スプレッドシート。

処置室のPCで「スキャン → 即座に記録」を最優先しつつ、ネットワークが切れても操作を継続でき、
現場でメモだけ入力しておいて後からAI補完＋人間確定で正式名を埋める、という運用を想定している。

## 機能

### フロントエンド（`lfims_step7.html`）

- 入荷モード（F1、青）／使用モード（F2、赤）の2モード。背景色でモードが分かる
- スキャナ入力 → Enter で処理。結果を音で区別（成功／エラー／警告）
- GTIN 8/12/13/14桁のチェックデジット検証。「厳格（不一致なら却下）」ほかを設定で切り替え。
  桁数が該当しないコードは任意の英数字コードとして受け付ける（社内管理コード・ロット番号への対応）
- MEDIS由来の医薬品マスタをHTMLに埋め込んでおり、既知の医薬品はモーダルを出さず即座に在庫記録する
- 未登録品は入荷モードで短いメモだけ入力して仮登録できる（正式名の確定は後回し）
- スキャンは IndexedDB に即時保存し、非同期でサーバーへ同期。**オフラインでもスキャンを継続でき**、
  接続復帰時に自動送信する。未送信件数をヘッダに表示し、手動同期もできる
- メモ登録（`register_memo`）とMEDIS品目の自動登録（`register_master`）も送信キュー（`memoQueue`）に積んで再送する。
  起動時に「name が空で memo だけある品目」をキューへ退避する移行処理を持つ
- 直前スキャンの取消は物理削除ではなく**打消レコードの追記**（void）
- 未確認品目の件数表示、スキャン履歴の表示、GASデプロイURL等の設定画面（localStorage 保存）

### バックエンド（`Code_step7b.gs`）

- `doPost type=scan` … スキャンログを log シートへ追記。UUID による冪等性担保（同一UUIDの再送は無視）
- `doPost type=register_master` / `type=register_memo` … master シートへの正式登録／メモ仮登録（upsert）
- `doGet action=master` / `action=pending_count` / `action=lookup` / `action=ping`
- `action=lookup` は Yahoo!ショッピングAPI でコードから商品名を検索する（`lfims_step4`〜`step6` のフロントが利用）
- **Gemini API による未確認品目のバッチ補完** … name が空の行について製品名候補と判断根拠を H〜J列に自動記入。
  50件/バッチ、手動実行は最大250件、夜間実行は最大500件。バッチ内で一部失敗しても成功分は書き込み、
  リトライ（指数バックオフ）を行う
- `setupSheets()` … master / log / inventory の3シート作成、旧11列構成から `aliases` 列を挿入する移行、
  inventory シートの集計数式の設置（既存データは上書きしない）
- `setupTrigger()` … 夜間自動補完のトリガー登録
- `onOpen()` … スプレッドシートに「L-FIMS」カスタムメニューを追加
- `testGeminiBatch()` / `testYahooLookup()` … API疎通の確認用

### スプレッドシート側

- `master` … 品目マスタ（12列）。コード、正式品目名、スタッフメモ、別名コード、カテゴリ、発注点・発注数、
  Gemini候補・根拠・実行日時、備考、確定日時
- `log` … スキャンログ。**追記専用**（削除厳禁）。取消も打消レコードとして残る
- `inventory` … 数式による自動集計。現在庫数（入荷 − 使用）、発注点、「欠品」「要発注」ステータス、最終入荷・最終使用日時

## 入力データ

- スキャンするバーコード（GTIN / JAN / 任意の院内コード）
- 医薬品コードのマスタ（MEDIS-DC 医薬品コードデータベース由来。院内採用薬に絞ったものが `lfims_step6/7.html` に埋め込み済み）
- バックエンドとなる Google スプレッドシート（`master` / `log` / `inventory` の3シート）

**在庫データ・スプレッドシート・APIキーはリポジトリに含まれない。**

- APIキー（`GEMINI_API_KEY` / `YAHOO_APP_ID`）は GAS の**スクリプトプロパティ**に置き、コードに書かない
- GASのデプロイURLはフロントの設定画面から入力し、localStorage に保存される（HTMLには埋め込まない）
- master シートは品目情報のみで**患者情報を含まない**

## 使い方

1. 新規のGoogleスプレッドシートを作り、拡張機能 → Apps Script に `Code_step7b.gs` の内容を貼る
2. Gemini／Yahoo連携を使う場合、⚙ プロジェクトの設定 → スクリプトプロパティに
   `GEMINI_API_KEY`（Google AI Studio で発行）と `YAHOO_APP_ID` を登録する
3. `appsscript.json` の `oauthScopes` に以下があることを確認する
   - `spreadsheets` / `script.external_request` / `script.container.ui` / `script.scriptapp`
4. エディタから `setupSheets()` を実行して3シートを作成する
5. ウェブアプリとしてデプロイし、`/exec` のURLを控える
   （権限を承認し直したときは、**新しいバージョンで再デプロイ**しないと古い権限のまま固定される）
6. `lfims_step7.html` を処置室PCのブラウザで開き、設定画面にデプロイURLを入力する
7. F1（入荷）／F2（使用）を切り替えてスキャンする。未登録品は入荷モードでメモを入力して仮登録
8. 定期的に、スプレッドシートの「L-FIMS」メニュー →「未確認品目をGeminiで補完」を実行し、
   master の B列（正式品目名）を人が確認して確定する
9. 夜間の自動補完を使う場合は `setupTrigger()` を実行する

同じ品目が複数のコードで別行になった場合は、残す行の `aliases` 列にカンマ区切りで別コードを追記し、
統合元の行を削除する。次回スキャンから別コードでも同じ品目にヒットする。

依存パッケージのインストールは不要（ブラウザと Google Apps Script だけで動く）。
Gemini のモデルは `gemini-2.5-flash-lite` を指定している（`Code_step7b.gs` 冒頭の `GEMINI_MODEL` で変更可）。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `Code_step7b.gs` | **現行のGASバックエンド。** スキャン追記・メモ仮登録・Gemini補完・Yahoo検索・シート初期化と列移行 |
| `Code.gs` | GASバックエンドの初期版（Step 2）。スキャンログ追記・冪等性担保・シート初期化のみの最小構成 |
| `lfims_step7.html` | **現行のフロントエンド。** step6 に未送信メモの再送キュー（`memoQueue`）と未確認件数表示を追加 |
| `lfims_step6.html` | フロント（v6）。MEDIS医薬品マスタをHTMLに埋め込み、Google Driveからの取得を廃止 |
| `lfims_step5.html` | フロント（v5）。MEDIS医薬品マスタをGoogle Driveから取得してIndexedDBにキャッシュする方式 |
| `lfims_step4.html` | フロント（v4）。スキャン・オフラインキュー・手動登録のみ（MEDIS連携なし） |
| `L-FIMS_引継ぎドキュメント.md` | 運用・保守の詳細。シート仕様、日常運用、トラブルシューティング、設計判断の記録 |
| `L-FIMS_memo修正_適用手順.md` | step7 の `memoQueue` 対応で何を直したかと、その適用手順・動作テスト |

`lfims_step4`〜`step6` は現行版に至る経緯を残したもの。新規導入では `lfims_step7.html` ＋ `Code_step7b.gs` を使う。

## 免責

- **在庫数・品目名は参考値であり、最終確認は人が行う。**
  Gemini が返す製品名は候補にすぎず、master の正式品目名は必ず人が確認して確定すること。
  医薬品の取り違え防止・使用期限管理・麻薬向精神薬の法定管理を代替するものではない
- **医薬品コードマスタや商品情報は更新される。** 埋め込みのMEDISマスタは各自で入手・差し替えること。
  Gemini / Yahoo!ショッピングAPI の仕様・無料枠・モデル名も変わるため、利用者が追従すること
- `log` シートの行は削除しないこと。在庫数はログから計算しており、削除すると在庫が合わなくなる
- 本アプリは M3 / エムスリーデジカル株式会社、MEDIS-DC、Google、ヤフー株式会社とは無関係の非公式ツール
- MIT License 通り無保証
