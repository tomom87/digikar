---
title: Digikar / Digisma API Endpoints
last_updated: 2026-05-29
---

# Digikar / Digisma API Endpoints

デジカル（M3 DigiKar）とデジスマ診療（DigiKar Smart）の取得実績エンドポイント一覧。

> ⚠️ **非公式・コミュニティ製**: M3 公式ドキュメントではない。仕様変更により動作しなくなる可能性がある。
> 機械可読の本体は [`../csv-schema/dk-parameters.json`](../csv-schema/dk-parameters.json) を参照。

---

## デジカル（M3 DigiKar）

ホスト: `https://digikar.jp` / `https://*.digikar.jp` / `https://digikar.co.jp` / `https://*.digikar.co.jp`

認証: **Cookie**（ログイン済みセッション）＋ `X-XSRF-TOKEN` ヘッダ（cookie `XSRF-TOKEN` から取得）

### 患者基本

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/public_api/patients/{patient_id}` | GET | 患者属性25フィールド（氏名・カナ・生年月日・性別・住所・電話・保険情報など） |
| `/public_api/current_medical_institution/patients?keyword=&limit=&offset=` | GET | 全患者ページング検索（`keyword=` で空欄なら全件、`limit`+`offset` で順次取得） |
| `/public_api/patient_numbers/new` | GET | 新規患者番号採番（次の空き番号を返す） |
| `/public_api/patients` | POST | 患者新規登録（payload: `{ patient: { orca_patient_id, name, kana_name, birthday, gender, ... } }`） |

### サマリー

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/public_api/patients/{pid}/summary` | GET | サマリー本文と `lock_version` を取得（楽観ロック必須） |
| `/public_api/patients/{pid}/summary` | PUT | サマリー更新（要 `lock_version`） |
| `/public_api/patients/{pid}/summary` | POST | サマリー新規作成 |

### 診療情報

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/public_api/patients/{pid}/patient_disease_names` | GET | 傷病名（15フィールド・未転帰/転帰別） |
| `/public_api/patients/{pid}/health_insurances` | GET | 保険30+フィールド（公費含む） |
| `/public_api/patients/{pid}/kartes/daily/{yyyymmdd}` | GET | カルテ本体（treatments / SOAP / schemas） |
| `/public_api/patients/{pid}/medication_history` | GET | 投薬履歴 |
| `/public_api/patients/{pid}/allergies` | GET | アレルギー |
| `/public_api/patients/{pid}/side_effects` | GET | 副作用 |
| `/public_api/patients/{pid}/anamneses` | GET | 既往歴 |
| `/public_api/patients/{pid}/vitals` | GET | バイタル12フィールド（身長・体重・BMI・SBP・DBP・脈拍・体温・SpO2・腹囲・頭囲・胸囲） |
| `/public_api/patients/{pid}/examination_results` | GET | 検査結果（`examination_result_master.id` でマスタ参照） |

### 会計

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/api/patient_visits/{visit_id}/rece_accounts/new` | GET | 患者自己負担金を直接取得（★`/api/` 配下の内部API） |
| `/public_api/current_medical_institution/reception_list?yyyymmdd=YYYYMMDD&show_reservations=true` | GET | その日の受付一覧（visit_id 解決用） |

`/api/patient_visits/{visit_id}/rece_accounts/new` の主要レスポンス:

| フィールド | 内容 |
|---|---|
| `total_patient_burden_yen` | ★ 患者自己負担金（円） |
| `total_self_pay_yen` | 自費分（円） |
| `carried_over_yen` | 繰越分（円） |
| `total_charge_yen` | 請求額（円） |
| `account.bills[]` | カルテバージョン別の内訳 |

### サンプルコード（DevToolsコンソール）

```javascript
// 患者一覧
const xsrf = decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)[1]);
const r = await fetch('/public_api/current_medical_institution/patients?keyword=&limit=10', {
  credentials: 'include',
  headers: { 'X-XSRF-TOKEN': xsrf, 'Accept': 'application/json' }
});
console.log(await r.json());
```

---

## デジスマ診療（DigiKar Smart）

ホスト: `https://api.console.digikar-smart.jp`

認証: **`Authorization: Bearer <JWT>`**（JWTは `GET https://digikar.jp/public_api/tokens/digisma` で発行）

### エンドポイント

| エンドポイント | メソッド | 説明 |
|---|---|---|
| `/v1/institution/patients?query=` | GET | デジスマ側の患者検索 |
| `/v1/institution/visits/search` | POST | Visit検索 |
| `/v1/institution/visits/{visit_uuid}` | GET | Visit詳細 |
| `/v1/institution/patients/{patient_uuid}/configs` | GET | 患者設定 |

### サンプルコード

```javascript
// 1. デジスマ用JWTをデジカル側で発行
const xsrf = decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)[1]);
const tokenRes = await fetch('/public_api/tokens/digisma', {
  credentials: 'include',
  headers: { 'X-XSRF-TOKEN': xsrf, 'Accept': 'application/json' }
});
const { token } = await tokenRes.json();

// 2. デジスマAPI呼び出し
const r = await fetch('https://api.console.digikar-smart.jp/v1/institution/patients?query=test', {
  headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' }
});
console.log(await r.json());
```

---

## 関連リソース

- 完全な辞書: [`../csv-schema/dk-parameters.json`](../csv-schema/dk-parameters.json)
- 文書雛形パラメータ: [`../csv-schema/README.md`](../csv-schema/README.md)
- 拡張機能の実装例:
  - [`../../extensions/reception/`](../../extensions/reception/) — 受付ラベル印字＋バーコード受付
  - [`../../extensions/clinical-tools/`](../../extensions/clinical-tools/) — 小児・成人の用量計算（`/patients/{pid}/vitals` と `/examination_results` を使用）
