---
title: Repository Structure & Placement Rules
audience: AI agents (Claude / Cursor / Copilot) + human contributors
last_updated: 2026-05-29
---

# Repository Structure & Placement Rules

このドキュメントは「**新しい成果物をどこに置くか**」の意思決定を機械的にできるようにするための分類ルール。
AI エージェント（Claude / Cursor / Copilot 等）も人間も、このルールに従って配置すること。

---

## 1. トップ階層の分類

```
digikar/
├── extensions/       Chrome 拡張機能（ブラウザ上で動くアクティブなコード）
├── templates/        ファイル雛形（人間がコピペ or デジカルにアップロードする静的データ）
└── docs/             リファレンス・仕様書（コードを書かずに参照するだけのもの）
```

**判定基準**:

| 質問 | YES | NO |
|---|---|---|
| ブラウザでJSが動いて何かをする？ | → `extensions/` | 次へ |
| デジカル管理画面にアップロードするファイル？ or 人間がコピペするスニペット？ | → `templates/` | 次へ |
| 読むだけのドキュメント（仕様書・APIリスト）？ | → `docs/` | 配置検討（下記） |

---

## 2. `extensions/` の配置ルール

```
extensions/
├── reception/        受付スタッフ向けの拡張（ラベル印字・バーコード受付など）
├── clinical-tools/   医師向けの診療補助（用量計算・ワクチン推奨など）
└── <新規>/           上記2つに収まらない独立した拡張機能
```

**判定基準**:

- **受付スタッフが使う機能** → `extensions/reception/` に追加（例: 予約管理・自動受付・ラベル印字）
- **医師が診察中に使う機能** → `extensions/clinical-tools/` に追加（例: 計算ツール・ガイドライン参照）
- **どちらでもない独立した拡張** → `extensions/<新規名>/` に新規ディレクトリ
  - 例: `extensions/pediatric/` のように単機能・別ターゲットなら独立 OK
  - **新規ディレクトリ作成時の必須ファイル**:
    - `manifest.json` — Chrome 拡張マニフェスト（名前は `Digikar <Purpose>` 形式）
    - `README.md` — 機能・権限・依存API・セットアップ手順
    - `LICENSE` 言及（ルートの MIT を継承）

**拡張機能内部の標準構造**:
```
extensions/<name>/
├── manifest.json     name は "Digikar XXX"。"<施設名> XXX" は禁止
├── package.json      name は "digikar-<kebab>"
├── README.md         AI可読フォーマット（## 機能 / ## 必要権限 / ## 依存API / ## セットアップ）
├── public/           アイコン・静的アセット
└── src/              TypeScript / React ソース
```

ビルド不要のバニラJS拡張は `package.json` / `src/` の代わりにルート直下に `manifest.json` + `*.js` を置く形でも可。

---

## 3. `templates/` の配置ルール

```
templates/
├── snippet-template.csv     人間が手でコピペするテキスト定型句
├── template-master.csv      雛形メタデータ
├── inventory.md             雛形棚卸し
└── forms/                   デジカルにアップロードする xlsx / docx
```

**判定基準**:

- **テキスト形式の定型句**（紹介状本文・療養目標・診断書文言など、人間が手でコピペ）
  → `templates/snippet-template.csv` の形式で同ファイルに追記
- **デジカルの「文書雛形」にアップロードする xlsx / docx**（`DK_*` で自動置換される）
  → `templates/forms/<目的別名>.{xlsx,docx}` に配置
  - ファイル名は英語ケバブケース推奨（`health-checkup.xlsx`, `referral-letter.docx` など）
  - 各ファイルは `templates/forms/README.md` に1セクション追記
- **PDF / 画像** → 原則として置かない。テキスト or アップロード雛形のどちらかに再構成

**`templates/forms/` 配置時の必須サニタイズ**:

xlsx / docx は**見えない場所にメタデータがある**。配置前に必ず:

