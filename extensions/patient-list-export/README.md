# Digikar Patient List Export

デジカル（M3 DigiKar）にログイン中のタブから全患者（患者番号・氏名）を取得し、検査機器の取込監視フォルダへ `患者ID,患者名` のCSVを書き出す仕組み。
**Chrome拡張**（取得・送信）＋ **Windows ネイティブメッセージングホスト**（CSV生成・ファイル書き込み）の2部構成で、外部サービスを経由せずローカルで完結します。

## 機能

### Chrome拡張（`extension/`）
- 開いているデジカルのタブを全ウィンドウから探して使用（アクティブでなくてよい。ログイン済みであることが前提）
- そのタブの MAIN world にスクリプトを注入し、ページの Cookie と `X-XSRF-TOKEN` ヘッダで患者検索APIを呼ぶ
- **全患者の収集**: 検索APIは上位100件固定で offset/page が効かないため、
  1. 空文字検索で先頭100件と総件数（`hits_total`）を取得し、これを目標件数とする
  2. 全カタカナ・全ひらがな・数字を検索語のシードにして順に検索
  3. `hits_total` が取得件数を上回った語（＝100件で切り捨てられた語）は1文字延長して再検索（最大4文字まで細分化）
  4. デジカル内部IDで重複排除。目標件数に達した時点で早期終了。暴走防止に最大4000クエリ
- 患者ID = `orca_patient_id`（デジカル患者番号）、氏名 = `name`（デジカル表記のまま）。どちらかが空の行は除外
- 有効な患者が0件のときはCSVを作らずエラーを返す（空ファイルでの上書き防止）
- **手動実行**: ポップアップの「今すぐ出力」。実行結果と前回結果（実行時刻・手動/自動・件数・目標件数との差）を表示
- **自動実行**: `chrome.alarms` で30分ごとにチェックし、7時以降でその日まだ成功していなければ実行。成功した日だけ `lastAutoDate` を記録するため、失敗時は次のチェックで自動リトライ

### ネイティブホスト（`native-host/`）
- stdin からネイティブメッセージング1件（`{ "patients": [{ "id", "name" }] }`）を受け取る
- CSVを生成: **UTF-8 BOM付き / CRLF / ヘッダ `患者ID,患者名` / RFC4180 の必要時のみクオート**
- 一時ファイルへ書き切ってから出力先へ `Move`（監視プロセスが書きかけを拾わないための原子的書き込み）
- ファイル名は `PatientList_<yyyyMMddHHmmssfff>.csv`
- 出力先フォルダが存在しない場合はエラーを返す
- stdout にはプロトコルのバイト列以外を一切書かず、診断は `native-host/logs/   ← 実行時に生成。リポジトリには含まれない（.gitignore 済み）host_<yyyyMMdd>.log` にのみ出力（記録されるのは件数と出力先パスのみで、患者氏名は書かない）
- 応答は `{ ok: true, count, path }` または `{ ok: false, error }`

## 必要権限

| 権限 | 用途 |
|---|---|
| `tabs` | 全ウィンドウのタブを列挙してデジカルのタブを探す |
| `scripting` | 見つけたタブの MAIN world に取得スクリプトを注入し、ページのセッションでAPIを呼ぶ |
| `alarms` | 30分ごとの日次自動実行チェック |
| `storage` | 前回結果（`lastResult`）と自動実行済み日付（`lastAutoDate`）の保存 |
| `nativeMessaging` | ローカルのPowerShellホストを呼び出してCSVを書き込む |
| `host_permissions: digikar.jp / *.digikar.jp / digikar.co.jp / *.digikar.co.jp` | 上記のスクリプト注入と内部API呼び出し |

## 依存API

### デジカル内部API（読み取りのみ）

| メソッド / エンドポイント | 用途 |
|---|---|
| `GET /public_api/current_medical_institution/patients?keyword={語}&limit=100` | 患者検索。レスポンスの `patients[]`（配列直返しにも対応）と `hits_total` を使用 |

書き込み系のエンドポイントは使用しません。

### ネイティブメッセージング

| 方向 | ペイロード |
|---|---|
| 拡張 → ホスト | `{ "patients": [ { "id": "患者番号", "name": "氏名" }, … ] }` |
| ホスト → 拡張 | `{ "ok": true, "count": N, "path": "…" }` / `{ "ok": false, "error": "…" }` |

ホスト名は `extension/background.js` の `HOST_NAME` と `native-host/install.ps1` / `uninstall.ps1` の `$HostName` で同じ値を使います（変更する場合は3か所すべてを揃えること）。

### 旧版スクリプト（`export-patient-list.ps1`）

Chrome拡張を使わず、Supabase 経由でCSVを出力する旧構成。タスクスケジューラでのヘッドレス実行を想定しています。

| メソッド / エンドポイント | 用途 |
|---|---|
| `POST {SupabaseUrl}/functions/v1/list-registered-patients` | `staffToken`（パスワード＋ソルトの SHA-256 を Base64 化）で認証し、登録済み患者一覧を取得 |

## セットアップ

Windows + Chrome が前提です。ビルドは不要です。

