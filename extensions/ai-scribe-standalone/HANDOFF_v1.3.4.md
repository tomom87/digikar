# AI Medical Scribe v1.3.4 リリース作業 引き継ぎ

作成日: 2026-04-21

## このリリースの概要

録音停止 → 結果表示までの体感速度を大幅に改善したリリース。

- **ストリーミング応答**（`streamGenerateContent?alt=sse`）に切り替え、最初のトークンが届いた瞬間からサイドパネルに文字が流れる
- **音声を16kHz/モノラル/24kbps に固定**してアップロードサイズを削減
- **MediaRecorder に `timeslice=1000ms`** 指定、`FileReader.readAsDataURL` を `ArrayBuffer → btoa` に置換して停止時の処理を短縮
- **preconnect** を `popup.html` に追加し、初回リクエストの TLS/DNS コストを事前解消
- **SSE / JSON 配列の両対応パーサ** + 空応答時の非ストリーミング自動リトライで堅牢化
- 既定 `generationConfig`（temperature=0.2, topP=0.9, maxOutputTokens=1024）を追加

変更ファイル: `manifest.json` / `popup.html` / `popup.js`
バージョン: 1.3.2 → **1.3.4**

---

## やること一覧（チェックリスト）

- [ ] 1. ローカル Chrome で動作確認
- [ ] 2. VS Code で git コミット・プッシュ
- [ ] 3. git タグ `v1.3.4` を付与（任意、従来踏襲なら必須）
- [ ] 4. Chrome Web Store の Developer Dashboard に zip をアップロード・提出
- [ ] 5. 公開確認

---

## 1. アップロードするファイル

**`ai-medical-scribe-v1.3.4.zip`**（44 KB、プロジェクト直下にあります）

中身は以下の13ファイルのみ。余計なファイル（旧zip、.git、スクリーンショット等）は含まれていません。

```
manifest.json
background.js
popup.html / popup.js / popup.css
offscreen.html / offscreen.js
options.html / options.js
icons/icon16.png
icons/icon48.png
icons/icon128.png
```

---

## 2. ローカル動作確認手順

1. Chrome で `chrome://extensions/` を開く
2. デベロッパーモードをオン
3. 既存の「AI Medical Scribe」の「更新」ボタンをクリック（同一フォルダを読み込んでいる場合）
   - もしくは「パッケージ化されていない拡張機能を読み込む」で本フォルダを選択
4. サイドパネルを開き、短い音声（20〜30秒程度）で録音→停止
5. 結果テキストが **ストリームで流れ始める** こと、最終的に SOAP 形式で確定することを確認

### もしエラーが出た場合

- サイドパネル上で右クリック → 「検証」→ Console タブ
- `[AI Medical Scribe] stream produced no text` のログが出ていれば、その下の `contentType` / `head` の先頭を確認
  - Content-Type が想定外 → 本クライアントが自動で非ストリーミングにフォールバックしているはず
  - それでも空 → `finishReason` を確認（`SAFETY` / `MAX_TOKENS` / `RECITATION` など）

---

## 3. VS Code での git 作業

### 3-1. 変更内容の確認

VS Code の **Source Control**（左サイドバーの枝アイコン、または `Ctrl/Cmd+Shift+G`）を開くと、変更されたファイルが一覧表示されます。

今回意図した変更は以下の3つです。

| ファイル | 変更内容 |
|---|---|
| `manifest.json` | version 1.3.2 → 1.3.4 |
| `popup.html` | preconnect / dns-prefetch の追加 |
| `popup.js` | startRecording / processAudio / consumeGeminiStream / callGenerateContentOnce 等の追加・変更 |

### 3-2. 意図しない差分（CRLF/LF 正規化）に注意

`README.md` / `background.js` / `offscreen.js` も「変更あり」と表示される可能性があります。これは **改行コードが CRLF → LF に正規化されただけで、コード自体は同じ** です。

VS Code のファイル diff で「**Toggle Whitespace Differences**」（差分ビューのメニュー）を一度切り替えて確認してください。差分が消えれば改行コード変更のみです。

**推奨:** 改行のみの変更は別コミットに分ける、もしくはそのまま stage せず放置する。Chrome Web Store の動作には影響しませんが、リビューの diff がうるさくなるので、今回は**コードを実際に変えた3ファイルだけ**コミットするのがクリーンです。

### 3-3. 実際の手順（GUI操作）

1. Source Control パネルで、以下の3ファイルだけ **右クリック → Stage Changes**
   - `Tools/ai-medical-scribe/manifest.json`
   - `Tools/ai-medical-scribe/popup.html`
   - `Tools/ai-medical-scribe/popup.js`
2. 上の「Message」欄に下記コミットメッセージを貼る（従来の `dd06c41` などと同じスタイル）

