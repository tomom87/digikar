---
title: Privacy Policy — digikar Chrome Extensions (Chrome Web Store 提出3拡張)
last_updated: 2026-08-11
applies_to:
  - Digikar Reception (extensions/reception/)
  - Digikar Clinical Tools (extensions/clinical-tools/)
  - デジカル向け小児科診療サポート (extensions/pediatric/)
not_covered:
  - extensions/ai-scribe/
  - extensions/ai-scribe-standalone/
  - extensions/ai-summary/
  - extensions/ddx-assistant/
  - extensions/digisma-sync/
  - extensions/drug-safety/
  - extensions/lab-order/
  - extensions/barcode-reception/
  - extensions/patient-list-export/
---

# Privacy Policy

このページは [digikar](https://github.com/tomom87/digikar) プロジェクトのうち、
**Chrome Web Store に提出している上記3拡張**（受付補助・診療補助・小児用量カード）のプライバシーポリシーです。

本プロジェクトは **コミュニティ運営のオープンソースプロジェクト** であり、特定の企業・医療機関に属しません。本ポリシーは GitHub 上で公開・履歴管理されており、誰でも改善提案ができます。

> ⚠️ **本ポリシーの適用範囲は上記3拡張に限られます。**
> リポジトリにはこの他にも拡張機能が含まれており、**それらは外部AI APIへの送信やローカルファイル書き出しを行うものがあります**
> （例: `ai-scribe` / `ai-summary` / `ddx-assistant` は音声やカルテ本文を LLM に送信、
> `patient-list-export` は患者リストをローカルCSVに書き出し、`digisma-sync` は外部バックエンドへ送信）。
> これらは Chrome Web Store には提出しておらず、**各拡張の README に記載された挙動が正**です。
> 導入前に必ず該当 README の「依存API」「プライバシー / 注意」節を読んでください。

---

## 1. 取得する情報

本プロジェクトの各 Chrome 拡張機能（以下「本ツール」）は、ユーザー（医療従事者）の明示的な操作（ボタン押下等）があった時のみ、デジカル（M3 DigiKar）の内部APIから以下の情報を取得します。

- 患者の氏名
- 患者のカナ氏名
- 患者の生年月日 / 年齢 / 性別
- 患者の直近バイタル（身長・体重・BMI・血圧）（一部の拡張のみ）
- 患者の直近検査値（クレアチニン等）（一部の拡張のみ）

各拡張機能の具体的な取得項目は、各拡張機能の `manifest.json` の `host_permissions` および各拡張機能の README を参照してください。

## 2. 情報の利用目的

取得した情報は、各拡張機能のサイドパネル / ポップアップ内に表示される計算・ラベル印字等のために、ユーザーの Chrome 内のみで使用します。

## 3. 情報の保存

- **取得した患者情報は、サイドパネル / ポップアップを閉じた時点で破棄**されます
- 永続的なストレージ（IndexedDB / localStorage / chrome.storage 等）への保存は行いません
- 一部の拡張機能では、ユーザーがカスタマイズした設定（薬剤定義・ラベルレイアウト等）を `chrome.storage.sync` に保存しますが、**これには患者情報は一切含まれません**

## 4. 第三者提供 / 外部送信

本ポリシー対象の3拡張は、アナリティクス（Google Analytics 等）・トラッキング・広告配信をいずれも行いません。

外部送信については、対象拡張ごとに以下のとおりです。**いずれもユーザーの明示的な操作があった時のみ**です。

| 拡張 | 外部送信 |
|---|---|
| デジカル向け小児科診療サポート | なし（デジカル内部API以外への通信なし） |
| Digikar Reception | 予約管理バックエンド（利用者が自分で用意するもの）へスタッフ認証を問い合わせます。バックエンド URL / キーは利用者が `.env` で設定します |
| Digikar Clinical Tools | 書類作成機能を使うと、利用者自身がデプロイした Google Apps Script アプリへ患者情報を渡します。OpenEvidence 等へはリンクを開くだけで、患者情報の自動送信はしません |

対象3拡張は、**外部の生成AIサービスへ患者情報を送信しません**。
（リポジトリ内の他の拡張には送信するものがあります。冒頭の適用範囲の注意書きを参照してください。）

## 5. デジカル API への通信

本ツールはユーザーのブラウザのセッション Cookie を使い、デジカルの内部API（`/public_api/...`）を呼び出します。この通信はユーザー自身がデジカルにログインしている前提のもので、本ツールが新たな認証情報を取得・保存することはありません。

## 6. ソースコード

本ツールはオープンソース（MIT License）として公開されており、ソースコードは以下で確認できます。挙動に不審な点があれば、誰でもコードを検査・指摘・修正提案できます。

- リポジトリ: https://github.com/tomom87/digikar
- 各拡張機能: https://github.com/tomom87/digikar/tree/main/extensions/

## 7. 第三者貢献

本プロジェクトはコミュニティで開発されています。Pull Request を通じて第三者がコード変更を提案・反映する可能性があります。すべての変更履歴は GitHub 上で追跡可能で、本ポリシーに反する変更は受け入れられません。

## 8. ポリシー変更

本ポリシーが変更された場合、GitHub 上のコミット履歴に記録されます。実質的な変更があった場合は、各 Chrome 拡張のバージョンを上げて Chrome Web Store のリリースノートで告知します。

## 9. お問い合わせ

本ポリシーや本ツールに関するお問い合わせは、GitHub Issues 経由でお願いします。

- https://github.com/tomom87/digikar/issues

緊急の場合は、Chrome Web Store の各拡張機能ページに記載されているサポートメールにご連絡ください。
