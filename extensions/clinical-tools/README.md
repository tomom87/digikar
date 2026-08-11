---
title: Digikar Clinical Tools (Chrome Extension)
manifest_version: 3
version: 0.12.0
last_updated: 2026-08-11
---

# Digikar Clinical Tools

デジカル（M3 DigiKar）と連携する**医師向け診療補助** Chrome 拡張機能。

サイドパネルは **書類作成 / 小児カード / 成人カード** の3タブ構成。

## 機能

### 1. 病名自動付与（書類作成タブ）
当日の**処方薬と検査オーダー**から、まだ付いていない保険病名を提案して一括登録する。

- カルテ画面で「病名チェック」を押すと、当日の保存済みカルテ（`kartes/daily/{YYYYMMDD}`）から
  処方薬（YJコード上7桁）と検体検査（レセ電診療行為コード）を集める
- 適応病名マップと突き合わせ、**既存の未転帰病名でカバー済みの薬剤・検査は除外**
- 残りを**重み付き最小集合被覆（貪欲法）**で解き、「最も少ない病名数で処方・検査を覆う組み合わせ」を提示する。
  同じカバー数なら、その施設の**頻用病名リストで上位の病名**を優先する
- 各行はプルダウンで別候補（同じ薬剤・検査の他の適応病名）に差し替え可能。
  チェックのON/OFF、主病名フラグも行ごとに指定できる
- バッジの意味
  - `頻用N位` … 頻用病名リストでの順位／`圏外` … リストに無い
  - `検査` … その病名が検査をカバーしている
  - `自動推定` … 出典が薬効分類ベース（`cur:0`）か、頻用圏外の病名。**医師確認必須**
- 「選択したN件を一括登録」で `patient_disease_names` に POST。
  発症日は当日、`suspected` / `acute` は false 固定、`in_out_type` は `outpatient`
- 適応マップに載っていない薬剤・検査は「未収載（手動）」として列挙するだけで、勝手に病名を作らない

#### `src/byomei/indicationMap.json` とは
**YJコード上7桁 → その薬剤の適応病名候補**のマッピング（収載 1,184 コード。登場する病名は重複を除いて 271 種）。
値は `{ cur, b: [{ c: レセ電傷病名コード, n: 病名 }] }` の形で、`cur` が出典の確度を表す。

| `cur` | 意味 | UI での扱い |
|---|---|---|
| `1` | 添付文書ベース（`pmda_seed`）。件数 370 | そのまま候補にする |
| `0` | 薬効分類からの推定（`yakkou_class`）。件数 814 | `自動推定` バッジを付けて要確認にする |

同じ内容を TypeScript モジュール（`INDICATION_MAP`）にしたものが `indicationMap.ts` で、
コードが import しているのはこちら（`logic.ts` → `INDICATION_MAP`）。JSON は同じ内容を素のまま持ったもの。
`indicationMap.ts` のヘッダに書かれている通り、これは外部の drug-indication-db からの
**自動生成物（生成日 2026-06-08）**なので、手で書き換えず再生成すること。

検査側は `src/byomei/testIndicationMap.ts` に手動キュレーションで持つ。
レセ電診療行為コードで引き当て、コード未確認の項目だけ検査名の別名照合にフォールバックする（`cur:0`）。
血算・電解質・腎機能・肝酵素などのルーチン項目は「保険病名の濫用」を避けるため**意図的に未収載**。

### 2. 書類作成（書類作成タブ）
「カルテから患者情報を取得」で患者基本情報（氏名・カナ・性別・生年月日・年齢・住所・電話・保険者番号・記号番号）を読み取り、
外部の統合書類作成アプリ（Google Apps Script Webアプリ）へクエリ文字列として渡して別タブで開く。

対応する `docType`: 主治医意見書 / 訪問看護指示書 / 生活習慣病療養計画書（初回）/ 同（継続）。

