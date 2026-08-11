# デジカル AI サマリー

デジカル上で動作するChrome拡張機能。当日受付の患者について、カルテ（SOAP）・傷病名・アレルギー・副作用歴・既往歴を
内部APIから取得し、ローカルLLM（LM Studio）で構造化サマリーを生成して患者サマリーへ書き戻します。ビルド不要のバニラJS。

## 機能

- デジカルの全画面に右下のフローティング「AI」ボタンとパネルを注入
- 実行時にまずLM Studioの疎通を確認し、ロード中のモデル名をログに表示
- 当日の受付リストを取得し、患者を1名ずつ順次処理（進捗バー＋患者カード＋タイムスタンプ付きログを表示）
- 患者ごとに以下を取得（患者情報・アレルギー・副作用歴・既往歴・傷病名・既存サマリーは並列取得）
  - 当日カルテ（主訴・所見、投薬/処置の薬剤名・用量・用法日数）
  - 患者基本情報（氏名・年齢ラベル・性別・患者メモ）
  - アレルギー / 副作用歴 / 既往歴 / 傷病名（主病名・転帰・開始日を含む）
  - 既存の患者サマリー
- カルテがない、またはカルテ本文が空の患者は「スキップ」として処理をとばす
- 取得内容をプロンプト化してLM StudioへPOSTし、以下の見出しの構造化テキストを生成
  `■基本情報` / `■アレルギー・副作用` / `■既往歴` / `■疾患名` / `■経過` / `■投薬` / `■検査` / `■特記`
  - 新規薬剤・継続薬の変更には★を付ける、体言止めで書く、`■特記` の患者の好み・性格メモは保持する、などをシステムプロンプトで指示
- 生成結果に `AI要約（YYYY/M/D）【医師要確認】` のヘッダーを付けてサマリーへ書き込み
  - 既存サマリーからAI要約ヘッダー以降を切り離し、**手動記載部分は上部にそのまま残して**AI要約部分のみ置き換える
  - 既存サマリーがあれば PUT（`lock_version` 付き）、なければ POST で新規作成
- 患者単位のエラーはカードとログに記録し、次の患者へ処理を継続

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` | manifestに宣言。コード上は `chrome.tabs` 系APIを使用しておらず、実処理では参照していない |
| `cookies` | manifestに宣言。実際のトークン取得は `document.cookie` から `XSRF-TOKEN` を読む実装で、`chrome.cookies` APIは未使用 |
| `https://digikar.jp/*` (host) | カルテ・サマリー等の内部APIをXHRで呼ぶため |
| `http://localhost:1234/*` (host) | LM StudioのローカルAPIをService Workerから呼ぶため |
| `http://127.0.0.1:1234/*` (host) | 同上（`content.js` の既定エンドポイントは `http://127.0.0.1:1234`） |
| `content_scripts.matches: https://digikar.jp/*` | デジカル全画面にUIとロジックを注入するため |

LM StudioへのリクエストはCORSを避けるためService Worker（`background.js`）経由で中継しています。

## 依存API

### デジカル内部API（`public_api`、Cookieセッション認証＋`X-XSRF-TOKEN`）

| メソッド | エンドポイント | 用途 |
|---|---|---|
| GET | `/public_api/current_medical_institution/reception_list?show_reservations=true&yyyymmdd={YYYYMMDD}` | 当日の受付リスト |
| GET | `/public_api/patients/{id}` | 患者基本情報 |
| GET | `/public_api/patients/{id}/kartes/daily/{YYYYMMDD}?include_reservations=true&renew_masters_for={YYYYMMDD}&include_reference=true` | 当日カルテ |
| GET | `/public_api/patients/{id}/allergies` | アレルギー |
| GET | `/public_api/patients/{id}/side_effects` | 副作用歴 |
| GET | `/public_api/patients/{id}/anamneses` | 既往歴 |
| GET | `/public_api/patients/{id}/patient_disease_names` | 傷病名 |
| GET | `/public_api/patients/{id}/summary` | 既存サマリー取得 |
| PUT | `/public_api/patients/{id}/summary` | 既存サマリー更新（`id` と `lock_version` を送信） |
| POST | `/public_api/patients/{id}/summary` | サマリー新規作成 |

アレルギー・副作用歴・既往歴・傷病名の取得は失敗しても空配列として処理を続行します。

### 外部API（LM Studio / OpenAI互換）

| メソッド | エンドポイント | 用途 |
|---|---|---|
| GET | `{endpoint}/v1/models` | 起動前の疎通確認・モデル名の取得 |
| POST | `{endpoint}/v1/chat/completions` | 要約生成（`model: "qwen/qwen3.5-9b"`, `temperature: 0.3`, `max_tokens: 800`） |

応答は `choices[0].message.content` を使い、空の場合は `reasoning_content` にフォールバックします。

## セットアップ

ビルド不要。ローカルLLMサーバー（LM Studio）が別途必要です。

### 1. LM Studio

1. LM Studio を起動し、モデルをロードする
   - `background.js` はモデルIDに `qwen/qwen3.5-9b` を指定しているため、別モデルを使う場合は同ファイルの `model` を書き換える
2. ローカルサーバーを起動する（既定ポート `1234`）

### 2. 拡張機能の読み込み

1. Chrome で `chrome://extensions/` を開く
2. 右上の「デベロッパーモード」をON
3. 「パッケージ化されていない拡張機能を読み込む」→ 本ディレクトリを選択

### 3. 実行

1. デジカル（`https://digikar.jp`）にログイン
2. 画面右下の「AI」ボタン → パネル →「実行」
3. 患者ごとに カルテ取得 → 要約生成 → サマリー書き込み が順に走る

### 設定

`content.js` 冒頭の `CONFIG` を編集します。

| キー | 既定値 | 説明 |
|---|---|---|
| `LM_STUDIO_ENDPOINT` | `http://127.0.0.1:1234` | LM StudioのベースURL |
| `SUMMARY_HEADER_PREFIX` | `AI要約` | サマリーヘッダーの接頭辞（既存AI要約部分の検出にも使用） |
| `SUMMARY_HEADER_SUFFIX` | `【医師要確認】` | サマリーヘッダーの接尾辞（同上） |

接続確認だけを単体で試したい場合は `test-lm-studio.html` をブラウザで直接開いてください（デジカルには接続しません）。

## ファイル構成

```
ai-summary/
├── manifest.json         Manifest V3（デジカル全画面へ注入＋Service Worker）
├── content.js            UI注入・デジカルAPI呼び出し・整形・サマリー構築と書き込み
├── background.js         LM StudioのOpenAI互換APIを中継（プロンプト定義もここ）
├── style.css             フローティングボタン・パネル・患者カード・ログのスタイル
├── test-lm-studio.html   LM Studio単体の接続／要約テストページ（拡張機能とは独立して動作）
└── icon48.png / icon128.png   拡張機能アイコン
```

## 免責

- 生成された要約は下書きです。**診療上の判断と記録内容の最終確認は必ず医師が行ってください。** サマリーには `【医師要確認】` が常に付記されます
- LLMの出力には誤りや欠落が含まれます。原文カルテを確認せずに正式な記録として扱わないでください
- デジカルの内部API（`public_api`）に依存しています。M3側の変更で予告なく動作しなくなる可能性があります
- 患者情報はローカルのLLMサーバーへ送信されます。外部のクラウドLLMを指すエンドポイントに変更する場合は、送信先と取扱いを必ず確認してください
- 本ツールは非公式です。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはありません
- ライセンスはリポジトリルートの MIT License を継承します
