# Digikar Digisma Sync

デジカル（M3 DigiKar）・デジスマ診療・Supabase・院内ポータルの間で、患者ID／次回予約／受付／処方データを突合・同期する Chrome 拡張機能（React + Vite、サイドパネル）。
デジカルとデジスマの内部APIを**ログイン中のタブの MAIN world から**呼ぶため、両方のタブを開いたまま実行します。

## 機能

### 認証
- スタッフパスワードを Supabase Edge Function `verify-staff-password` で検証し、返ってきたトークンを `localStorage['dr_staff_token']` に保存。以降の Edge Function 呼び出しに `staffToken` として付与する

### この患者のみ同期
1. デジカル画面の URL から `/patients/{id}` を抽出し、患者詳細を取得
2. その患者番号でデジスマから直近の未来予約を1件取得
3. 予約がある場合のみ Supabase に UPSERT（未来予約なし・患者未検出のときは書き込まない）

### 全患者同期（日次バッチ）— 9フェーズ
| # | 処理 | 相手 |
|---|---|---|
| 1 | 取込待ち患者を取得し、デジカルに新規登録（既存は氏名＋生年月日一致で二重登録を回避、新規は患者番号を採番して登録） | Supabase → デジカル |
| 2 | デジカル全患者をカナ1文字ずつの `keyword` 検索で列挙（100件上限に張り付いたら2文字に細分化し、内部IDで重複排除） | デジカル |
| 3 | 取得した全患者を Supabase にミラー UPSERT | Supabase |
| 4 | 同じ患者データを院内ポータルへ POST | ポータル |
| 5 | 登録済み患者の患者番号をデジカルと突合（①デジカル内部ID直接取得 → ②姓＋全角スペース＋名で検索し生年月日一致 → ③姓のみで検索し生年月日一致 の3段フォールバック）。差分があれば Supabase を更新 | デジカル ↔ Supabase |
| 6 | 登録済み全員の次回予約をデジスマから取得し、Supabase と ポータルへ | デジスマ → Supabase / ポータル |
| 7 | ポータルの最終取込日から今日＋7日までの受付データを日付ごとに取得してポータルへ送信（会計時刻・医師・初診再診・保険・在宅判定を付与。患者/保険/公費のオブジェクトは送信対象から除外） | デジカル → ポータル |
| 8 | ポータルが返した会計時刻欠損の `visit_id`（600件以下）を50件ずつ処理し、会計時刻をバックフィル | デジカル → ポータル |
| 9 | 今日±4日の受診について、日次カルテから投薬・注射の明細を抽出してポータルへ一括送信 | デジカル → ポータル |

進捗はフェーズ番号付きのメッセージで表示され、患者ID同期・デジスマ予約取得の明細は折りたたみで確認できます。

### 月計表PDF取込
- デジカルの帳票からダウンロードした月計表PDFを選択すると、`pdfjs-dist` で座標付きテキストを取り出し、Y座標で行をまとめて日別行（初診・再診・件数・点数・医療収益・自費金額・患者請求額・入金額・調整金額）に変換
- ヘッダから `YYYY年M月` を検出し、ファイル名にUUIDがあれば `digikarJobId` として同送
- 取込後は件数・請求額・入金額・点数の合計を表示