> `src/App.tsx` の `DOC_CREATOR_URL` は `https://script.google.com/macros/s/REPLACE_ME/exec` という
> プレースホルダになっている。**各自の GAS WebアプリのデプロイURLに置き換えてリビルドする**。
> GASアプリ本体はこのリポジトリに含まれない。

### 3. 小児カード
- **用量計算**: 体重（＋月齢）から常用量を計算。対象はカロナール細粒20% / アスベリン散10% /
  ムコダインDS50% / ミヤBM細粒 / ナウゼリンドライシロップ1% / ホクナリンテープ / クレマスチンDS。
  1行ずつ or 一括でクリップボードにコピーできる。体重5kg未満・50kg超・6か月未満では警告を出す
- **予防接種カード**: 生年月日から定期／任意ワクチンの接種状況を判定（未接種・接種中・推奨・遅れ・完了）。
  五種混合↔四種混合、ロタ5価↔1価の切替、HPVキャッチアップ判定に対応
- **接種歴をカルテのサマリーに保存／読込**: 接種歴を専用ブロックにシリアライズして
  患者サマリーへ書き戻す（`lock_version` による楽観ロック）。テキストを貼り付けての取り込みも可能
- 生年月日はカルテ画面から取得できる

### 4. 成人カード
共通入力（年齢・性別・身長・体重・Cr・SBP・DBP）を1か所に入れると、各セクションのスコアへ自動反映される。
「カルテから取得」でデジカルの患者基本・直近バイタル・直近クレアチニンを埋められる。

- **共通計算**: BMI（判定付き）/ eGFR（日本人向け推算式 `194 × Cr^-1.094 × Age^-0.287`、女性は ×0.739。G1〜G5 のステージ付き）/ Cockcroft-Gault の CrCl / BSA
- **❤ 循環器**: CHA2DS2-VASc、HAS-BLED、アピキサバン・エドキサバンの減量基準、ジゴキシン、
  NYHA分類、ノーリア・スティーブンソン分類、Wells score（PE / DVT）、降圧目標（JSH2019）
- **👴 高齢者・在宅**: CFS、MNA-SF、Barthel Index、Lawton IADL、CAM（せん妄）、PAINAD、
  PPI（終末期予後予測）、ポリファーマシーチェック（簡易）
- **🦠 感染症・呼吸器**: CPAPレセコメ（下記）、A-DROP、qSOFA、CURB-65、CAT、mMRC、抗菌薬腎機能別投与量
- **📋 健診・メンタル**: FIB-4 index、動脈硬化管理目標（動硬予防GL2022）、PHQ-9、GAD-7、AUDIT、K6
- 各スコアは判定と**臨床解釈テキスト**をまとめてコピーでき、そのままカルテに貼れる
- セクションの表示順は**外来／訪問のプリセット別に並べ替え**でき、`chrome.storage.local` に保存される

### 5. CPAPレセコメ（`src/adult/cpapRecept.ts` / `CpapReceptCard.tsx`）
在宅持続陽圧呼吸療法指導管理料2の**摘要欄コメント**を、検査レポートから組み立てる。

- PG / PSG の検査解析レポート本文を貼り付けて「レポートを解析」を押すと、
  検査種別・実施年月日・無呼吸低呼吸指数（RDI/AHI/REI）・ESS・所見行・最低SpO2・レポート上の患者名を抽出する
- 抽出結果から次のコメント項目の値を生成し、**1項目ずつコピー**できる（全項目まとめてのコピーも可）
  - 一連の治療期間における初回の指導管理年月日
  - 直近の無呼吸低呼吸指数（既定は四捨五入した整数）
  - 睡眠ポリグラフィー上の所見
  - 睡眠ポリグラフィー実施年月日
  - 算定日の自覚症状（`ESS (Epworth Sleepiness Scale): n / 24点` の形で生成）
  - 療法の継続が可能であると認める理由（任意。3種の定型文から選んで編集）
