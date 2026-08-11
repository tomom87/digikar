# Sheetsテンプレート プレースホルダースキーマ

最終更新：2026-05-02

書類作成アプリ（GAS）が `{{key}}` を実値に置換する規約をまとめる。

---

## 1. 共通フィールド（全フォームで使用可能）

### 患者情報
| キー | 例 | 備考 |
|---|---|---|
| `{{patientName}}` | 山田　太郎 | 漢字。スペース区切り |
| `{{patientKana}}` | ヤマダ　タロウ | 全角カナ |
| `{{birthDate}}` | 平成02年01月01日 | 和暦形式 |
| `{{age}}` | 36 | 数値のみ |
| `{{gender}}` | 男 / 女 | |
| `{{patientTel}}` | 080-1234-5678 | |
| `{{patientAddress}}` | 東京都〇〇区... | |
| `{{patientZip}}` | 123-4567 | |
| `{{insurerNo}}` | 12345678 | 保険者番号 |
| `{{insuredNo}}` | 1234-5678 | 被保険者番号 |

### 医療機関・医師
| キー | 既定値（テンプレに記載済） | 備考 |
|---|---|---|
| `{{institutionName}}` | 〇〇内科クリニック | Configで変更可 |
| `{{institutionAddr}}` | 〇〇県〇〇市〇〇町1-2-3 〇〇ビル | |
| `{{institutionTel}}` | 03-0000-0000 | |
| `{{institutionFax}}` | 03-0000-0001 | |
| `{{doctorName}}` | 〇〇　太郎 | Doctorsシートから選択 |

### 日付
| キー | 例 |
|---|---|
| `{{recordDate}}` | 令和08年05月02日 |

---

## 1.5 digikar フィールド対応表

dr-extension（診療補助）の `chrome.scripting.executeScript` で `/public_api/patients/{id}` から取得できる値と、テンプレ反映状況。

| digikar API キー | 共通placeholder | Shujii | VN | Lifestyle初回 | Lifestyle継続 |
|---|---|---|---|---|---|
| `name` | `{{patientName}}` | ✅ | ✅ | ✅ | ✅ |
| `kana_name` | `{{patientKana}}` | ✅ | ✅ | — | — |
| `birthday` | `{{birthDate}}` | ✅ | ✅ | ✅ | ✅ |
| (計算) | `{{age}}` | ✅ | ✅ | ✅ | ✅ |
| `gender.code` | `{{gender}}` | ⚠ R3"男・女"を○で囲む形式（後対応） | — | ✅ | ✅ |
| `phone_number` | `{{patientTel}}` | ✅ | ✅ | — | — |
| `zipcode` | `{{patientZip}}` | ✅ | — | — | — |
| `prefecture+city+address1+2` | `{{patientAddress}}` | ✅ | ✅ | — | — |
| `health_insurances[0].insurer_number` | `{{insurerNo}}` | — (フォームに項目なし) | — | — | — |
| `health_insurances[0].insured_card_*` | `{{insuredNo}}` | — | — | — | — |
| `orca_patient_id` | `{{orcaPatientId}}` | — | — | — | — |
| `id` (デジカル内部) | `{{digikarId}}` | — (内部メタのみ) | — | — | — |

**凡例**：✅ Phase A で反映済 / ⚠ 形式が特殊で要対応 / — そのフォームには項目なし or 不要

`—` のセル：
- 生活習慣病療養計画書（03/04）は患者住所・電話・〒・保険情報の項目自体がない（治療計画書なので不要）
- 主治医意見書には保険者番号・被保険者番号フィールドがない（介護保険申請の別書類で管理）
- `orcaPatientId` `digikarId` はメタデータ用途で書類本文には不要

---

## 2. フォーム別フィールド

### 主治医意見書（02_主治医意見書_2026年4月改定版.xlsx）
**Phase A 完了**：ヘッダ部分（患者情報フル + 医療機関 + 医師氏名 + 記入日）。傷病名・ADL・特別な医療等のフォーム本体は未マッピング。
- 共通フィールド：✅ 氏名・カナ・生年月日・年齢・電話・〒・住所・医療機関フル情報・医師氏名・記入日
- ⚠ 性別 R3 "男・女" は丸囲み式（Phase Cで `{{r_gender_M}}` `{{r_gender_F}}` を ●/○ 切替）
- TODO（次フェーズ）：
  - `{{diag1}}` 〜 `{{diag3}}`（傷病名）
  - `{{adlDisability}}`（J1/J2/A1/A2/B1/B2/C1/C2 ラジオ）→ チェックマーク方式
  - `{{adlDementia}}`（自立/I/IIa/IIb/IIIa/IIIb/IV/M）
  - `{{specialMedical}}`（処置内容のチェック群）
  - その他（Code.gs/AI.gsのスキーマと一致させる）