### デジスマAPIトークンの横取り
- `*.digikar-smart.jp` に `document_start` / MAIN world で content script を注入し、`XMLHttpRequest` と `fetch` をフック
- `api.console.digikar-smart.jp` 宛（またはパスに `/v1/institution/` を含む）リクエストの **ヘッダ一式**を `window.__digismaLiveToken` に退避（Fetch 仕様上の禁止ヘッダは除去）
- サイドパネル側はこの退避を最優先で使い、無ければ実行時のライブキャプチャを最大8秒待ち、それでも取れなければ localStorage / sessionStorage の JWT を走査（`token_use=access` などを優先し、idToken・refreshToken・期限切れは除外）。合計15秒でタイムアウト

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` / `tabs` | アクティブなデジカルタブの取得と、全ウィンドウからのデジスマ管理画面タブの探索 |
| `scripting` | デジカル／デジスマのページに MAIN world で関数を注入し、ページのセッション（Cookie / Bearer）でAPIを呼ぶ |
| `sidePanel` | UI をサイドパネルとして表示（`background.ts` で `setPanelBehavior({ openPanelOnActionClick: true })`） |
| `storage` | Chrome ストレージ権限の宣言（本体のセッション保持は `localStorage` を使用） |
| `host_permissions: digikar.jp / *.digikar.jp / digikar.co.jp / *.digikar.co.jp` | デジカルへのスクリプト注入と内部API直叩き |
| `host_permissions: digikar-smart.jp / *.digikar-smart.jp` | デジスマ管理画面へのスクリプト注入 |
| `content_scripts: https://*.digikar-smart.jp/*`（`document_start` / MAIN world） | デジスマSPAより先に XHR/fetch をフックしてAPIヘッダを退避する |

## 依存API

### デジカル内部API（MAIN world から Cookie + `X-XSRF-TOKEN` ヘッダ付きで呼ぶ）

| メソッド / エンドポイント | 用途 |
|---|---|
| `GET /public_api/patient_numbers/new` | 新規患者番号の採番 |
| `POST /public_api/patients` | 患者の新規登録 |
| `GET /public_api/patients/{id}` | 内部IDで患者取得 / 現在開いている患者の検出 |
| `GET /public_api/current_medical_institution/patients?keyword=…&limit=…` | 患者検索・全患者列挙（`limit` 10 または 100） |
| `GET /public_api/patients/{id}/patient_disease_names` | 傷病名の一括取得（`resulted_on` のないものを最大8件連結） |
| `GET /public_api/current_medical_institution/reception_list?yyyymmdd=…&show_reservations=true` | 日別の受付リスト |
| `GET /api/patient_visits/{visit_id}/rece_accounts` | 会計時刻（`calculated_at` の最大値）の取得 |
| `GET /public_api/patients/{id}/kartes/daily/{yyyymmdd}?include_reservations=true&renew_masters_for=…&include_reference=true` | 日次カルテから投薬・注射を抽出 |

### デジスマAPI（`https://api.console.digikar-smart.jp/v1`、横取りした `Authorization: Bearer` を再利用）

| メソッド / エンドポイント | 用途 |
|---|---|
| `GET /institution/patients?query={患者番号}&limit=1` | 患者番号 → デジスマ患者UUID |
| `POST /institution/visits/search` | 来院一覧（`patientIds` / `sort:Date` / `order:Desc` / `limit:20`）。`state` が `Reserved` または `CheckedIn` の未来予約から最も近い1件を採用 |

### Supabase Edge Functions（`{VITE_SUPABASE_URL}/functions/v1/{関数名}`、`Authorization: Bearer {VITE_SUPABASE_ANON_KEY}`）

| アクション名 | 関数名 |
|---|---|
| `verifyStaffPassword` | `verify-staff-password` |
| `getPendingPatients` | `get-pending-patients` |
| `listRegisteredPatients` | `list-registered-patients` |
| `updatePatientDigikar` | `update-patient-digikar` |
| `upsertReservations` | `upsert-reservations` |
| `bulkUpsertDigikarPatients` | `bulk-upsert-digikar-patients` |
| `importMonthlySummary` | `import-business-report`（ディレクトリ名は旧称のまま。中身は月計表用） |
| `searchPatients` | `search-patients`（マッピング定義のみ。本体からは未呼び出し） |

Edge Function の実装そのものはこのリポジトリには含まれません。別途 Supabase 側にデプロイが必要です。

### 院内ポータル（`App.tsx` の `PORTAL_URL = 'http://portal'`）