- 日付は**和暦／西暦を切替**可能（和暦は令和・平成・昭和の元号跨ぎに対応）
- 抽出できなかった項目は警告として表示され、フォームで手修正できる
- PG（簡易検査）と判定された場合は注意書きを表示し、AHI が30未満なら
  「ただし書き（無呼吸低呼吸指数30以上）に該当しない」と明示して警告する
- レポート上の患者名を抽出できたときはそれも表示する（カルテの患者と一致するか必ず確認すること）
- コメント項目名・区切り記号はデジカル側の選択式コメントの表示に合わせて確認のうえ運用すること

### 6. 外部ツール
- **OpenEvidence**: 医学論文ベースの臨床質問応答エンジンを別タブで開く

## 必要権限

| 権限 | 用途 |
|---|---|
| `activeTab` / `tabs` / `scripting` | デジカル画面に MAIN world でスクリプトを注入し、`/public_api/...` を Cookie 付きで叩く。`tabs` は書類作成・OpenEvidence を別タブで開くのにも使う |
| `sidePanel` | サイドパネルとして開く |
| `storage` | 成人カードのセクション並び順・プリセットの保存（`chrome.storage.local`） |
| `host_permissions: digikar.jp / digikar.co.jp` | 上記スクリプト注入と内部API直叩きのため |

デジカル以外のバックエンドは不要。書類作成機能だけは、別途用意した GAS Webアプリを別タブで開く形で連携する。

## 依存API（デジカル）

| エンドポイント | 用途 |
|---|---|
| `GET /public_api/patients/{pid}` | 患者基本（氏名・カナ・生年月日・性別・住所・保険） |
| `GET /public_api/patients/{pid}/vitals` | 直近バイタル（身長・体重・SBP・DBP） |
| `GET /public_api/patients/{pid}/examination_results` | 直近検査（クレアチニン等） |
| `GET /public_api/patients/{pid}/summary` | サマリー本文取得 |
| `PUT /public_api/patients/{pid}/summary` | サマリー更新（予防接種歴ブロック・楽観ロック） |
| `GET /public_api/patients/{pid}/patient_disease_names` | 既存病名（未転帰／転帰済み）の取得 |
| `POST /public_api/patients/{pid}/patient_disease_names` | 病名の登録 |
| `GET /public_api/patients/{pid}/kartes/daily/{YYYYMMDD}` | 当日の処方薬・検体検査オーダーの取得 |
| `GET /public_api/disease_names/search?keyword=` | 頻用病名リスト（キーワード空）／病名マスタID解決 |

書き込み系は**サマリー更新**と**病名登録**のみ。いずれも画面上で内容を確認・承認してから実行される。

## セットアップ

```bash
npm install
npm run build      # dist/ に出力
```

