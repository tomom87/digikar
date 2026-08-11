# scripts/

診療所の事務作業を自動化するスタンドアロンスクリプト集。
ブラウザ上で動く `extensions/` と違い、手元のPCでコマンドラインから実行する。

## 機能

| ディレクトリ | 内容 | 実行環境 |
|---|---|---|
| [`rezept-check/`](./rezept-check/) | レセプト（診療報酬明細書）の請求前点検、査定・返戻通知の台帳化、EF／レセ電の月次集計 | Python 3（標準ライブラリのみで動作。一部機能で外部パッケージ） |
| [`drug-indication-db/`](./drug-indication-db/) | 医療用医薬品の保険適応病名DBの構築と、静的JSON API・検索UIの生成 | Python 3.10+ |

## 入力データ

- `rezept-check/` … レセ電（RECEIPTC.UKE）、EF／Kファイル、増減点連絡書・突合点検結果連絡書・返戻内訳書など、
  自院のレセコンと審査支払機関から出たファイル
- `drug-indication-db/` … 傷病名マスター、医薬品マスター、PMDA電子添文（いずれも公開マスタ）

**入力データ・生成物はいずれもリポジトリに含まれない。** 各自で用意し、各自の環境でビルド・実行する。
特にレセプト関連のファイルは患者個人情報そのものなので、リポジトリやクラウドストレージに置かないこと。

## 使い方

各ディレクトリの README を参照。

```bash
# レセプト点検（診療年月を指定）
cd scripts/rezept-check && python3 rezept_check.py 202607

# 薬剤適応病名DBのビルド
cd scripts/drug-indication-db && pip install -r requirements.txt
```

## ファイル構成

| パス | 役割 |
|---|---|
| [`rezept-check/`](./rezept-check/) | レセプト点検スクリプト群（Python 6本＋ルール台帳 YAML＋Windows用 .bat 2本） |
| [`drug-indication-db/`](./drug-indication-db/) | 薬剤の保険適応病名DB構築スクリプト群（`src/` 配下）とシードデータ、検索UI |

## 免責

- **出力はすべて参考値であり、最終判断は人が行う。** 点検結果をそのまま請求内容や処方の根拠にしないこと
- 診療報酬制度・保険適応・各種マスタは改定される。ルールとマスタは利用者が自分で更新すること
- 本リポジトリは M3 / エムスリーデジカル株式会社とは無関係の非公式コミュニティプロジェクト
- MIT License 通り無保証
