# L-FIMS（Local-First Inventory Management System）プロジェクト引継ぎドキュメント

**更新日**: 2026-04-20
**対象クリニック**: 〇〇内科クリニック（2026年4月開院）
**バージョン**: Step 7b

---

## 1. このドキュメントの目的

Claude Cowork（デスクトップツール）で L-FIMS（クリニック向け在庫管理システム）の運用・保守を継続するためのすべての情報をまとめた引継ぎドキュメント。

このドキュメントを読めば以下ができる：
- システムの全体像を理解
- 現場（処置室PC）での基本操作
- 事務作業（未確認品目の確定、Gemini補完）
- 運用中に起きる典型的なトラブルの対処
- 将来の機能追加の方向性

---

## 2. システム概要

### 2.1 何を解決するシステムか

クリニックの在庫管理（医薬品、ワクチン、医療材料、検査キット等）をバーコードスキャンで行うシステム。以下の制約を両立する設計：

- **現場の速度最優先**：スキャン → 1秒で在庫記録完了
- **オフライン耐性**：ネットワーク切れても操作継続可能
- **事後確認可能**：現場でメモだけ入力 → 後日AI補完 → 人間確定のフロー
- **データ永続性**：データは Google Sheets に蓄積、取消もログとして残る

### 2.2 アーキテクチャ

```
┌─────────────────────────────┐          ┌────────────────────────┐
│ 処置室PC (ThinkCentre M75q) │          │ Google Sheets          │
│ ブラウザで lfims_step7.html │ <──────> │ (バックエンド DB)       │
│                             │   HTTP   │                        │
│ - バーコードスキャナ入力    │          │ 3シート:               │
│ - IndexedDB (ローカルDB)    │          │ - master (品目マスタ)  │
│ - MEDIS医薬品マスタ埋込済   │          │ - log (スキャンログ)   │
│ - オフライン時キュー        │          │ - inventory (自動集計) │
└─────────────────────────────┘          └────────────────────────┘
                                                     ▲
                                                     │ GAS (サーバー処理)
                                                     │
                                         ┌───────────────────────┐
                                         │ Google Apps Script    │
                                         │ (Code_step7b.gs)      │
                                         │                       │
                                         │ - スキャンログ追記    │
                                         │ - メモ仮登録          │
                                         │ - Gemini補完バッチ    │
                                         │ - Yahoo! API連携     │
                                         └───────────────────────┘
                                                     │
                                              ┌──────┴──────┐
                                              ▼             ▼
                                       Gemini 2.5        Yahoo!
                                       Flash Lite        Shopping API
```

### 2.3 ファイル構成（ローカル）

作業ディレクトリ: `/path/to/digikar/inventory_management/`

| ファイル | 役割 | 現在のバージョン |
|---|---|---|
| `lfims_step7.html` | 処置室PCで動かすフロントエンド（単一HTMLファイル） | Step 7（約320KB、MEDIS埋込済） |
| `Code_step7b.gs` | Google Apps Script のコード（コピペ用） | Step 7b |
| `medis_clinic.json` | MEDIS医薬品マスタ（院内採用薬絞り込み版、150KB）※HTMLに埋込済なので通常は使わない | 2026-03-31版 |

---

## 3. セットアップ状態の確認

### 3.1 Google Sheets

**スプレッドシート**: 院長 の Google ドライブ内、L-FIMS 関連のスプレッドシート

3シート構成：

#### master シート（12列）

| 列 | 項目 | 説明 | 現場で入力 | 事後確定で入力 |
|---|---|---|---|---|
| A | code | GTIN または 任意コード（主キー） | ◯ | |
| B | name | **正式品目名**（空＝未確認） | | ◯ |
| C | memo | スタッフメモ（「ガーゼ」等） | ◯ | |
| D | aliases | 別名コード（カンマ区切り） | | ◯（行統合時） |
| E | category | カテゴリ | ◯ | |
| F | reorder_point | 発注点（箱） | 自動=1 | 必要に応じ変更 |
| G | reorder_qty | 発注数（箱） | 自動=1 | 必要に応じ変更 |
| H | gemini_candidate | Gemini による製品名候補 | | 自動記入 |
| I | gemini_source | Gemini の判断根拠 | | 自動記入 |
| J | gemini_run_at | Gemini実行日時 | | 自動記入 |
| K | note | 備考 | | ◯ |
| L | confirmed_at | 人間が name を確定した日時 | | 自動記入（name記入時） |