```
Speed up recording→result pipeline with streaming SSE (v1.3.4)

- Switch to streamGenerateContent?alt=sse for progressive display
- Constrain mic to mono/16kHz and set audioBitsPerSecond=24000
- Use MediaRecorder timeslice=1s + ArrayBuffer→btoa for fast base64
- Add preconnect/dns-prefetch to popup.html
- Robust SSE parser with JSON-array fallback and auto non-streaming retry
- Default generationConfig (temp=0.2, topP=0.9, maxOutputTokens=1024)
```

3. メッセージ欄右上の「✓ Commit」ボタンをクリック
4. コミット後、Source Control 上部の「Sync Changes」または「…」→「Push」でリモート（origin/main）に反映

### 3-4. タグ付け（従来踏襲するなら）

過去コミットに `v1.3.0` / `v1.3.1` / `v1.3.2` のタグがあるので、同じように付けます。

VS Code のターミナル（`Ctrl/Cmd + `` `）で：

```bash
cd Tools/ai-medical-scribe   # 既にプロジェクト直下なら不要
git tag v1.3.4
git push origin v1.3.4
```

---

## 4. Chrome Web Store への提出

### 4-1. Developer Dashboard を開く

<https://chrome.google.com/webstore/devconsole>

拡張機能のオーナー Google アカウントでログイン。

### 4-2. 「AI Medical Scribe」を選択 → 「パッケージ」タブ

（初回ログイン時は左メニューの「アイテム一覧」から）

### 4-3. 「新しいパッケージをアップロード」

ドラッグ＆ドロップ、または「ファイルを選択」で

```
ai-medical-scribe-v1.3.4.zip
```

をアップロード。

- manifest.json の `version` が `1.3.4` なので、前回（1.3.2）より新しいバージョンとして受理されます
- アップロード後、自動で内容チェックが走ります（数秒〜1分）

### 4-4. ストアタブの記載更新（必要なら）

- 「ストア掲載情報」タブ：通常は変更不要
- 「プライバシー」タブ：権限（storage, sidePanel, offscreen, clipboardWrite, host_permissions）は v1.3.2 から変わっていないため、再申請の理由追加は不要のはず
- **変更ログ欄がある場合**は、以下を貼るとレビューが早く通りやすい：

```
v1.3.4 パフォーマンス改善

- ストリーミング応答により、録音停止後の結果表示が大幅に高速化
- 音声アップロードサイズを削減（モノラル16kHz固定）
- API応答が空の場合の自動リトライを追加
- 機能追加・権限変更なし
```

### 4-5. 「公開」または「審査に提出」

- **テスター限定公開** の運用なら「下書きを保存」後に「審査に提出」
- **一般公開** なら「公開」

審査は通常 1〜数営業日。今回は権限追加なしなので早く通る見込みです。

### 4-6. 公開反映の確認

公開されたら、Chrome Web Store のストアページで「バージョン 1.3.4」になっていることを確認。既存ユーザーの Chrome には自動更新で配布されます（数時間以内）。

---

## 5. トラブルシューティング

### アップロード時「マニフェストの manifest_version が正しくない」

→ zip を展開し、`manifest.json` が **zipの最上位**にあるか確認。フォルダに入った状態で圧縮すると弾かれます。本zipは最上位にフラットに置いてあるのでそのままで OK。

### 「このバージョンは既に存在します」

→ `manifest.json` の `version` を確認。`1.3.4` になっているかチェック。

### アップロード後「権限の正当性」警告

→ `host_permissions: ["https://generativelanguage.googleapis.com/*"]` は前回から変わっていないため、基本新規の正当性入力は不要。もし再入力を求められたら、旧バージョンで入力した内容をコピペ。

### git push 時「non-fast-forward」で拒否される

→ 先に `git pull --rebase` を実行してから再度 push。

---

## 6. 関連ファイル

| ファイル | 用途 |
|---|---|
| `Tools/ai-medical-scribe/ai-medical-scribe-v1.3.4.zip` | Store アップロード用 |
| `Tools/ai-medical-scribe/manifest.json` | バージョン 1.3.4 |
| `Tools/ai-medical-scribe/popup.js` | 速度改善の主たる変更点 |
| `Tools/ai-medical-scribe/popup.html` | preconnect 追加 |
| `Tools/ai-medical-scribe/HANDOFF_v1.3.4.md` | この資料 |

---

## 7. 次回の改善候補（本リリースには含まない）

- **Files API + 録音中の並行アップロード**：録音中からアップロードを始めることで、停止後の待ち時間をさらに短縮
- **マイクストリーム保持型**：OSのマイク初期化待ち（数百ms〜1秒）を消す
  - トレードオフ：タブのマイク使用中インジケータが出続ける
- **モデル名の確認**：`gemini-3.1-flash-lite-preview` は動作確認済みだが、今後の Gemini API 更新に追随する運用ルールを検討
