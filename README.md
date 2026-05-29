---
project: digikar
description: デジカル（M3 DigiKar）向け非公式OSSツール集 — Chrome拡張 + 文書雛形 + API リファレンス
license: MIT
status: active
last_updated: 2026-05-29
---

# digikar

デジカル（**M3 DigiKar** / エムスリーデジカル）向け非公式ツール集。Chrome 拡張 + 文書雛形 + API リファレンスのモノレポ。MIT License（商用利用OK）。

> 🤝 **貢献歓迎**: 機能追加・薬剤追加・スニペット追加など、どんどん受け付けます。
> push 権ほしい人は [Issue](https://github.com/tomom87/digikar/issues/new) で GitHub ID を添えて一声ください（Collaborator 追加します）。
> 軽い要望・質問・アイデアは [Discussions](https://github.com/tomom87/digikar/discussions) へ。
> Fork → PR の通常 OSS フローも歓迎。配置ルールは [STRUCTURE.md](./STRUCTURE.md) を参照。

> ⚠️ **非公式**: M3 / エムスリーデジカル株式会社とは無関係なコミュニティプロジェクト。M3 公式サポートなし。

## モジュール索引（「○○が欲しい」→「ここを見る」）

| 欲しいもの | 場所 | 種別 | 詳細 |
|---|---|---|---|
| 受付ラベル印字 + バーコード受付 | [`extensions/reception/`](./extensions/reception/) | React+Vite（ビルド要） | [README](./extensions/reception/README.md) |
| 小児・成人の用量カード + ワクチン推奨 + OpenEvidence | [`extensions/clinical-tools/`](./extensions/clinical-tools/) | React+Vite（ビルド要） | [README](./extensions/clinical-tools/README.md) |
| 小児薬剤用量に特化した単機能カード（自由編集） | [`extensions/pediatric/`](./extensions/pediatric/) | バニラJS（ビルド不要） | [README](./extensions/pediatric/README.md) |
| 紹介状/療養計画書/診断書 等の定型句スニペット集 | [`templates/`](./templates/) | CSV | [README](./templates/README.md) |
| デジカルにアップロードする xlsx/docx 雛形（健診様式5号 等） | [`templates/forms/`](./templates/forms/) | xlsx/docx | [README](./templates/forms/README.md) |
| デジカル/デジスマ API リファレンス（26+4 endpoints, DK_*51件, 検査36件） | [`docs/`](./docs/) | Markdown+JSON | [README](./docs/README.md) |
| 機械可読 API/スキーマ辞書（拡張開発の主参照） | [`docs/csv-schema/dk-parameters.json`](./docs/csv-schema/dk-parameters.json) | JSON | — |
| 「○○を追加したい」配置ルール（AI/人間 共通） | [`STRUCTURE.md`](./STRUCTURE.md) | Markdown | — |
| 貢献ガイド（PHI サニタイズ手順含む） | [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Markdown | — |

## はじめかた（30秒）

```bash
# React+Vite 拡張（reception / clinical-tools）
cd extensions/reception && npm install && npm run build
# → chrome://extensions/ で「パッケージ化されていない拡張機能を読み込む」→ dist/ を選択

# バニラJS 拡張（pediatric）
# chrome://extensions/ で「パッケージ化されていない拡張機能を読み込む」→ extensions/pediatric/ をそのまま選択
```

## 動作環境

- **Node.js 20+** （React+Vite 拡張のビルド時のみ）
- **Chrome / Chromium 系**（Manifest V3 対応）
- **デジカル**（M3 DigiKar）ログイン済みセッション

## 免責

- **用量計算・診療判断は必ず処方医師が行うこと**。本ツールは参考値の提示のみ
- デジカル内部APIを使用 → M3 側の変更で動作しなくなる可能性
- M3 利用規約に抵触する使用は利用者責任
- MIT License 通り無保証

## 関連

- [エムスリーデジカル公式](https://digikar.m3.com/) / [デジスマ診療公式](https://digikar.m3.com/digisma)