#### log シート（追記型、削除厳禁）

| 列 | 項目 |
|---|---|
| A | timestamp (スキャン時刻、ISO 8601) |
| B | uuid (スキャン固有ID) |
| C | code |
| D | mode (`in` / `out` / `void`) |
| E | void_target_uuid (取消時のみ、取り消す対象のUUID) |
| F | received_at (GAS受信時刻) |

#### inventory シート（数式で自動集計、編集不要）

| 列 | 項目 | 内容 |
|---|---|---|
| A | code | |
| B | name | masterから自動、未確認なら「ガーゼ (未確認)」のように表示 |
| C | qty | 現在庫数（log からの計算 = in数 - out数） |
| D | reorder_point | masterから自動 |
| E | status | 「欠品」(qty≤0) / 「要発注」(qty≤reorder_point) / 空白 |
| F | last_in | 最終入荷日時 |
| G | last_out | 最終使用日時 |

### 3.2 GAS（Google Apps Script）

**スクリプトプロパティ**（機密値、GASエディタの ⚙ プロジェクトの設定 → スクリプトプロパティ）:

- `YAHOO_APP_ID` - Yahoo!ショッピングAPI Client ID
- `GEMINI_API_KEY` - Google AI Studio で発行した API キー（https://aistudio.google.com/app/apikey）

**appsscript.json の権限設定**:
```json
{
  "timeZone": "Asia/Tokyo",
  "dependencies": {},
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.container.ui",
    "https://www.googleapis.com/auth/script.scriptapp"
  ]
}
```

**デプロイ**: Web アプリとしてデプロイ済み。デプロイURLがフロントの設定画面に入力されている。

**Gemini モデル**: `gemini-2.5-flash-lite`（無料枠 1,000 RPD / 15 RPM、安定版）

**使用中の機能**:
- `doPost type=scan` - スキャンログ追記
- `doPost type=register_master` - 正式登録
- `doPost type=register_memo` - メモ仮登録
- `doGet action=master` - masterデータ取得（フロントのbootstrap用）
- `doGet action=pending_count` - 未確認件数取得
- `doGet action=lookup` - Yahoo!ショッピングAPIでJAN検索
- `geminiEnrichPending()` - 手動実行、最大250件
- `geminiEnrichPendingNightly()` - 夜間自動実行、最大500件（トリガー設定済みの場合）
- `setupTrigger()` - 夜間トリガー登録用

### 3.3 フロントエンド（処置室PC）

**配置**: ThinkCentre M75q（受付PC/処置室PC）のブラウザで `lfims_step7.html` を開く

**設定済み項目**（localStorage 保存）:
- GAS WebアプリURL
- CDモード：`strict`（GTIN 8/12/13/14桁のみ適用、任意コードはスキップ）
- Yahoo! API自動検索：ON

**IndexedDB に保持**:
- `scans` - 全スキャン履歴（ローカルキャッシュ）
- `master` - 自院マスタのキャッシュ
- `medis` - 未使用（Step 6以降はHTML埋込）
- `meta` - バージョン情報

**埋込済みデータ**:
- MEDIS医薬品マスタ 2,452GTIN（592品目）- 院内採用薬に絞った内科クリニック向け版

---

## 4. 日常運用

### 4.1 現場（処置室）での操作

#### スキャンの基本

1. PCでブラウザを開き、`lfims_step7.html` を表示（ブックマーク推奨）
2. **F1 = 入荷モード**（青）/ **F2 = 使用モード**（赤）
3. スキャナでバーコードを読むと、フォーカスされたスキャン欄に文字列が入り、Enter（スキャナが自動で送信）で処理
4. 結果音：
   - ピ（高音）= 成功
   - ピ（低音2回）= エラー
   - ピ（中音）= 警告（チェックデジット不一致、未登録など）

#### 既知品のスキャン

- masterに登録済 or MEDIS医薬品マスタにヒット → **即座に在庫記録**（モーダル出ない）
- 履歴に品目名が表示される

#### 未登録品のスキャン（入荷モードのみ）

- メモ入力モーダルが開く
- **「ガーゼ」「シリンジ」「アムロ」**など3〜5文字のメモを入力 → Enter
- それだけで在庫記録される（正式名は後で確定）
- ヘッダの「未確認」件数が +1 される

#### 直前を取消

- 「↶ 直前を取消」ボタン → 確認ダイアログ → OK
- 物理削除ではなく、**打消レコードを追記**（データ保全上重要）

