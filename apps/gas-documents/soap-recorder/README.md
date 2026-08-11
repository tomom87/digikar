# 訪問診療 SOAP 音声記録ツール

訪問診療中にスマホで診察の会話を録音し、Gemini で文字起こし＋**SOAP形式に整形**して画面に返すGAS Webアプリ（MVP）。
医師が結果をその場で修正し、ワンタップでコピーして電子カルテへ貼り付ける運用を想定している。
カルテへの自動連携は行わない（手動コピペ）。

## 機能

**スマホ側（`index.html`）**

- 共有パスコードによる簡易ゲート。入力後は `localStorage` に保存され、**12時間**は再入力不要（「ログアウト」で破棄）
- 患者名（任意）＋ワンタップの録音開始／停止、経過時間タイマー表示
- 端末に合わせた録音形式の自動選択（`MediaRecorder.isTypeSupported` で `audio/webm;codecs=opus` → `audio/ogg;codecs=opus` → `audio/mp4` → `audio/webm` の順に判定）
- 携帯回線向けの軽量録音（サンプルレート16kHz・モノラル・`audioBitsPerSecond: 24000`、エコーキャンセル／ノイズ抑制／自動ゲイン有効）
- 1秒ごとにチャンクを確保し、途中失敗時もデータを保全
- 録音中は Screen Wake Lock で画面消灯を抑止（非対応端末では状態表示で通知）、タブ離脱時は確認ダイアログ
- 録音は **IndexedDB** に保持し、送信成功時にのみ削除。失敗すると「未送信の録音」に残り、電波が戻ってから**再送**できる
- 送信サイズのクライアント側チェック（約18MB超で警告して中止）、二重起動・二重送信のガード
- 結果はテキストエリアに表示され、**その場で編集可**。「📋 SOAPをコピー」でクリップボードへ（`navigator.clipboard` 非対応時はフォールバック）
- 出力が上限（`MAX_TOKENS`）で切れた場合は警告バナーを表示

**サーバ側（`Code.gs`）**

- `doGet` がスマホ向け画面を配信（`X-Frame-Options: ALLOWALL`、viewport 固定）
- `processRecording(payload)` — パスコード照合 → サイズ検証（**約19MB上限**、Geminiインライン上限20MBの手前）→ 音声をDriveへ保存 → Gemini 呼び出し
- 音声は `患者名_recId.拡張子` でDriveに保存。同名ファイルがあれば再作成しないので、**再送しても重複保存されない**（冪等）
- MIMEから拡張子を判定（`.m4a` / `.ogg` / `.aac` / `.mp3` / `.wav` / `.webm`）。患者名はファイル名に使える形へサニタイズ（未入力なら「無名」）
- 保存先は `AUDIO_FOLDER_ID` があればそれ、なければ名前で検索し、無ければ自動作成
- APIキーとモデルの解決順は **共有スプレッドシートの `Config` シート（`GEMINI_API_KEY` / `GEMINI_MODEL`）→ スクリプトプロパティ**。他のGASツールと同じキーを再利用できる
- SOAPプロンプトは `Code.gs` の `SOAP_PROMPT_` に定義。出力は **S / O / A / P + Personal Context** のプレーンテキスト（JSON構造化出力は使わない）
- Gemini のエラーはサーバログに詳細を残し、クライアントには簡潔なメッセージのみ返す（MIME非対応が疑われる400には専用の案内文）

## 構成

```
スマホブラウザ（「ホーム画面に追加」でアプリ風に使う）
  ├ MediaRecorder で録音
  ├ IndexedDB（'soap_recorder'）に一時保持 ＝ 送信成功まで消さない
  └ google.script.run で送信（同一オリジン扱い・CORS不要）
        │ {passcode, patientName, mimeType, audioBase64, recId}
        ▼
GAS Webアプリ（Code.gs）
  ├ PASSCODE 照合（スクリプトプロパティ）
  ├ 音声を Google Drive に保存（既定フォルダ名 SOAP_Recorder_音声）
  ├ Gemini generateContent（inline base64）
  └ {ok, text, truncated, audioFileName, model} を返す
        ▼
スマホ: SOAP表示 → 編集 → コピー → 電子カルテへ貼付
```

