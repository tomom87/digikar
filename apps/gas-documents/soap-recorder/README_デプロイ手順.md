# デプロイ手順 — 訪問診療 SOAP 音声記録ツール（MVP）

所要 約15分。Googleアカウント（your-account@example.com 等）でログインした状態で行う。

## 構成ファイル
- `Code.gs` … バックエンド（GAS）
- `index.html` … スマホ画面（GASが配信）
- `appsscript.json` … マニフェスト（権限・Webアプリ設定）
- `要件定義.md` … 仕様・**コンプライアンス要対応TODO（第7章）**

---

## 手順1: Gemini APIキーを取得

**推奨**: 他のLifeOSツール（AIサブスクライバー）と同じ共有スプレッドシートの
`Config` シートにすでに `GEMINI_API_KEY` が登録されている場合は、
`SHARED_SS_ID` を設定するだけでキーを再利用できます（再入力不要）。

新規取得が必要な場合:
1. https://aistudio.google.com/apikey を開く
2. 「Create API key」→ キーをコピー（後で使う）
   - **注意**: 無料枠Gemini APIは患者データの学習に利用され得ます。
     本番運用は有料Gemini API（Pay-as-you-go）または Vertex AI を使用してください（要件定義.md 第7章）。

## 手順2: Apps Script プロジェクトを作成
1. https://script.google.com → 「新しいプロジェクト」
2. 既定の `コード.gs` を削除し、**このフォルダの `Code.gs` の中身を貼り付け**
3. 左の「＋」→「HTML」→ ファイル名を **`index`**（拡張子不要）にして、
   `index.html` の中身を貼り付け
4. （任意）`appsscript.json` を反映するには、⚙️プロジェクトの設定 →
   「`appsscript.json` マニフェスト ファイルをエディタで表示する」をON →
   表示された `appsscript.json` を本フォルダの内容で置き換え

> clasp を使う場合は、このフォルダごと `clasp push` でOK（4ファイルそのまま）。

## 手順3: スクリプトプロパティを設定（重要）
⚙️ プロジェクトの設定 → 「スクリプト プロパティ」→ 以下を追加:

| プロパティ | 値 | 必須 |
|---|---|---|
| `SHARED_SS_ID` | 他のLifeOSツールと共用の共有スプレッドシートID（Configシートから GEMINI_API_KEY・MODEL を自動取得） | 推奨 |
| `PASSCODE` | 医師だけが知る合言葉（例: 4〜6桁の数字でも可） | ✅ |
| `GEMINI_API_KEY` | Gemini APIキー（任意フォールバック。SHARED_SS_ID未設定または共有SS未構築時のみ必要） | 任意 |
| `MODEL` | （任意フォールバック）既定 `gemini-3.1-flash-lite`。共有SSの GEMINI_MODEL が優先される | － |
| `AUDIO_FOLDER_ID` | （任意）音声保存先フォルダID。未設定なら自動で `SOAP_Recorder_音声` を作成 | － |

## 手順4: Webアプリとしてデプロイ
1. 右上「デプロイ」→「新しいデプロイ」→ 種類: **ウェブアプリ**
2. 設定:
   - 次のユーザーとして実行: **自分**
   - アクセスできるユーザー: **全員**（＝URLを知っていれば誰でも。実質の鍵は PASSCODE）
3. 「デプロイ」→ 初回は権限承認（Drive・外部通信）を許可
4. 表示された **ウェブアプリURL** をコピー（`https://script.google.com/macros/s/.../exec`）

## 手順5: スマホで使う
1. スマホのブラウザ（iPhoneはSafari、AndroidはChrome推奨）でURLを開く
2. 「共有」→「ホーム画面に追加」でアプリ風に常用化
3. パスコードを入力 → 患者名（任意）→「● 録音開始」
4. 診察 → 「■ 録音停止」→ 自動送信 → 数十秒でSOAP表示
   - AI出力: ai-medical-scribe 準拠のプレーンテキスト SOAP（S/O/A/P + Personal Context）
   - 音声は 16kHz/モノラル/24kbps 相当で録音（携帯回線向け最適化）
5. 必要なら画面で修正 →「📋 SOAPをコピー」→ デジカルに貼付

---

## AI モデル・プロンプトについて（ai-medical-scribe 準拠）
- **モデル**: `gemini-3.1-flash-lite`（DEFAULT_MODEL）
- **プロンプト**: ai-medical-scribe の DEFAULT_PROMPT に完全準拠。S/O/A/P + **Personal Context**（患者のプライベート情報抽出）を含む医師チューニング済みプロンプト。
- **出力形式**: プレーンテキスト（JSON構造化出力なし）。SOAP 全体が 1 枚のテキストとして返される。
- **キー優先順位**: 共有Configシート `GEMINI_API_KEY` → ScriptProperty `GEMINI_API_KEY`。

---

## 使い方のコツ / 既知の注意
- **録音中は画面を点けたまま**に（iOSはロックで録音が止まる。本アプリは自動で
  画面消灯を抑止しますが、確実を期すなら設定で自動ロックをオフ推奨）。
- **電波が悪い場所**: 録音は端末に保持されるので消えません。送信に失敗しても
  「未送信の録音」に残り、電波が戻ったら「再送」を押せばOK。
- **長時間録音**: 20分超で20MB上限に近づきます。長い訪問は区切って録音してください
  （恒久対応は File API 化 = 要件定義.md 第8章）。
- **音声形式**: iOS=mp4 / Android=webm を自動選択。万一 Gemini が形式エラーを返す
  端末があれば連絡を（File API 経路へ切替で解消）。

## ★本番化の前に必ず（コンプライアンス）★
MVPは「まず動かす」優先で、無料Gemini API＋Drive保存しっぱなしです。
**実際の患者で本運用する前に** `要件定義.md` 第7章のTODO（Vertex AI移行・録音同意・
保持期間・3省2ガイドライン）を解消してください。

**特に重要**: 患者データに無料枠 Gemini（AI Studio 無料）は厳禁です。
有料プラン（Pay-as-you-go）または Vertex AI（東京リージョン）を使用してください。

`/clinic-legal` で正式レビュー推奨。

## コスト
- gemini-3.1-flash-lite（有料 Pay-as-you-go）は低コスト。GAS・Drive も標準枠で¥0。
- 本番は必ず有料 API キーを使用すること（無料枠は患者データ学習に利用され得る）。

## トラブル時の確認
- 「設定不足」エラー → スクリプトプロパティ未設定（手順3）。
- 「Gemini APIエラー(400/403)」→ APIキー不正、またはモデル名が無効。
- 「パスコードが正しくありません」→ PASSCODE と入力値の不一致。
- それでも不明なら、GASエディタの「実行数（実行ログ）」でエラー内容を確認。