#### スキャナが変なコードを読んだとき

- 以前は厳格でしたが、Step 7b で緩和済みです
- 任意の英数字コードも受け付けます（50文字以下）
- 数字8/12/13/14桁の場合だけチェックデジット検証が働きます

### 4.2 事務作業（未確認品目の確定）

原則、**週1回（または月1回）** まとめて事務時間に。

#### 手順1: Gemini 補完を実行

スプレッドシートの画面上部メニュー「**L-FIMS**」→「**未確認品目をGeminiで補完（最大250件）**」

→ master の未確認行（name空）の H〜J列に候補・根拠・日時が自動記入される

（または夜間2時に自動実行されるよう `setupTrigger()` で設定済みの場合、翌朝には補完済み）

#### 手順2: master で確認して B列（name）を埋める

master シートで B列（name）が空の行を見る。以下を並べて判断：

- **C列（memo）**: スタッフのメモ（「ガーゼ」「シリンジ」等）
- **H列（gemini_candidate）**: Gemini の製品名候補
- **I列（gemini_source）**: Gemini の判断根拠

判断して：

- 正しければ：**B列に正式品目名を入力**
  - L列（confirmed_at）に日付が自動入力される
- 違えば：手修正（Google検索、jancode.xyz などで確認してから）
- 品目名が分からなければ：放置してOK（次回の補完バッチでもう一度試される）

#### 手順3: 重複行の統合

同じ品目が複数行に散らばっていることがある（例：GTINで登録された行と、社内コードで登録された行）：

1. 残したい行（正規GTINが主キーの行）を選ぶ
2. その行の **D列（aliases）** に、統合する別コードをカンマ区切りで追記  
   例: `HOSP-12345, LOT-A8B2`
3. 統合元の行（別コードが主キーの行）を削除
4. フロントで次回スキャン時、別コードでも同じ品目にヒットする

### 4.3 発注業務

毎朝または週初めに inventory シートを確認：

- **E列（status）が「要発注」**（黄色） → 発注タイミング
- **E列（status）が「欠品」**（赤） → 既に在庫ゼロ、急いで発注

発注はスズケン（医薬品卸）などに従来通り手動で。将来的には自動メール通知の実装余地あり。

---

## 5. トラブルシューティング

### 5.1 フロント関連

#### Q: ヘッダに「オフライン」と出ている
- PCのネットワーク接続を確認
- 接続復帰すると自動同期が走り、蓄積されたスキャンがサーバーに送信される
- **オフラインでもスキャン自体は継続可能**（IndexedDBに保存される）

#### Q: 「未送信 N」が減らない
- 「⟲ 今すぐ同期」ボタンを押す
- GAS URLの設定が間違っている可能性 → 設定画面で確認

#### Q: スキャンしてもモーダルが出ない（未登録品なのに）
- 使用モード（F2）でスキャンしている可能性 → F1（入荷モード）に切り替え
- 使用モードでは未登録品はエラーになる仕様

#### Q: MEDIS にある医薬品なのに未登録として扱われる
- コードが調剤包装単位と販売包装単位のどちらでも、MEDIS埋込に含まれていれば拾うはず
- それでも未登録扱いなら、MEDISに含まれていない（院内採用薬リスト外）→ 普通にメモ登録で追加

#### Q: IndexedDBに大量のスキャンが溜まっている（履歴が重い）
- 現時点で自動削除機構はない
- ブラウザの開発者ツール（F12）→ Application → IndexedDB → `lfims` → 古いレコードを削除可能
- ただし、未送信のものは絶対に消さないこと

### 5.2 GAS 関連

#### Q: `Gemini HTTP 503: UNAVAILABLE`
- Gemini側の一時的過負荷
- Step 7b は自動リトライ（2秒/4秒/8秒）実装済み
- それでも出るなら、時間を空けて再実行

#### Q: `You do not have permission to call UrlFetchApp.fetch`
- GASの外部通信権限が承認されていない
- 関数選択で `testGeminiBatch` を実行 → 権限承認ダイアログでOK
- または、appsscript.json の `oauthScopes` に `script.external_request` があることを確認
- 承認後、**デプロイを新バージョンで再発行**することが重要（既存デプロイは古い権限のまま固定される）

#### Q: `GEMINI_API_KEY がスクリプトプロパティに設定されていません`
- https://aistudio.google.com/app/apikey でキー発行
- GASエディタ → ⚙ プロジェクトの設定 → スクリプトプロパティ → 編集 → `GEMINI_API_KEY` を追加