### 1. 拡張を読み込む
1. Chrome で `chrome://extensions` → 右上「デベロッパーモード」をON
2. 「パッケージ化されていない拡張機能を読み込む」→ `extension/` フォルダを選択
3. 表示された**拡張ID**（`a`〜`p` の32文字）をコピー

### 2. ネイティブホストを登録
Chrome を動かしているのと同じ Windows アカウントの PowerShell で、`native-host/` に移動して実行します。

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1 -ExtensionId <コピーした拡張ID>
```

`install.ps1` は次の2つを行います。

- ホストマニフェスト JSON を `native-host/` に生成（`patient_list_export_host.bat` の絶対パスと `chrome-extension://<拡張ID>/` を書き込み、BOM無しUTF-8で保存）
- レジストリ `HKCU:\Software\Google\Chrome\NativeMessagingHosts\<ホスト名>` に上記JSONのパスを登録

> リポジトリに同梱されているホストマニフェスト JSON には**別環境の絶対パスと拡張ID**が入っています。そのまま使わず、必ず `install.ps1` で自分の環境用に再生成してください。

### 3. Chrome を完全終了して再起動
ホスト登録を読み込ませるために必要です。

### 4. 出力先フォルダの指定
出力先は `native-host/patient_list_export_host.ps1` の `$OutDir` で決まります。既定はスクリプト内にハードコードされたパスなので、**自分の環境の取込監視フォルダに書き換える**か、環境変数 `SHIMAZU_OUTDIR` を設定して上書きしてください。フォルダが存在しないと出力はエラーになります。

### 解除
```powershell
powershell -ExecutionPolicy Bypass -File uninstall.ps1
```
レジストリ登録のみ削除します（ファイルは残ります）。

### 旧版スクリプトを使う場合
`export-patient-list.ps1` 冒頭の `$SupabaseUrl` / `$AnonKey` / `$StaffPassword` / `$StaffSalt` と、パラメータの `$OutDir` を各自の環境の値に置き換えてください（`YOUR-PROJECT-REF` などはプレースホルダです）。`-IdField orca|digikar` で患者IDに使う項目を切り替えられます。

### 使い方
- **手動**: デジカルにログインしたタブを開いた状態で、拡張アイコン →「今すぐ出力」
- **自動**: 受付PCの Chrome が起動していて、デジカルにログイン済みのタブが開いていれば7時以降に自動実行。失敗時（タブ無し・セッション切れ等）はポップアップに前回結果として表示される
- 初回は出力されたCSVを開いて、氏名が文字化けしていないか目視で確認してください

### よくある失敗
| 症状 | 原因 |
|---|---|
| 「ローカルホスト呼び出しに失敗」 | `install.ps1` 未実行、拡張IDの不一致、Chrome 未再起動 |
| 「デジカルのタブが見つかりません」 | デジカル（`digikar.jp`）にログインしたタブが開いていない |
| `output folder not found` | `$OutDir` / `SHIMAZU_OUTDIR` のフォルダが存在しない |
| 目標件数より少ない件数で完了 | 検索語の細分化で取りこぼしが発生（ポップアップに「⚠ 目標 N 件中 M 件」と表示される） |

## ファイル構成

```
patient-list-export/
├── extension/
│   ├── manifest.json              MV3 マニフェスト（nativeMessaging / alarms / scripting）
│   ├── background.js              Service Worker。全患者取得（BFS検索）→ ホスト送信、手動/自動トリガー
│   ├── popup.html                 ポップアップUI（「今すぐ出力」ボタンと結果表示）
│   └── popup.js                   ボタン操作・前回結果の読み出しと整形
├── native-host/
│   ├── patient_list_export_host.ps1    stdin受信 → CSV生成（UTF-8 BOM/CRLF）→ 原子的書き込み → stdout応答
│   ├── patient_list_export_host.bat    Chrome が起動するランチャー（stdout を汚さない起動オプション付き）
│   ├── install.ps1                ホストマニフェスト生成 + HKCU へのレジストリ登録
│   ├── uninstall.ps1              レジストリ登録の削除
│   ├── com.<ホスト名>.json          ネイティブメッセージングホストマニフェスト（install.ps1 が生成。環境依存のため共有しない）
│   └── logs/   ← 実行時に生成。リポジトリには含まれない（.gitignore 済み）                      ホストの動作ログ（host_<yyyyMMdd>.log。件数と出力先パスのみ）
└── export-patient-list.ps1        旧版。Supabase Edge Function 経由でCSVを出力するスタンドアロンスクリプト
```

## 免責

- M3 / エムスリーデジカル株式会社とは無関係な**非公式**ツール。公式サポートはありません。
- デジカルの `public_api` は公開仕様ではないため、**M3 側の変更で予告なく動作しなくなります**。特に全患者の列挙は「検索APIが上位100件しか返さない」という現在の挙動を前提にした総当たり実装で、レスポンス形状や上限が変われば取りこぼしが起きます。
- 出力されるCSVには患者番号と氏名が含まれます。出力先フォルダの権限設定と、生成されたファイルの取り扱いは利用者の責任で管理してください。
- `native-host/logs/   ← 実行時に生成。リポジトリには含まれない（.gitignore 済み）` および生成済みのホストマニフェスト JSON には環境固有のパスが残ります。リポジトリへコミットしないでください。
- ライセンスはリポジトリルートの MIT を継承。無保証です。
