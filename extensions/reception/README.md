---
title: Digikar Reception (Chrome Extension)
manifest_version: 3
version: 1.14.0
last_updated: 2026-08-11
---

# Digikar Reception

デジカル（M3 DigiKar）の受付業務を補助する Chrome 拡張機能。

> ⚠️ **サイドパネルはバックエンド必須**: サイドパネル（ラベル印字・FAX未送信アラート）は
> スタッフパスワードのログインで保護されており、その照合を外部バックエンド
> （Supabase Edge Functions で動く予約管理システム）に問い合わせる。
> **バックエンド本体はこのリポジトリに含まれていない**。用意しない場合はログインを通過できず、
> サイドパネル側の機能は使えない。
> バーコード受付は Content Script として独立して動くため、バックエンドなしでも動作する。

## 機能

### 1. 診察券ラベル印字
- デジカルのカルテ画面を開くと**サイドパネルで自動的に当該患者を検出**
- 検出できない場合は氏名/カナ/患者番号で手動検索
- Brother PT-P750W（18mm × 70mm 連続長テープ）で印字
- 氏名のひらがな・漢字を**自動レイアウト**（モード A/B2/B3 を字数で選択）、患者ID は大きく目視表示
  （バーコードは廃止。患者IDは先頭ゼロを落として表示する）
- ブラウザの標準印刷ダイアログ経由（b-PAC・lbx 不要）

### 2. FAX未送信アラート
処方箋の院外FAXが未送信のまま残っている受付を洗い出し、送信済みのマークまでを行う。

- 受付一覧APIから**本日**＋**直近で受付のあった過去日**（休診日をスキップして最大14日遡る）の受付を取得
- 「FAX対象」の判定は次のいずれか
  - 受付一覧画面の処方箋列に緑の「FAX希望」ボタンがある（**画面DOM依存**）
  - 患者メモ（`patient.comment`）に「薬局」を含む
- そのうち受付ラベルに「FAX済」が付いていないものを未送信として一覧表示
- チェックして保存すると、その受付に「FAX済」ラベルを付与する
  （ラベルAPIは全置換のため、既存ラベルIDを保持したまま合算して送信する）
- しきい時刻（既定 17:00）を過ぎるとアラート帯がオレンジ→赤＋太字にエスカレートする
- 緑「FAX希望」はAPIに無く画面DOMからしか取れないため、受付一覧を開いていない状態では
  「薬局メモ」判定のみになる（その旨がパネルに表示される）

### 3. バーコード受付（Content Script）
- デジカル画面でバーコードリーダーから患者IDを読み取ると、自動で `/patients/{id}` ページに遷移
- 遷移先で「受付」ボタンを自動押下し、「登録」直前まで進める（登録は人間が確認後にクリック）
- 高速な連続キー入力（50ms以内）+ Enter のみ反応。入力欄にフォーカスがある場合は無視

## バックエンド連携（`src/api.ts`）

`src/api.ts` は **Supabase Edge Functions** への薄いラッパ。
`callApi(action, payload)` が action 名を Edge Function 名に引き当て、
`POST {VITE_SUPABASE_URL}/functions/v1/{function}` に JSON を送る
（`Authorization: Bearer {VITE_SUPABASE_ANON_KEY}`）。

| action | Edge Function | 本拡張での使用 |
|---|---|---|
| `verifyStaffPassword` | `verify-staff-password` | スタッフのログイン照合（**唯一 UI から呼ばれる**） |
| `searchPatients` | `search-patients` | 未使用（定義のみ） |
| `upsertReservations` | `upsert-reservations` | 未使用（定義のみ） |
| `bulkUpsertDigikarPatients` | `bulk-upsert-digikar-patients` | 未使用（定義のみ） |
| `listOnlineAppointments` | `list-online-appointments` | 未使用（定義のみ） |
| `linkUserToDigikar` | `link-user-to-digikar` | 未使用（定義のみ） |
| `capturePayment` | `capture-payment` | 未使用（定義のみ） |
| `hideAppointment` | `hide-appointment` | 未使用（定義のみ） |
| `dispatchPrescription` | `dispatch-prescription` | 未使用（定義のみ） |

ログインに成功すると、返ってきたトークンを `localStorage` の `dr_staff_token` に保存し、
以後はその有無だけでログイン状態を判定する。ログアウトで削除される。

**これらの Edge Function（予約管理システム側の実装）は本リポジトリには含まれない。**
同じ関数名・入出力を自前で用意するか、この拡張のログイン処理を各自の認証方式に差し替えて使うこと。

### 環境変数（`.env.example`）

ビルド前に、この拡張の直下にある `.env.example` を `.env` にコピーして値を埋める。

| 変数 | 意味 |
|---|---|
| `VITE_SUPABASE_URL` | Supabase プロジェクトのURL。`https://YOUR-PROJECT-REF.supabase.co` はプレースホルダなので、各自のプロジェクト参照に置き換える |
| `VITE_SUPABASE_ANON_KEY` | そのプロジェクトの anon（public）キー。リクエストの `Authorization` ヘッダに載る |