Chrome の `chrome://extensions/` で:
1. デベロッパーモードをON
2. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` フォルダを選択

## 開発手順

```bash
npm run dev        # Vite dev server
npm run lint       # eslint
```

## ファイル構成

```
clinical-tools/
├── manifest.json
├── package.json
├── vite.config.ts
├── tsconfig*.json
├── public/         アイコン
└── src/
    ├── App.tsx             サイドパネル本体（3タブ：書類作成 / 小児 / 成人）
    ├── digikar.ts          デジカル連携（患者情報・バイタル・検査・サマリー）
    ├── byomei/
    │   ├── ByomeiSection.tsx      病名チェックUI（候補の差し替え・主病名指定・一括登録）
    │   ├── logic.ts               最小集合被覆で病名候補を決める純関数
    │   ├── digikarByomei.ts       病名コンテキスト取得 / 病名POST登録（MAIN world）
    │   ├── indicationMap.ts       YJ7→適応病名（自動生成。コードが import するのはこちら）
    │   ├── indicationMap.json     同内容の素データ
    │   └── testIndicationMap.ts   検査→適応病名（手動キュレーション）
    ├── adult/
    │   ├── AdultCard.tsx          成人カード本体（共通入力・プリセット・並べ替え）
    │   ├── calc.ts                eGFR / Cockcroft-Gault / BMI / BSA 計算
    │   ├── CirculatorySection.tsx 循環器
    │   ├── ElderlySection.tsx     高齢者・在宅
    │   ├── InfectiousSection.tsx  感染症・呼吸器（CPAPカードを内包）
    │   ├── CpapReceptCard.tsx     CPAPレセコメ UI
    │   ├── cpapRecept.ts          レポート解析・コメント生成（純関数）
    │   ├── CheckupMentalSection.tsx 健診・メンタル
    │   ├── types.ts / ui.tsx
    ├── pediatric/
    │   ├── PediatricCard.tsx      小児カード本体
    │   ├── DoseTab.tsx            用量計算タブ
    │   ├── VaccineTab.tsx         ワクチンタブ（サマリーへの読み書き含む）
    │   ├── drugs.ts               小児薬一覧（mg/kg）
    │   ├── vaccines.ts            ワクチン定義・接種状況判定
    │   ├── recommendations.ts     月齢別推奨
    │   └── utils.ts
    ├── main.tsx / popup.html / popup.tsx
    └── background.ts        Service Worker
```

## 拡張ポイント

- **小児薬を追加**: `pediatric/drugs.ts` に `DRUG_IDS` を1つ足し、`DoseLine` を返す計算関数（`calcXxx`）を書いて
  `calcAllDoses` の配列に加える（体重ベース／月齢ベースのどちらでも可）
- **ワクチンスケジュールを変更**: `pediatric/vaccines.ts` と `recommendations.ts` を編集（自治体助成は地域差あり。下記参照）
- **成人セクションを追加**: `adult/` に新規 Section コンポーネント＋ `adult/types.ts` の `SectionId` / `SECTION_LABEL` / `DEFAULT_ORDERS` に追加
  （`AdultCard.tsx` の `migrate()` が既存ユーザーの並び順の末尾に自動で足す）
- **デジカル取得項目を増やす**: `digikar.ts` の `fetchAdultDataFromDigikar` 内で `apiGet('/public_api/patients/{pid}/...')` を追加
- **検査の適応病名を足す**: `byomei/testIndicationMap.ts` に診療行為コードで1行追加（コード未確認なら名称照合側に `cur:0` で置く）
- **書類の種類を増やす**: `App.tsx` の `DocKind` / `DOC_LABEL_BY_KIND` に追加（GAS側の `DOC_TYPES` と一致させる）

## 施設ごとに書き換える箇所

- `src/App.tsx` の `DOC_CREATOR_URL`（`REPLACE_ME` のまま公開しているプレースホルダ）を、各自の GAS WebアプリURLへ
- `pediatric/recommendations.ts` / `pediatric/vaccines.ts` の**自治体助成**は、自治体名を `〇〇区` に伏せたプレースホルダで、
  金額・助成期間も一例。各自の自治体の制度に合わせて書き換えて使うこと
- ワクチン助成情報・成人カードのガイドライン内容は最終確認日つきで表示される
  （`vaccines.ts` の `SUBSIDY_VERIFIED_DATE`、`adult/types.ts` の `ADULT_GL_VERIFIED`）。改定時は日付ごと更新する
- `byomei/testIndicationMap.ts` の診療行為コードは開発元のデジカル実オーダーで確認したもの。導入時は自環境のコードで検証すること

## 非公式

M3 公式の拡張機能ではない。デジカルの内部APIを使用しているため、M3 側の変更で動作しなくなる可能性がある。動作保証なし。

**用量計算の最終判断は必ず処方医が行うこと**。本ツールはあくまで参考値の提示。
**病名登録・レセプトコメントは保険請求に直結する**。提案された病名・生成されたコメントは、
登録／貼り付け前に必ず医師が妥当性を確認すること。
