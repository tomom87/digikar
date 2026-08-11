# デジカル バーコード受付

デジカルの受付画面で動作するChrome拡張機能。バーコードリーダー（HIDキーボード型）の高速キー入力を検知し、
患者番号の検索から受付登録までを自動で実行します。ビルド不要のバニラJS。

## 機能

- 受付画面（`https://digikar.jp/reception/*`）でキー入力を監視し、高速連続入力＋Enterをバーコードスキャンとして検知
- スキャン値をキーワードに患者検索APIを呼び、`orca_patient_id` の完全一致を優先して患者を特定（一致がなければ先頭の候補を使用）
- 受付登録を2方式で実行（`CONFIG.MODE` で切替）
  - **api**（既定）: `patient_visits` APIへ直接POST
  - **dom**: 検索ボタン → 患者番号入力 → 「受付」→「受付登録」ダイアログ →「登録」の順にUIを自動クリック
- 画面右上のオーバーレイに状態を表示（待機中 / 検索中 / 受付中 / 完了 / エラー）。スキャン中は入力バッファも表示
- 処理中の再入力を無視（多重実行の防止）
- 通常のUI操作で `patient_visits` へPOSTが飛んだ際、そのリクエストボディを `localStorage` の
  `digikar_barcode_visit_template` に保存（`window.fetch` をラップして記録するのみ。現状の受付処理では参照していない）
- ログはすべて `[DigiKar Barcode]` プレフィックス付きでコンソールへ出力

APIモードでの受付成功後はページをリロードして受付一覧を更新します。

## 必要権限

| 権限 | 種別 | 用途 |
|---|---|---|
| `activeTab` | permissions | manifestに宣言。ただし `content.js` は `chrome.*` API を一切使用しておらず、実処理では参照していない |
| `https://digikar.jp/reception/*` | content_scripts.matches | 受付画面にのみスクリプトとCSSを注入するための対象指定 |

`host_permissions` は宣言していません。API呼び出しは注入先ページと同一オリジンの `fetch`（`credentials: 'same-origin'`）で行うため、
デジカルのログインセッションCookieがそのまま使われます。

## 依存API

いずれもデジカルの内部API（`public_api`）。公式ドキュメントはなく、M3側の変更で動作しなくなる可能性があります。

| メソッド | エンドポイント | 用途 |
|---|---|---|
| GET | `/public_api/current_medical_institution/patients?keyword={値}&limit=10` | スキャン値による患者検索 |
| POST | `/public_api/patient_visits` | 受付登録（`MODE: 'api'` のとき） |
| GET | `/public_api/current_medical_institution/orca_doctors?yyyymmdd={YYYYMMDD}` | 担当医一覧取得。`fetchDoctors()` として実装済みだが現状どこからも呼ばれていない |

POST時は Cookie の `XSRF-TOKEN` を読み、`X-XSRF-TOKEN` ヘッダに付与します。
外部APIへの通信はありません。

## セットアップ

ビルド不要。

1. Chrome で `chrome://extensions/` を開く
2. 右上の「デベロッパーモード」をON
3. 「パッケージ化されていない拡張機能を読み込む」→ 本ディレクトリを選択
4. デジカルの受付画面を開くと、右上に「バーコード待機中」が3秒間表示される

### バーコードリーダー側の設定

- Suffix に Enter（CR）を送出する設定にする（Enterで確定するため）
- Prefix は不要

### `MODE: 'api'` を使う場合の事前設定

`content.js` の `API_DEFAULTS` に `orca_doctor_id` / `specialty_id` / `visit_type` がハードコードされています。
これらは医療機関ごとに異なる値のため、**利用前に自院の値へ書き換えてください**。
値は上記の `orca_doctors` エンドポイントの応答から確認できます。

### 設定値（`content.js` の `CONFIG`）

| キー | 既定値 | 説明 |
|---|---|---|
| `MODE` | `'api'` | `'api'` = API直接POST / `'dom'` = UI自動操作 |
| `AUTO_SUBMIT` | `true` | DOMモードで「登録」ボタンまで自動クリックするか |
| `BARCODE_MAX_INTER_KEY_MS` | `80` | バーコードと判定するキー入力間隔の上限(ms) |
| `BARCODE_MIN_LENGTH` | `4` | バーコードと判定する最小文字数 |
| `BARCODE_TIMEOUT_MS` | `150` | 入力バッファをリセットするまでの待機時間(ms) |
| `POLL_INTERVAL_MS` | `100` | DOMモードでの要素待機ポーリング間隔(ms) |
| `POLL_MAX_WAIT_MS` | `5000` | DOMモードでの要素待機タイムアウト(ms) |

APIモードのPOSTボディでは `insurance_confirmed` が `false` で送信されます。保険証確認は別途運用でカバーしてください。

## ファイル構成

```
barcode-reception/
├── manifest.json   Manifest V3（受付画面のみに注入）
├── content.js      バーコード検知・患者検索・受付登録・オーバーレイ制御の本体
├── overlay.css     状態表示バッジと入力バッファ表示のスタイル
├── HANDOFF.md      調査経緯・API構造の引き継ぎメモ
└── icon48.png / icon128.png   拡張機能アイコン
```

## 免責

- 受付登録は本拡張が自動実行しますが、内容の確認と診療上の判断は必ず医師・医療機関の責任で行ってください
- デジカルの内部API（`public_api`）とDOM構造に依存しています。M3側のUI・API変更で予告なく動作しなくなる可能性があります
- DOMモードは検索ボタンをSVGのパス値やヘッダー内の位置で特定しているため、特に壊れやすい実装です
- 本ツールは非公式です。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはありません
- ライセンスはリポジトリルートの MIT License を継承します