### 生活習慣病療養計画書 初回（03_様式9）
- 共通：✅ 患者情報、記入日、医師氏名
- TODO：
  - `{{achievementGoal}}` 達成目標
  - `{{behaviorGoal}}` 行動目標
  - `{{weight}}` `{{bmi}}` `{{bpSys}}` `{{bpDia}}` `{{hba1c}}` `{{fpg}}` `{{ldl}}` `{{tg}}` `{{tcho}}` `{{hdl}}`
  - 食事・運動・たばこ・その他の各項目（多数チェックボックス）
  - 採血日 `{{bloodTestDate}}`

### 生活習慣病療養計画書 継続（04_様式9の2）
- 共通：✅ 患者情報、記入日、医師氏名、`{{visitCount}}`（回目）
- TODO：初回と同様のフォーム本体 + `{{achievementStatus}}`（目標の達成状況）

### 訪問看護指示書（05_様式16）
- 共通：✅ 患者カナ・漢字、生年月日、年齢、電話、住所、医療機関フル情報、医師氏名、記入日
- 指示期間：`{{vnFrom}}` `{{vnTo}}` `{{ivFrom}}` `{{ivTo}}`（点滴注射）
- TODO：
  - `{{primaryDiagnosis1}}` 〜 `{{primaryDiagnosis3}}`
  - `{{currentStatus}}` 現在の状況（病状・治療状態）
  - `{{medications}}` 投与中の薬剤
  - 寝たきり度・認知症ランク・要介護度（チェックマーク方式）
  - 装着医療機器のチェック
  - `{{careNotesI}}` `{{rehabContent}}` `{{bedsoreCare}}` `{{deviceManagement}}` `{{otherNotes}}`
  - `{{ivInstructions}}` 在宅患者訪問点滴注射に関する指示
  - `{{emergencyContact}}` `{{absenceResponse}}` `{{specialNotes}}`

---

## 3. チェックボックスの扱い（共通方針）

### 方式：シンボル置換型
各選択肢の前に `{{chk_xxx}}` プレースホルダーを置き、GAS側で：
- 選択された：`☑`（U+2611）
- 選択されない：`☐`（U+2610）

例：寝たきり度
```
{{chk_J1}}J1  {{chk_J2}}J2  {{chk_A1}}A1  ...
```
GASは `{{chk_J1}}` → `☑` または `☐` に置換。

ラジオ（1択）の場合も同じ方式。グループ内でひとつだけ☑にする。

### 既存テンプレへの追加方法
1. 該当セル（例：`W20`="J1"）を編集
2. 値を `{{chk_J1}}J1` に変更
3. GAS側のスキーマに `chk_J1` を追加し、`adlDisability === 'J1'` のとき `☑` を返すロジックを書く

---

## 4. テンプレートの段階的整備プラン

### Phase A（現状 — 完了）
- ヘッダ部分（患者情報・医療機関・日付）のプレースホルダー化
- これで「白紙＋患者ヘッダだけ自動入力されたPDF」を出力可能
- 動作確認用には十分

### Phase B（フォーム本体）
- 各フォームの本体フィールドにプレースホルダーを追加
- `generate_placeholders.py` に `REPLACEMENTS` を追記して再実行
- フィールド名は対応するGASアプリの `index.html` フォーム `name` 属性と一致させる

### Phase C（チェックボックス）
- 全選択肢セルに `{{chk_*}}` を追加
- GAS側で選択値→☑/☐ マッピング辞書を実装

### Phase D（バリデーション）
- 生成PDF と 厚労省原本 の見た目比較
- 列幅・行高・印刷範囲調整
- フォント崩れチェック（Sheets→PDF時の挙動）

---

## 5. ファイル

```
Tools/Templates/
├─ Originals/                       (オーナー提供の原本、不変)
│   ├─ 02_主治医意見書_2026年4月改定版.xlsx
│   ├─ 03_生活習慣病療養計画書_初回_様式9.xlsx
│   ├─ 04_生活習慣病療養計画書_継続_様式9の2.xlsx
│   ├─ 05_訪問看護指示書_様式16.xlsx
│   └─ 08_特別訪問看護指示書_様式18.docx (Word — 別途検討)
├─ WithPlaceholders/                (Phase A 完了版。オーナーがDriveにアップ)
│   └─ (4 xlsxファイル — 共通ヘッダのみ置換済)
├─ generate_placeholders.py         (再生成スクリプト)
├─ inspect_xlsx.py                  (構造調査スクリプト — _Inboxにあり)
└─ SCHEMA.md                        (本書)
```