```powershell
# xlsx を zip として展開
$tmp = "$env:TEMP\xlsx_scan"
Expand-Archive -Path 'your-file.xlsx' -DestinationPath $tmp

# core.xml の作成者・最終更新者をチェック
Get-Content "$tmp\docProps\core.xml" | Select-String -Pattern 'creator|lastModifiedBy'

# 置換（generic 値に）
$core = "$tmp\docProps\core.xml"
$txt = Get-Content $core -Raw -Encoding UTF8
$txt = $txt -replace '<dc:creator>[^<]*</dc:creator>', '<dc:creator>digikar contributors</dc:creator>'
$txt = $txt -replace '<cp:lastModifiedBy>[^<]*</cp:lastModifiedBy>', '<cp:lastModifiedBy>digikar contributors</cp:lastModifiedBy>'
Set-Content -Path $core -Value $txt -Encoding UTF8 -NoNewline

# 再zip
Compress-Archive -Path "$tmp\*" -DestinationPath 'your-file-clean.xlsx'
```

その他チェック:
- セル本体に実患者名・実施設名・実医師名がないか
- `printerSettings*.bin` にクリニック固有のプリンタ名が無いか
- 印影画像 / 施設ロゴ画像が `xl/media/` に埋め込まれていないか

---

## 4. `docs/` の配置ルール

```
docs/
├── README.md         docs/ 全体の案内
├── api/              API エンドポイント一覧 (Markdown、人間可読)
└── csv-schema/       機械可読 JSON スキーマ辞書
```

**判定基準**:

- **デジカル / デジスマ API の新エンドポイント発見** → `docs/csv-schema/dk-parameters.json` の `additional_extractable_items.digikar_endpoints[]` に1件追加 + `docs/api/README.md` の表に1行追加
- **`DK_*` パラメータの新発見** → `docs/csv-schema/dk-parameters.json` の `dk_template_parameters` に追加
- **検査項目マスタの新発見** → `docs/csv-schema/dk-parameters.json` の `examination_items` に追加
- **使い方ガイド・チュートリアル** → `docs/<topic>.md` を新規作成

**`docs/csv-schema/dk-parameters.json` の更新ルール**:

サンプルレスポンスを載せるときは:
- `patient_id` は `0` に置換
- 個人氏名・住所・電話・保険番号は完全削除
- `visit_id` / カルテIDも `0` または `<example>` に
- 数値は丸い値（100, 200 など）に

---

## 5. 配置が決まらない場合

迷ったら以下の順で判断:

1. **既存サブディレクトリの README を読む** — その分類の意図が書かれている
2. **似ているファイルを探す** — `git ls-files | grep <類似名>` で類似配置を確認
3. **トップ3カテゴリのどれにも該当しない** → ルート直下に `<topic>/` を新設し、本ドキュメント (`STRUCTURE.md`) と [`README.md`](./README.md) にも分類を追加

**禁止配置**:

- ルート直下にコード（`*.ts`, `*.tsx`, `*.js`）を置かない
- ルート直下に xlsx / docx を置かない（`templates/forms/` 配下に）
- `node_modules/` `dist/` `*.zip` をコミットしない（`.gitignore` 済み）

---

## 6. AI エージェント向けクイックリファレンス

「○○を追加して」と言われたときの判断:

| 入力 | 配置先 |
|---|---|
| 「Chrome 拡張で○○する機能を追加」 | `extensions/<該当>/src/<新規Component>.tsx` |
| 「○○計算ツールを追加」 | `extensions/clinical-tools/src/adult/<NewSection>.tsx` or `pediatric/<NewTab>.tsx` |
| 「○○病の薬剤を追加」 | `extensions/clinical-tools/src/pediatric/drugs.ts` or `adult/<関連Section>.tsx` |
| 「紹介状の定型文を追加」 | `templates/snippet-template.csv` に1行追記 |
| 「健診様式の Excel 雛形を追加」 | `templates/forms/<目的>.xlsx` + サニタイズ + README.md セクション追記 |
| 「新しい API エンドポイントを記録」 | `docs/csv-schema/dk-parameters.json` の `digikar_endpoints[]` 追加 + `docs/api/README.md` 表に1行 |
| 「セットアップ手順を書く」 | 該当 `extensions/<name>/README.md` の `## セットアップ` セクション |

---

## 7. 改訂方法

このドキュメント自体も追記OK。新規カテゴリを足したり、判定ルールを更新した場合は本ファイルを更新し、`last_updated` を変更すること。
