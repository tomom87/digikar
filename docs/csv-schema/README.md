---
title: Digikar CSV / Parameters Schema
version: 1.7
last_updated: 2026-05-29
---

# Digikar Parameters Reference

デジカル（M3 DigiKar）/ デジスマ（DigiKar Smart）から取得・参照できる項目を集約した辞書JSON のリファレンス。
拡張機能・スクレイパー・分析パイプラインの開発時に参照する。

> ⚠️ **非公式リファレンス**: M3 公式ドキュメントではない。本リポジトリのオーナー個人が実機観測ベースで構築したコミュニティリソース。仕様変更に追従できていない可能性がある。

## ファイル

| ファイル | 内容 |
|---|---|
| `dk-parameters.json` | 全項目を機械可読JSONで集約（このリポの主参照） |
| `dk-parameters.csv` | 旧版 CSV（DK_*51件のみ） |

## 構造（4セクション）

### 1. `dk_template_parameters`（51件）

デジカル「文書雛形」内に文字列として書くと、ダウンロード時に自動置換されるパラメータ。

- **カテゴリ**: 患者基本 / 住所 / 連絡先 / 医療機関 / 医師 / 診療情報 / 作成日 / 保険 / 公費 / バイタル
- **出典**: 施設管理画面 `https://digikar.jp/institution_admin/doc_template` のヘルプ

### 2. `examination_items`（36件）

デジカル「カルテ画面 → 検査結果タブ」に表示される検査項目のマスタ辞書。

- **フィールド**: `name` / `unit` / `base_value_min` / `base_value_max` / `lab_center_item_code` / `master_type` / `lab_id` / `master_id`
- **取得API**: `GET /public_api/patients/{patient_id}/examination_results`
- **拡張ルール**: 新規検査オーダー時、対象患者カルテで上記APIを叩いて `master_id` ユニオンで追記
- **注意**: クリニック全体マスタAPIは404で公開されていない。患者×受診回をループしないと完全集合は得られない。

### 3. `additional_extractable_items.digikar_endpoints`（40件）

デジカル `/public_api/...` の取得実績エンドポイント。各エンドポイントについてエンベロープ・フィールド名を実機観測ベースで列挙。

主要エンドポイント:

| エンドポイント | 用途 |
|---|---|
| `/public_api/patients/{pid}` | 患者属性25フィールド（DK_PATIENT_*の元データ） |
| `/public_api/current_medical_institution/patients?keyword=&limit=&offset=` | 全患者ページング取得 |
| `/public_api/patients/{pid}/summary` | サマリー本文（GET/PUT/POST） |
| `/public_api/patients/{pid}/patient_disease_names` | 傷病名（15フィールド） |
| `/public_api/patients/{pid}/health_insurances` | 保険30+フィールド（DK_*より広い） |
| `/public_api/patients/{pid}/kartes/daily/{yyyymmdd}` | カルテ本体（treatments / SOAP / schemas） |
| `/public_api/patients/{pid}/medication_history` | 投薬履歴 |
| `/public_api/patients/{pid}/allergies` | アレルギー |
| `/public_api/patients/{pid}/side_effects` | 副作用 |
| `/public_api/patients/{pid}/anamneses` | 既往歴 |
| `/public_api/patients/{pid}/vitals` | バイタル |

**認証**: Cookie + `X-XSRF-TOKEN` ヘッダ

### 4. `additional_extractable_items.digisma_endpoints`（8件）

デジスマ `https://api.console.digikar-smart.jp/v1/` のエンドポイント。

| エンドポイント | 用途 |
|---|---|
| `GET /v1/institution/patients?query=` | 患者検索 |
| `POST /v1/institution/visits/search` | Visit検索 |
| `GET /v1/institution/visits/{visit_uuid}` | Visit詳細 |
| `GET /v1/institution/patients/{patient_uuid}/configs` | 患者設定 |

**認証**: `Authorization: Bearer <JWT>`（JWTは `/public_api/tokens/digisma` で発行）

## 自己負担額の取得

患者の自己負担額（円単位）は **`GET https://digikar.jp/api/patient_visits/{visit_id}/rece_accounts/new`** が直接返す。`/public_api/` ではなく `/api/` 配下の内部APIである点に注意。

主要レスポンスフィールド:

| フィールド | 内容 |
|---|---|
| `total_patient_burden_yen` | ★ 患者自己負担金（円） |
| `total_self_pay_yen` | 自費分（円） |
| `carried_over_yen` | 繰越分（円） |
| `total_charge_yen` | 請求額（円） |
| `account.paid_yen` / `adjustment_yen` | 入金額 / 調整金 |
| `account.bills[]` | カルテバージョン別の内訳（`patient_burden_yen` / `self_pay_yen` 個別） |

`visit_id` は受付一覧 `/public_api/current_medical_institution/reception_list` から取得できる。

## 拡張ガイドライン

### 検査項目の追加

1. 対象患者のカルテをデジカルで開く
2. ブラウザのDevToolsコンソールで以下を実行:

```javascript
const m = location.pathname.match(/patients\/(\d+)/);
const pid = m[1];
const r = await fetch(`/public_api/patients/${pid}/examination_results`, { credentials: 'include' });
const d = await r.json();
d.examination_results.flatMap(e => e.examination_result_items).map(it => ({
  name: it.examination_result_master.name.trim(),
  unit: it.examination_result_master.unit,
  base_value_min: it.base_value_min,
  base_value_max: it.base_value_max,
  lab_center_item_code: it.examination_result_master.lab_center_item_code,
  master_type: it.examination_result_master.master_type,
  lab_id: it.examination_result_master.lab_id,
  master_id: it.examination_result_master.id,
}))
```

3. 結果を `dk-parameters.json` の `examination_items` に `master_id` ユニオンで追加

### 新規エンドポイントの追加

実機Network観測 or 拡張機能ソース照合で発見した時点で、`additional_extractable_items.digikar_endpoints[]` に1件追加。

## 履歴

- v1.0 — CSVからJSON化、検査項目13件抽出
- v1.1 — `examination_items` 13件にメタ情報を整備
- v1.2 — 患者2名追加で検査項目36件に拡張
- v1.3 — `additional_extractable_items` を全面拡充（デジカル26API + デジスマ4API）
- v1.4 — `self_pay_amount_extraction` セクション新設
- v1.5 — `/api/patient_visits/{visit_id}/rece_accounts/new` を特定し、円単位の自己負担金フィールド構造を確定

## 注意

- 患者個別の測定値・患者ID・施設識別子は本ドキュメントには含めない（マスタ部分のみ）
- フィールド構造が未確定の項目は、追加観測ができた時点で更新する
- M3 の仕様変更により API のレスポンス形が変わる可能性がある（追従できていない可能性あり）
