---
title: Digikar Clinical Tools (Chrome Extension)
manifest_version: 3
version: 0.9.0
last_updated: 2026-05-29
---

# Digikar Clinical Tools

デジカル（M3 DigiKar）と連携する**医師向け診療補助** Chrome 拡張機能。

## 機能

### 1. 小児カード
- **用量計算**: 体重ベースで一般小児薬の常用量を自動計算（抗菌薬・解熱鎮痛・抗ヒスタミン・吸入など）
- **予防接種カード**: 月齢からスケジュール上の推奨ワクチンを表示。定期/任意/インフルエンザ（季節性）対応

### 2. 成人カード
- **共通計算**: BMI / eGFR（CKD-EPI）/ Cockcroft-Gault などの自動計算（カルテから身長・体重・Cr・SBP/DBP を取得）
- **循環器**: ASCVD/JALS スコア、HFrEF/HFpEF の薬剤チェック、降圧薬選択補助
- **高齢者**: STOPP/START、薬物相互作用、転倒リスク、BPSD 対応
- **感染症**: 起炎菌別の経口/注射抗菌薬、用量、期間
- **健診メンタル**: ストレスチェック・健診結果連携の所見テンプレ

### 3. 外部ツール
- **OpenEvidence**: 医学論文ベースの臨床質問応答エンジンを別タブで開く

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` / `tabs` / `scripting` | デジカル画面に MAIN world でスクリプトを注入し、`/public_api/...` を Cookie 付きで叩く |
| `sidePanel` | サイドパネルとして開く |
| `storage` | （拡張用） |
| `host_permissions: digikar.jp / digikar.co.jp` | 上記スクリプト注入と内部API直叩きのため |

## 依存API（デジカル）

すべて**読み取り専用**:

| エンドポイント | 用途 |
|---|---|
| `GET /public_api/patients/{pid}` | 患者基本（年齢・性別） |
| `GET /public_api/patients/{pid}/vitals` | 直近バイタル（身長・体重・BMI・SBP・DBP） |
| `GET /public_api/patients/{pid}/examination_results` | 直近検査（クレアチニン等） |
| `GET /public_api/patients/{pid}/summary` | サマリー本文取得 |
| `PUT /public_api/patients/{pid}/summary` | サマリー追記（任意・楽観ロック） |

書き込み系は**サマリー追記**のみ。

## セットアップ

```bash
npm install
npm run build      # dist/ に出力
```

Chrome の `chrome://extensions/` で:
1. デベロッパーモードをON
2. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` フォルダを選択

## 開発手順

```bash
npm run dev        # Vite dev server
npm run lint       # eslint
```

## ファイル構成

```
clinical-tools/
├── manifest.json
├── package.json
├── vite.config.ts
├── tsconfig*.json
├── public/         アイコン
└── src/
    ├── App.tsx              サイドパネル本体（3タブ：小児 / 成人 / 外部ツール）
    ├── digikar.ts           デジカル連携（患者情報・バイタル・検査・サマリー）
    ├── adult/
    │   ├── AdultCard.tsx           成人カード本体
    │   ├── calc.ts                 eGFR / Cockcroft-Gault / BMI 計算
    │   ├── CirculatorySection.tsx  循環器
    │   ├── ElderlySection.tsx      高齢者
    │   ├── InfectiousSection.tsx   感染症
    │   ├── CheckupMentalSection.tsx 健診メンタル
    │   ├── types.ts / ui.tsx
    ├── pediatric/
    │   ├── PediatricCard.tsx       小児カード本体
    │   ├── DoseTab.tsx             用量計算タブ
    │   ├── VaccineTab.tsx          ワクチンタブ
    │   ├── drugs.ts                小児薬一覧（mg/kg）
    │   ├── vaccines.ts             ワクチンスケジュール
    │   ├── recommendations.ts      月齢別推奨
    │   └── utils.ts
    ├── main.tsx / popup.html / popup.tsx
    └── background.ts        Service Worker
```

## 拡張ポイント

- **小児薬を追加**: `pediatric/drugs.ts` に1行追加（mg/kg・最大量・分服回数）
- **ワクチンスケジュールを変更**: `pediatric/vaccines.ts` と `recommendations.ts` を編集（自治体助成は地域差があるため、デフォルトでは汎用表記）
- **成人セクションを追加**: `adult/` に新規 Section コンポーネント＋ `AdultCard.tsx` にタブ追加
- **デジカル取得項目を増やす**: `digikar.ts` の `fetchAdultDataFromDigikar` 内で `apiGet('/public_api/patients/{pid}/...')` を追加

## 自治体助成について

`pediatric/recommendations.ts` のワクチン推奨表示はデフォルトで「自治体助成あり」と汎用表記。具体的な金額・期間は地域ごとに異なるため、各クリニックで該当部分を書き換えて使うこと。

## 非公式

M3 公式の拡張機能ではない。デジカルの内部APIを使用しているため、M3 側の変更で動作しなくなる可能性がある。動作保証なし。

**用量計算の最終判断は必ず処方医が行うこと**。本ツールはあくまで参考値の提示。
