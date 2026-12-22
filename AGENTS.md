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

## 参照先

- 新しいファイルの置き場所: [`STRUCTURE.md`](./STRUCTURE.md)
- デジカル / デジスマの API とパラメータの辞書: [`docs/csv-schema/dk-parameters.json`](./docs/csv-schema/dk-parameters.json)（拡張を書くときの主参照）
- 各拡張・アプリの機能、権限、依存 API: そのディレクトリの `README.md`

---

## 確認のコマンド

- `extensions/` の `reception` `clinical-tools` `digisma-sync`（React + Vite）: そのディレクトリで `npm install && npm run build`。
  `reception` と `digisma-sync` は `package-lock.json` が `package.json` とずれていて `npm ci` が失敗する
- `npm run lint` は 3 つとも既存のエラーが残っている（2026-12 時点）。変更で件数を増やしていないかを見る
- それ以外の拡張はバニラ JS でビルドもテストもない。`apps/` は Google Apps Script なのでローカルでは動かない
- `scripts/` の入力データ（レセ電ファイルなど）はリポジトリにない。確認には合成データを使う

---

## 守ること

### 1. 患者情報・施設情報・認証情報をコミットしない

公開リポジトリなので、一度 push した値は取り消せません。次のプレースホルダは実際の値に戻さず、それらしい実在値にも置き換えないでください。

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

新しく秘密情報が必要になったら、環境変数か `.env`（`.gitignore` 済み）を使います。コミット前に、差分に実値が入っていないかを確認してください。

### 2. 存在しない機能を書かない

README のバージョン番号・モデル名・API エンドポイント・数値は、コードで確認できたものだけを書きます。
利用者は README を頼りに設定するためです。食い違うときはコードが正です。

### 3. 破壊的な API 呼び出しを増やさない

相手は稼働中の電子カルテなので、デジカル内部 API の利用は読み取り中心に留め、患者削除など元に戻せない操作は追加しません。

デジカル / デジスマへの書き込みは次の5系統です。

| 場所 | 呼び出し | 内容 |
|---|---|---|
| `extensions/reception/src/App.tsx` | `PUT /patient_visits/{id}/labels/` | 受付ラベル（FAX済）の付与 |
| `extensions/clinical-tools/src/byomei/digikarByomei.ts` | `POST /patient_disease_names` | 病名の登録（医師が候補を承認してから） |
| `extensions/clinical-tools/src/digikar.ts` | `PUT /summary` | カルテサマリーの更新 |
| `extensions/digisma-sync/src/App.tsx` | `POST /public_api/patients` | 患者の新規登録（デジスマ予約からの取り込み） |
| `extensions/barcode-reception/content.js` | `POST /public_api/patient_visits` | 受付登録（`MODE: 'api'` のとき。バーコードの読み取りで実行） |

新しい書き込みを追加する場合は、この表に1行足したうえで、
「ユーザーの明示的な確認を経てから実行する」設計を維持してください。

### 4. 医療上の判断をコードに埋め込まない

用量計算・スコア計算・病名候補の提示はすべて参考値で、最終判断は医師が行う前提です。
「自動で確定する」「医師の確認を省略する」方向の変更はしないでください。

---

## 変更したら

- 触った拡張の `README.md`（バージョン・機能・権限・依存 API）を実装に合わせる
- 新しいディレクトリを作ったら、ルートの `README.md` と `STRUCTURE.md` の索引にも1行足す

---

## デジカル固有の知識（ハマりどころ）

- **内部 API は非公開**です。M3 側の変更で予告なく壊れます。エンドポイントは `docs/csv-schema/dk-parameters.json` に記録されていますが、**保証はありません**
- **DOM 依存の自動化**（`lab-order` `barcode-reception` `reception` のバーコード部分）は、ボタン文言や SVG パスに依存しています。壊れやすい箇所なので、変更時はセレクタの根拠をコメントに残してください
- **`DK_*` プレースホルダ**は、デジカルの「文書雛形」機能が xlsx/docx 内の文字列を患者情報で自動置換する仕組みです。数式内の文字列は置換対象外という罠があります（`templates/forms/README.md` 参照）
- **デジスマ診療**（`digikar-smart.jp`）はデジカルと別サービス・別ドメイン・別トークンです。混同しないでください
