# AGENTS.md

このファイルは **AI コーディングエージェント向けの入口**です（[agents.md](https://agents.md/) 準拠）。
人間向けの案内は [README.md](./README.md)、新規ファイルの配置ルールは [STRUCTURE.md](./STRUCTURE.md) にあります。

---

## このリポジトリは何か

デジカル（**M3 DigiKar** / エムスリーデジカル）という日本の電子カルテ SaaS 向けの、**非公式**ツール集です。
M3 公式のプロダクトではありません。デジカルの内部 Web API と DOM を利用して、
外来クリニックの日常業務（受付・診療補助・書類作成・レセプト点検・在庫管理）を自動化します。

MIT License。**公開リポジトリ**です。

---

## まず読む順番

1. この `AGENTS.md`
2. [`STRUCTURE.md`](./STRUCTURE.md) — 「新しい成果物をどこに置くか」の判定ルール
3. [`docs/csv-schema/dk-parameters.json`](./docs/csv-schema/dk-parameters.json) — **デジカル/デジスマ API とパラメータの機械可読辞書。拡張を書くときの主参照**
4. 触る対象ディレクトリの `README.md`
   - `extensions/` 配下 … **機能 / 必要権限 / 依存API / セットアップ / ファイル構成 / 免責**（`pediatric` のみ旧フォーマット）
   - `apps/` `scripts/` 配下 … `STRUCTURE.md` §2-A / §2-B の形式

---

## リポジトリの地図

```
digikar/
├── extensions/    Chrome 拡張 12件（デジカル画面上で動く）
├── apps/          Chrome 拡張以外のアプリ（Google Apps Script 等）
├── scripts/       単発実行の CLI スクリプト（Python）
├── templates/     文書雛形・スニペット（静的データ、コードではない）
└── docs/          API リファレンス（読むだけ）
```

### `extensions/` — ビルドの要否で2系統

| 系統 | 対象 | ビルド |
|---|---|---|
| React + TypeScript + Vite | `reception` `clinical-tools` `digisma-sync` | `npm install && npm run build` → `dist/` を Chrome に読み込む |
| バニラ JS（Manifest V3） | 上記以外すべて | ビルド不要。ディレクトリをそのまま Chrome に読み込む |

### `apps/` — 実行環境が Chrome ではないもの

- `gas-documents/` … Google Apps Script の Webアプリ群。`.gs` はサーバサイド、`index.html` はフロント。ローカルでは実行できない（GAS へのデプロイが必要）
- `inventory/` … 同上 + 単一 HTML のフロントエンド

### `scripts/` — Python CLI

入力データ（レセ電ファイル・添付文書ダンプ等）は**リポジトリに含まれていません**。
テストを書く場合は合成データを使ってください。実データを追加しないこと。

---

## 絶対に守ること

### 1. 患者情報・施設情報・認証情報をコミットしない

このリポジトリは**公開**されています。すでにあるプレースホルダは**そのまま維持**してください。

| プレースホルダ | 元は何か |
|---|---|
| `〇〇内科クリニック` `〇〇` `△△` `□□` | 施設名・医師名 |
| `患者A` 〜 `患者R`（一部欠番） | 患者氏名 |
| `カルテ###` | カルテ番号 |
| `YOUR-PROJECT-REF` | Supabase プロジェクト参照 |
| `YOUR_SUPABASE_ANON_KEY` `YOUR_EXTENSION_ID` | 各種 ID / 鍵 |
| `REPLACE_ME` | GAS デプロイ URL |
| `C:\path\to\digikar\...` `/path/to/digikar/...` `G:\<共有ドライブ>\...` | ローカル絶対パス |
| `03-0000-0000` | 電話番号 |
| `0`（`FAX_LABEL_ID` / `orca_doctor_id` / `specialty_id`） | デジカルの施設ごとに発番される ID |
| `city.example.lg.jp` | 自治体の助成ページ URL |

**やってはいけないこと**: これらを「実際の値に戻す」「サンプルとしてそれらしい実在値を入れる」。
新しく秘密情報が必要になったら、**環境変数か `.env`（`.gitignore` 済み）経由**にしてください。

### 2. 存在しない機能を書かない

各 README は**実コードを読んで書かれています**。ドキュメントを更新するときも、
コードで確認できないバージョン番号・モデル名・API エンドポイント・数値を**推測で書かないでください**。
コードとドキュメントが食い違っている場合、**コードが正**です。

### 3. 破壊的な API 呼び出しを増やさない

デジカル内部 API の利用は**読み取り中心**に留めています。
**患者削除など不可逆な操作を追加しないでください。**

現状で書き込みを行うのは以下の4系統のみで、いずれもユーザーが画面上で内容を確認してから実行する設計です。

| 場所 | 呼び出し | 内容 |
|---|---|---|
| `extensions/reception/src/App.tsx` | `PUT /patient_visits/{id}/labels/` | 受付ラベル（FAX済）の付与 |
| `extensions/clinical-tools/src/byomei/digikarByomei.ts` | `POST /patient_disease_names` | 病名の登録（医師が候補を承認してから） |
| `extensions/clinical-tools/src/digikar.ts` | `PUT /summary` | カルテサマリーの更新 |
| `extensions/digisma-sync/src/App.tsx` | `POST /public_api/patients` | 患者の新規登録（デジスマ予約からの取り込み） |

新しい書き込みを追加する場合は、この表に1行足したうえで、
「ユーザーの明示的な確認を経てから実行する」設計を維持してください。

### 4. 医療上の判断をコードに埋め込まない

用量計算・スコア計算・病名候補の提示はすべて**参考値の提示**であり、最終判断は医師が行う前提です。
「自動で確定する」「医師の確認を省略する」方向の変更はしないでください。

---

## 変更するときの手順

1. [`STRUCTURE.md`](./STRUCTURE.md) の判定表で配置先を決める
2. 対象ディレクトリの `README.md` を読む
3. 実装する
4. React+Vite 拡張を触ったら `npm run build` が通ることを確認する
5. その拡張の `README.md` を実装に合わせて更新する（バージョン・機能・権限・依存API）
6. 新しいディレクトリを作った場合は `README.md`（ルート）と `STRUCTURE.md` の索引にも1行追加する
7. コミット前に、上の「絶対に守ること 1.」のプレースホルダが実値に戻っていないか grep で確認する

---

## デジカル固有の知識（ハマりどころ）

- **内部 API は非公開**です。M3 側の変更で予告なく壊れます。エンドポイントは `docs/csv-schema/dk-parameters.json` に記録されていますが、**保証はありません**
- **DOM 依存の自動化**（`lab-order` `barcode-reception` `reception` のバーコード部分）は、ボタン文言や SVG パスに依存しています。壊れやすい箇所なので、変更時はセレクタの根拠をコメントに残してください
- **`DK_*` プレースホルダ**は、デジカルの「文書雛形」機能が xlsx/docx 内の文字列を患者情報で自動置換する仕組みです。数式内の文字列は置換対象外という罠があります（`templates/forms/README.md` 参照）
- **デジスマ診療**（`digikar-smart.jp`）はデジカルと別サービス・別ドメイン・別トークンです。混同しないでください

---

## 用語

| 用語 | 意味 |
|---|---|
| デジカル / DigiKar | M3 の電子カルテ SaaS |
| デジスマ / Digisma | 同じく M3 の患者向け予約・決済サービス |
| レセプト / レセ電 | 診療報酬明細書 / その電子データ（`RECEIPTC.UKE`） |
| EF ファイル | 出来高換算した診療行為明細データ |
| 査定 / 返戻 | 審査支払機関によるレセプトの減点 / 差し戻し |
| 算定 | 診療報酬の請求項目を立てること |
| SOAP | カルテ記載形式（Subjective / Objective / Assessment / Plan） |
| PHI | Protected Health Information（患者個人の医療情報） |