#### Q: `Gemini HTTP 404: not found`
- モデル名が古い or プレビュー名の可能性
- 現在使用中: `gemini-2.5-flash-lite`
- コード冒頭の `const GEMINI_MODEL = ...` を差し替え
- 2026年時点で利用可能なモデル: https://ai.google.dev/gemini-api/docs/models で確認

#### Q: master シートに aliases 列がなくて GAS が動かない
- setupSheets() を実行 → 旧11列構成を検出して自動で D列に aliases を挿入する
- 既存データには影響しない

### 5.3 スプレッドシート関連

#### Q: inventory の数式が壊れた
- setupSheets() を再実行しても数式は上書きされない（データ保全のため）
- 手動で数式を修正する場合、Step 7b の setupSheets のコードを参照
- 重要な数式：
  - B2: `=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(IF(VLOOKUP(A2:A,master!A:B,2,FALSE)="",VLOOKUP(A2:A,master!A:C,3,FALSE)&" (未確認)",VLOOKUP(A2:A,master!A:B,2,FALSE)),""))),"")`
  - C2: `=IFERROR(ARRAYFORMULA(IF(A2:A="","",COUNTIFS(log!C:C,A2:A,log!D:D,"in") - COUNTIFS(log!C:C,A2:A,log!D:D,"out"))),"")`
  - D2: `=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(VLOOKUP(A2:A,master!A:F,6,FALSE),""))),"")`

#### Q: 夜間トリガーが動いていない
- GASエディタ → 左サイドバー ⏰ トリガー → `geminiEnrichPendingNightly` が登録されているか確認
- 無ければ、関数選択で `setupTrigger` を実行

---

## 6. データ保護とバックアップ

### 6.1 データの不変性原則

**重要**: log シートの行は絶対に削除しないこと。全てのスキャン履歴が永続的に残る設計で、在庫数はlogから計算される。取消も「打消レコード」として追記される（voidモード）。

master シートの行削除は慎重に（その品目の履歴との関連性が失われる）。aliases 統合時の削除は想定内。

### 6.2 バックアップ

- Google スプレッドシートは自動でバージョン履歴を保持（ファイル → 変更履歴 → 版の履歴を表示）
- Google Drive のバージョン管理に依存
- 特別な追加バックアップは現状なし

### 6.3 機密情報の扱い

- スクリプトプロパティに API キー類を保存（コードには平文で書かない）
- API キーをチャットや Slack に貼らない
- master シートには患者情報は含まれない（品目情報のみ）→ 共有範囲はスタッフ全員でOK

---

## 7. 将来の機能追加候補

優先度順：

### 7.1 発注アラート（Step 8 候補）

毎朝8時に inventory シートから「要発注」「欠品」をチェックし、院長 宛にメール通知する GAS トリガーを追加。

実装方針:
- `sendOrderAlertDaily()` 関数を追加
- GmailApp.sendEmail で要発注リストを送信
- トリガー: 毎日8時

### 7.2 suppliers シート追加（Step 9 候補）

現在の masterに「supplier」列がない。将来、供給業者（スズケン等）や単価を管理したくなったら追加。

### 7.3 消費分析ダッシュボード（Step 10 候補）

log からの月次使用量、トレンドグラフなど。

### 7.4 Gemini に Google Search Grounding 追加

現在の Gemini は Web 検索機能を持たないので、GS1事業者コードからの推測のみ。Search Grounding を有効にすると検索結果を踏まえた推定になり精度向上が期待できる。ただし、無料枠消費量も増える。

Code_step7b.gs の `enrichBatch` の payload に以下を追加:
```javascript
tools: [{ googleSearch: {} }]
```

### 7.5 LINE公式アカウントと患者登録の連携

当初の別プロジェクトで、LINEと患者登録を連携するChrome拡張（電子カルテ「デジカル」対応）の開発を検討していた。過去の作業データはプロジェクト内に存在しないため、再構築が必要。これは在庫管理とは独立したタスク。

---

## 8. コマンド・リンク集

### 8.1 重要リンク

- **Google AI Studio**（Gemini API キー発行）: https://aistudio.google.com/app/apikey
- **Gemini モデル一覧**: https://ai.google.dev/gemini-api/docs/models
- **MEDIS-DC 医薬品コードDB**: https://medhot.medd.jp/view_download
- **Yahoo!ショッピング Web API**: https://developer.yahoo.co.jp/webapi/shopping/
- **jancode.xyz**: https://www.jancode.xyz/ （JAN確認用）
- **Verified by GS1**: https://www.gs1.org/services/verified-by-gs1 （GTIN検証）