| メソッド / パス | 用途 |
|---|---|
| `POST /api/sync-patients` | 患者一覧の送信 |
| `POST /api/sync-reservations` | デジスマ予約の送信 |
| `POST /api/sync-consultations` | 受付データの送信・会計時刻の更新（レスポンスの `missingCheckout` を次段で使う） |
| `GET /api/consultations/latest-date` | 差分同期の開始日決定 |
| `GET /api/consultations/range?date_from=…&date_to=…` | 処方同期の対象受診の取得 |
| `POST /api/sync-prescriptions-bulk` | 処方明細の一括送信 |

`http://portal` は LAN 内の名前解決に依存するハードコード値です。自環境のポータルURLに合わせて `App.tsx` を書き換えてください（ポータルが無い場合、該当フェーズはエラーとして記録され残りの処理は続行します）。

## セットアップ

```bash
npm install
npm run build      # tsc -b && vite build → dist/ に出力
```

`.env` をこのディレクトリ直下に作成します（`.env` は `.gitignore` 済み。書式は [`extensions/reception/.env.example`](../reception/.env.example) と同じ）。

```
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
```

`YOUR-PROJECT-REF` と anon キーは各自の Supabase プロジェクトの値に置き換えてください。未設定のまま実行すると「Supabase環境変数が未設定です」で失敗します。

読み込み手順:

1. `chrome://extensions/` → 右上「デベロッパーモード」をON
2. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` フォルダを選択
3. 拡張アイコンからサイドパネルを開き、スタッフパスワードでログイン

実行前提:

- デジカルにログイン済みのタブを開き、「この患者のみ同期」ではそのタブをアクティブにしておく
- デジスマ管理画面（`console.digikar-smart.jp`）にログイン済みのタブを別途開いておく（バックグラウンドでも可）
- トークン検出に失敗する場合は、デジスマ側の画面を1度操作してAPIリクエストを発生させてから再試行する

開発時は `npm run dev`（Vite）、`npm run lint`（ESLint）。

## ファイル構成

```
digisma-sync/
├── manifest.json                  MV3 マニフェスト（sidePanel + service worker + content script）
├── package.json                   依存（react 19 / pdfjs-dist / vite-plugin-web-extension）とスクリプト
├── vite.config.ts                 web-extension プラグイン設定（popup.html / background.ts を追加入力に）
├── tsconfig.json / .app.json / .node.json   TypeScript 設定
├── eslint.config.js               ESLint 設定
├── index.html                     Vite テンプレート由来のエントリ（manifest からは未参照）
├── public/                        静的アセット置き場（現在は空）
└── src/
    ├── App.tsx                    サイドパネル本体。ログインUI・9フェーズ同期・月計表取込UI・注入用スクリプト関数
    ├── api.ts                     Supabase Edge Function 呼び出しラッパー（action → 関数名のマッピング）
    ├── parseMonthlySummary.ts     月計表PDFの座標ベースパーサと、ファイル名からのジョブID抽出
    ├── digisma-token-listener.ts  デジスマSPAの XHR/fetch をフックしAPIヘッダを退避する content script
    ├── background.ts              Service Worker（サイドパネルの開閉挙動設定のみ）
    ├── popup.html / popup.tsx     サイドパネルのHTMLエントリと React マウント
    ├── main.tsx                   Vite テンプレート由来のエントリ（manifest からは未参照）
    ├── index.css / App.css        スタイル
    └── assets/react.svg           Vite テンプレート由来のアセット
```

## 免責

- M3 / エムスリーデジカル株式会社とは無関係な**非公式**ツール。公式サポートはありません。
- デジカルの `public_api` / `api` およびデジスマの内部APIは公開仕様ではないため、**提供側の変更で予告なく動作しなくなります**。レスポンス形状も複数の候補キーを順に試す実装になっており、想定外の形状では取りこぼしが起きます。
- デジスマ連携は、ログイン中のSPAが送信した `Authorization` ヘッダを再利用する実装です。認証方式が変われば動作しません。
- 患者の氏名・生年月日・住所・電話番号を含むデータを外部（Supabase）と院内ポータルへ送信します。導入前に自院の個人情報保護方針・委託先管理の要件を確認してください。
- ライセンスはリポジトリルートの MIT を継承。無保証です。