ファイル: `Code.gs`（バックエンド）/ `index.html`（スマホ画面）/ `appsscript.json`（マニフェスト）/
`要件定義.md`（仕様と**コンプライアンス要対応TODO**）/ `README_デプロイ手順.md`（詳細手順）。

スプレッドシートは **`Config` シートからAPIキー・モデルを読むためだけ**に使う（記録の書き込みはしない）。

## セットアップ

詳細は [README_デプロイ手順.md](./README_デプロイ手順.md)、仕様と注意点は [要件定義.md](./要件定義.md) を参照。要点のみ:

1. **Gemini APIキーを用意する** — 共有スプレッドシートの `Config` シートに `GEMINI_API_KEY` があれば再利用でき、
   その場合は `SHARED_SS_ID` を設定するだけでよい
2. [script.google.com](https://script.google.com) で新規プロジェクトを作り、`Code.gs` と
   `index.html`（HTMLファイル名は `index`）を貼り付ける。`appsscript.json` は
   「プロジェクトの設定 → マニフェストファイルをエディタで表示する」をONにしてから置き換える（clasp を使うならフォルダごと push でよい）
3. **スクリプトプロパティを設定する**

   | プロパティ | 内容 | 必須 |
   |---|---|---|
   | `PASSCODE` | 利用者だけが知る合言葉。実質これが唯一の鍵 | 必須 |
   | `SHARED_SS_ID` | 共有スプレッドシートID（`Config` から `GEMINI_API_KEY` / `GEMINI_MODEL` を取得） | 推奨 |
   | `GEMINI_API_KEY` | APIキー（共有SSを使わない場合のフォールバック） | 任意 |
   | `MODEL` | モデル名のフォールバック（既定 `gemini-3.1-flash-lite`） | 任意 |
   | `AUDIO_FOLDER_ID` | 音声保存先フォルダID（未設定なら `SOAP_Recorder_音声` を自動作成） | 任意 |

4. 「デプロイ → 新しいデプロイ → ウェブアプリ」。実行ユーザー: 自分、アクセス範囲は用途に応じて選ぶ
   （同梱の `appsscript.json` は `ANYONE_ANONYMOUS`＝URLを知っていれば誰でもアクセス可の設定。
   その場合の実質的な保護は `PASSCODE` のみになる点を理解したうえで選ぶこと）。初回は権限承認が必要
5. スマホのブラウザでURLを開き、「ホーム画面に追加」して常用する

## 依存

- **HtmlService** — スマホ画面の配信
- **PropertiesService** — `PASSCODE` などスクリプトプロパティの読み取り
- **SpreadsheetApp** — 共有スプレッドシートの `Config` シートからAPIキー／モデルを読み取り（`openById`）
- **DriveApp** — 音声ファイルの保存・保存先フォルダの取得／作成
- **UrlFetchApp** — Gemini API の呼び出し
- **Utilities** — base64デコード・Blob生成・UUID
- OAuthスコープ（`appsscript.json`）: `script.external_request` / `drive` / `spreadsheets`
- ブラウザAPI: MediaRecorder / getUserMedia / IndexedDB / Screen Wake Lock / Clipboard
- **外部AI API**: Google Gemini（既定モデル `gemini-3.1-flash-lite` / `generativelanguage.googleapis.com`）。
  **APIキーは利用者が用意する**。リポジトリにキーは含まれない

## 免責

- 出力されるSOAPは**AIによる下書き**であり、記載内容・医学的判断の**最終責任は診療した医師**にある。
  カルテへ転記する前に必ず全文を確認・修正すること。長い録音では出力が途中で切れることがある（警告表示あり）
- 本アプリはMVPで、コンプライアンス対応は未完了。**実患者で運用する前に [要件定義.md](./要件定義.md) 第7章のTODOを解消すること**
- **診察の会話は要配慮個人情報**にあたる。無料枠のAPIなど「送信データが学習等に利用され得る」経路で処理しないこと。
  利用するAPIの規約・データ所在地・関連ガイドライン（外部委託要件）を確認したうえで、利用者の責任で運用すること
- **録音の同意取得**、音声の保持期間ポリシー（既定ではDriveに残り続ける）、保存先フォルダの共有範囲、
  アクセス制御の強化は利用者側で整備すること
- 本ツールは非公式のコミュニティ実装。M3 / エムスリーデジカル株式会社とは無関係で、公式サポートはない
- MIT License 通り無保証