- どちらか一方でも空だと `callApi` は「Supabase環境変数が未設定です」で失敗する（＝ログインできない）
- Vite の `VITE_` 付き変数は**ビルド成果物に文字列として埋め込まれる**。service_role キーなど秘匿すべき鍵は
  絶対に入れず、権限制御は Edge Function 側で行うこと
- `.env` はリポジトリの `.gitignore` で除外済み。コミットしない

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` / `tabs` / `scripting` | デジカル画面に MAIN world でスクリプトを注入し、`/public_api/...` を Cookie 付きで叩く。`tabs` は印刷タブを開くのにも使う |
| `sidePanel` | サイドパネルとして開く |
| `storage` | 現状未使用（ログイン状態は `localStorage`） |
| `host_permissions: digikar.jp / digikar.co.jp` | 上記スクリプト注入と内部API直叩きのため |
| `host_permissions: *.supabase.co` | サイドパネルから Supabase Edge Functions を fetch するため |

## 依存API（デジカル）

| エンドポイント | 用途 |
|---|---|
| `GET /public_api/patients/{pid}` | カルテ画面の患者を検出 |
| `GET /public_api/current_medical_institution/patients?keyword=...` | 検索（サイドパネル／バーコードとも） |
| `GET /public_api/current_medical_institution/reception_list?yyyymmdd=...&show_reservations=true` | 受付一覧（FAX未送信の抽出） |
| `PUT /api/v2/patient_visits/{visitId}/labels/` | 受付ラベルの更新（「FAX済」の付与） |

書き込みは**受付ラベルの更新のみ**。ラベルは `{ ids: [...] }` の**全置換**なので、
既存ラベルを消さないよう現在のラベルIDを含めて送る必要がある（`App.tsx` の `saveChecked` がそうしている）。
印字はローカル（ブラウザ印刷）で完結し、カルテ本体への書き込みは行わない。

## 施設ごとに書き換える設定値

| 場所 | 定数 | 内容 |
|---|---|---|
| `src/App.tsx` | `FAX_LABEL_ID` | 「FAX済」受付メモラベルのマスタID。**デジカルの施設ごとに発番されるので各自の環境の値に置き換える** |
| `src/App.tsx` | `CUTOFF_HOUR` | 未送信アラートを赤＋太字にエスカレートする時刻（時）。既定 17 |
| `.env` | `VITE_SUPABASE_*` | 上記「環境変数」を参照 |

## セットアップ

```bash
npm install
cp .env.example .env   # 値を各自の環境のものに書き換える
npm run build          # dist/ に出力
```

その後 Chrome の `chrome://extensions/` で:
1. デベロッパーモードをON
2. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` フォルダを選択

### 初回プリンタ設定（Brother PT-P750W）

P-touch ドライバの印刷設定で **「用紙サイズ: 18mm 連続長テープ」** にしておくこと（24mm になっていると潰れる）。

## 開発手順

```bash
npm run dev        # Vite dev server
npm run lint       # eslint
```

ホットリロードは Chrome 拡張の制約上、`dist` 再ビルド + 拡張機能の「更新」ボタン押下が必要。

## ファイル構成

```
reception/
├── manifest.json
├── package.json
├── vite.config.ts
├── tsconfig*.json
├── .env.example            Supabase の接続先・キー（コピーして .env を作る）
├── public/                 アイコン
└── src/
    ├── App.tsx             サイドパネル本体（ログイン / 検出 / 検索 / プレビュー / 印刷 / 未送信FAX）
    ├── api.ts              Supabase Edge Functions ラッパ（action → 関数名）
    ├── PatientLabel.tsx    ラベルプレビュー（SVG）
    ├── browserPrint.ts     印刷タブを開く（@page 70mm×18mm の HTML 生成）
    ├── labelLayout.ts      字数による A/B2/B3 モード判定 + フォントサイズ計算
    ├── barcode-listener.ts Content Script（バーコード→受付自動化）
    ├── background.ts       Service Worker（サイドパネル開閉のみ）
    ├── main.tsx / popup.html / popup.tsx
    └── index.css / App.css
```

## 拡張ポイント

- **ラベルレイアウトを変えたい**: `labelLayout.ts` の `LABEL_CONFIG` を編集（テープ幅・名前エリアサイズ・フォント上限）
- **他のプリンタを使いたい**: `browserPrint.ts` の `@page` ルールを書き換え
- **検索キーワードのフィルタを足したい**: `App.tsx` の `searchPatients` を編集
- **FAX対象の判定条件を変えたい**: `App.tsx` の `digikar_getUnsentFax` を編集（緑ボタンのDOM判定／患者メモのキーワード）
- **バックエンドを別基盤にしたい**: `api.ts` の `callApi` を差し替える（呼び出し側は `App.tsx` の `handleLogin` のみ）
- **バーコード以外の入力源**: `barcode-listener.ts` の連続キー検出ロジックを参考に

## 非公式

M3 公式の拡張機能ではない。デジカルの内部APIを使用しているため、M3 側の変更で動作しなくなる可能性がある。動作保証なし。
受付一覧の緑「FAX希望」判定は画面のDOM構造に依存しているため、特に壊れやすい。
