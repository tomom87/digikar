---
title: Digikar Reception (Chrome Extension)
manifest_version: 3
version: 1.0.0
last_updated: 2026-05-29
---

# Digikar Reception

デジカル（M3 DigiKar）の受付業務を補助する Chrome 拡張機能。

## 機能

### 1. 診察券ラベル印字
- デジカルのカルテ画面を開くと**サイドパネルで自動的に当該患者を検出**
- 検出できない場合は氏名/カナ/患者番号で手動検索
- Brother PT-P750W（18mm × 70mm 連続長テープ）で印字
- 氏名のひらがな・漢字を**自動レイアウト**（モード A/B2/B3 を字数で選択）、患者ID は大きく目視表示
- ブラウザの標準印刷ダイアログ経由（b-PAC・lbx 不要）

### 2. バーコード受付（Content Script）
- デジカル画面でバーコードリーダーから患者IDを読み取ると、自動で `/patients/{id}` ページに遷移
- 遷移先で「受付」ボタンを自動押下し、「登録」直前まで進める（登録は人間が確認後にクリック）
- 高速な連続キー入力（50ms以内）+ Enter のみ反応。入力欄にフォーカスがある場合は無視

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` / `tabs` / `scripting` | デジカル画面に MAIN world でスクリプトを注入し、`/public_api/...` を Cookie 付きで叩く |
| `sidePanel` | サイドパネルとして開く |
| `storage` | 設定の保存（現状未使用） |
| `host_permissions: digikar.jp / digikar.co.jp` | 上記スクリプト注入と内部API直叩きのため |

## 依存API（デジカル）

| エンドポイント | 用途 |
|---|---|
| `GET /public_api/patients/{pid}` | カルテ画面の患者を検出 |
| `GET /public_api/current_medical_institution/patients?keyword=...` | 検索 |

書き込み系のエンドポイントは**使用しない**（読み取り専用、印字はローカル）。

## セットアップ

```bash
npm install
npm run build      # dist/ に出力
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
├── public/         アイコン
└── src/
    ├── App.tsx              サイドパネル本体（検出 / 検索 / プレビュー / 印刷）
    ├── PatientLabel.tsx     ラベルプレビュー（SVG）
    ├── browserPrint.ts      印刷タブを開く（@page 70mm×18mm の HTML 生成）
    ├── labelLayout.ts       字数による A/B2/B3 モード判定 + フォントサイズ計算
    ├── barcode-listener.ts  Content Script（バーコード→受付自動化）
    ├── background.ts        Service Worker（サイドパネル開閉のみ）
    ├── main.tsx / popup.html / popup.tsx
    └── index.css / App.css
```

## 拡張ポイント

- **ラベルレイアウトを変えたい**: `labelLayout.ts` の `LABEL_CONFIG` を編集（テープ幅・名前エリアサイズ・フォント上限）
- **他のプリンタを使いたい**: `browserPrint.ts` の `@page` ルールを書き換え
- **検索キーワードのフィルタを足したい**: `App.tsx` の `searchPatients` を編集
- **バーコード以外の入力源**: `barcode-listener.ts` の連続キー検出ロジックを参考に

## 非公式

M3 公式の拡張機能ではない。デジカルの内部APIを使用しているため、M3 側の変更で動作しなくなる可能性がある。動作保証なし。
