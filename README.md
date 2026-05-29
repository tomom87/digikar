---
project: digikar
description: デジカル（M3 DigiKar）向け非公式・オープンソースツール集
license: MIT
status: active
languages:
  - TypeScript
  - React
  - JSON
  - Markdown
last_updated: 2026-05-29
---

# digikar

**デジカル（エムスリーデジカル / M3 DigiKar）向け非公式・オープンソースツール集**

クラウド電子カルテ「デジカル」を実運用するクリニック向けに、**Chrome 拡張機能・文書テンプレート・API リファレンス** を集めたモノレポ。

> ⚠️ **非公式**: 本リポジトリは M3 / エムスリーデジカル株式会社とは無関係なコミュニティプロジェクトです。M3 公式のサポートはありません。

## ライセンス

**MIT License** — 商用利用OK、改変OK、再配布OK、無保証。詳細は [LICENSE](./LICENSE) を参照。

---

## 構成

```
digikar/
├── extensions/          Chrome 拡張機能
│   ├── reception/         受付ラベル印字 + バーコード受付
│   ├── clinical-tools/    小児・成人の用量カード + OpenEvidence
│   └── pediatric/         小児薬剤用量カード（単機能・ユーザー編集可能）
│
├── templates/           デジカル文書雛形のスニペット集 (CSV)
│
└── docs/                デジカル / デジスマ API リファレンス
    ├── api/              エンドポイント一覧 (Markdown)
    └── csv-schema/       DK_* パラメータ・検査項目辞書 (JSON)
```

## 各モジュール

### 🔌 [extensions/reception/](./extensions/reception/)
受付スタッフ向けのサイドパネル拡張機能。
- **診察券ラベル印字**: 患者検出 → SVGプレビュー → Brother PT-P750W で印字
- **バーコード受付**: バーコードリーダーで患者ID読み取り → 自動受付

### 🩺 [extensions/clinical-tools/](./extensions/clinical-tools/)
医師向けの診療補助サイドパネル拡張機能。
- **小児カード**: 体重ベース用量計算 + 月齢別ワクチン推奨
- **成人カード**: BMI / eGFR / Cockcroft-Gault 自動計算、循環器・高齢者・感染症・健診メンタル
- **OpenEvidence**: 医学論文ベース臨床質問応答エンジンへのリンク

### 👶 [extensions/pediatric/](./extensions/pediatric/)
小児外来向けの薬剤用量カードに特化した単機能サイドパネル拡張。
- **体重・年齢から処方文を自動生成**: 7薬剤を初期搭載（カロナール / アスベリン / ムコダイン / ミヤBM / ナウゼリン / ホクナリン / クレマスチン）
- **薬剤を自由に追加・編集**: 設定画面で計算式・濃度・処方文テンプレートをカスタマイズ
- **予防接種**: Know☆VPD! へのリンクのみ（スケジュール判定機能は持たない）
- **ビルド不要**: バニラJS（フォルダをそのまま `chrome://extensions/` に読み込める）

### 📄 [templates/](./templates/)
デジカル文書雛形に紐づく**自由記述欄スニペット集**の雛形CSV。
- 文書雛形13件のメタデータ
- スニペット14件のサンプル（紹介状・療養計画書・診断書・御礼状）
- 各クリニックで自前のスニペット集を作る出発点

### 📚 [docs/](./docs/)
デジカル / デジスマの公開API・データスキーマの**非公式リファレンス**。
- 26 デジカル `/public_api/...` エンドポイント
- 4 デジスマ `/v1/institution/...` エンドポイント
- 51 デジカル文書雛形パラメータ（DK_*）
- 36 検査項目マスタ（実機観測ベース）
- 機械可読 JSON あり ([`dk-parameters.json`](./docs/csv-schema/dk-parameters.json))

---

## はじめかた

### 拡張機能を使う

**reception / clinical-tools**（React + Vite ビルド必要）:

```bash
cd extensions/reception      # または extensions/clinical-tools
npm install
npm run build
```

Chrome の `chrome://extensions/` で:
1. デベロッパーモードをON
2. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` フォルダを選択

**pediatric**（ビルド不要・バニラJS）:

`chrome://extensions/` で「パッケージ化されていない拡張機能を読み込む」→ `extensions/pediatric/` をそのまま選択。

詳細は各ディレクトリの README を参照。

### API を調べる

[`docs/csv-schema/dk-parameters.json`](./docs/csv-schema/dk-parameters.json) を読む。エンドポイント一覧の人間可読版は [`docs/api/README.md`](./docs/api/README.md)。

### スニペット集を使う

[`templates/snippet-template.csv`](./templates/snippet-template.csv) をスプレッドシートで開いて自院用に編集。

---

## 動作環境

- **Node.js** 20+ （拡張機能ビルド時）
- **Chrome / Chromium 系ブラウザ** （Manifest V3 対応）
- **デジカル（M3 DigiKar）アカウント** + ログイン済みセッション

## このリポを使うべきでないケース

- **本番運用での 100% の信頼性を求める場合** — 非公式・無保証
- **M3 公式サポートが必要な場合** — 当然ながら M3 はサポートしない
- **デジカル以外の電子カルテ** — 完全にデジカル専用

## 貢献

[CONTRIBUTING.md](./CONTRIBUTING.md) を参照。

## 関連

- [エムスリーデジカル公式](https://digikar.m3.com/)
- [デジスマ診療公式](https://digikar.m3.com/digisma)

## 免責事項

- 本ツールは医療行為の最終判断を代替しない。**用量計算・診療判断は必ず医師が行うこと**
- デジカルの内部 API を使用しているため、M3 側の変更で動作しなくなる可能性がある
- M3 利用規約に抵触する使用法は利用者の責任
- 本ツールの使用により生じたいかなる損害についても、作者は責任を負わない（MIT License 通り）