### 8.2 GAS メニューから実行できる関数

スプレッドシート画面上部の「L-FIMS」メニューから：
- 未確認品目をGeminiで補完（最大250件）
- 未確認品目数を確認
- シート初期化 / 列拡張
- 夜間自動実行のトリガー設定

### 8.3 GAS エディタから直接実行すべき関数

- `setupSheets()` - 初回セットアップ、列構成の整合性チェック
- `setupTrigger()` - 夜間自動実行のトリガーを登録
- `testGeminiBatch()` - Gemini APIの動作確認（ダミーデータで3件テスト）
- `testYahooLookup()` - Yahoo API の動作確認

---

## 9. プロジェクトの決定事項と学び

このプロジェクトで下した主要な設計判断と根拠：

### 9.1 ローカルファースト設計

- **なぜ**: 処置室はネットワーク不安定な環境が起こり得る、スキャン速度は医療業務の効率に直結
- **実装**: IndexedDB にスキャンを即時保存 → 非同期で Google Sheets に同期
- **トレードオフ**: ブラウザ依存、IndexedDB 容量制限あり

### 9.2 バーコード受付を緩和

- **なぜ**: 医療材料にはGS1バーコード以外に社内管理コード・ロット番号・シリアル番号が併記され、スキャナがそれを読むことがある
- **実装（Step 7b）**: 数字 8/12/13/14桁のみ CD検証、それ以外は任意コードとして受付。aliases 列で複数コードを1品目に紐付け可能
- **トレードオフ**: 誤スキャンも通りやすくなる → 事後確認で吸収

### 9.3 メモのみ仮登録 → 事後 Gemini 補完

- **なぜ**: 現場で正式名を調べる時間はない、でもデータは取りたい
- **実装**: スタッフが3文字メモ → 夜間 Gemini バッチ → 事務で確認確定
- **精度**: Gemini は知らないものは「不明」と正直に返すので、誤った自動確定のリスクは低い

### 9.4 MEDIS医薬品マスタの HTML 埋込

- **なぜ**: Google Drive 直接DL は CORS で失敗、GAS経由は遅い、ファイルサイズは150KB
- **実装**: 院内採用薬絞り込みで 2,452GTIN のJSONをHTMLに直接埋込
- **トレードオフ**: MEDIS更新時は HTML を差し替える必要があるが、年1回程度で十分

### 9.5 Gemini モデル選択

- **経緯**: 3.1 Flash Lite Preview を試したが 503 多発 → 2.5 Flash Lite（安定版）に変更
- **現行**: `gemini-2.5-flash-lite`、RPD 1000、バッチ50件、リトライ3回（指数バックオフ）
- **1日あたり消費量見積**: 新規30件/日なら RPD 1 消費、十分余裕

### 9.6 データ不変性の徹底

- log は append only、取消も打消レコードで表現
- master 行削除は慎重に（多少残しても問題ない設計）
- この設計により監査可能性を担保

---

## 10. 次に Cowork で優先すべきタスク（推奨）

1. **実運用テスト**: 実際に薬品の箱をスキャンして、メモ仮登録からGemini補完、人間確定までのフロー一周を確認
2. **夜間トリガー設定**: まだなら `setupTrigger()` を実行して自動実行を有効化
3. **発注アラート機能（Step 8）**: 開業後、欠品を見逃さないよう毎朝メール通知を追加
4. **運用2週間後の改善**: 使いにくい点を記録し、プロンプトやUIを調整

---

## 11. 連絡と参考

- このプロジェクトは 院長（〇〇内科クリニック院長）の個人プロジェクト
- 現在のコードは `/path/to/digikar/inventory_management/` に保管
- Anthropic Claude Opus 4.7 との対話で設計・実装

---

**引継ぎ時の確認事項**:

- [ ] スプレッドシートへのアクセス権が引き継がれていること
- [ ] GAS プロジェクトのオーナー権限
- [ ] スクリプトプロパティ（YAHOO_APP_ID、GEMINI_API_KEY）が設定済みであること
- [ ] デプロイ URL が有効であること
- [ ] 処置室PCのブックマークに HTML ファイルが登録されていること
- [ ] このドキュメントを最新版に更新すること（特に変更があった場合）
