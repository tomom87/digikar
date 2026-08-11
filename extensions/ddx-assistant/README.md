# DDx Assistant（鑑別診断アシスタント）

選択したテキストを右クリックでサイドパネルに送り、Gemini API で鑑別診断リスト・
見逃してはいけない疾患・Red Flag・追加問診/検査案を生成する Chrome 拡張機能（MV3）。
送信前にブラウザ内で個人情報（PHI）を検査し、該当時は送信をブロックします。

**デジカルには依存しません。** 任意のページで選択したテキストに対して動作します。

## 機能

- **右クリックから起動** — テキストを選択して右クリック →「Open DDx Assistant」でサイドパネルが開き、
  選択テキストが入力欄に入る（既にパネルが開いていれば即座に差し替わる）
- **PHI ガード（ローカル判定）** — 入力のたびに `modules/phi_guard.js` で走査し、3段階で表示
  - **RED**: 氏名・ID・電話・メール・住所・生年月日らしき日付・「病院＋号室」等を検知 →
    バナーに検知項目を表示し **Analyze ボタンを無効化**。送信直前にも再判定し、RED なら送信を中止
  - **YELLOW**: 病院/クリニック等の施設名、「紹介状」「主治医」「担当医」を検知 → 警告表示（送信は可能）
  - **GREEN**: 検知なし → 送信可能
- **年齢の自動墨消し** — 「72歳」「age: 72」「18ヶ月」等を `[AGE_REDACTED]` に置換し、
  代わりに年齢カテゴリ（`Infant` / `0-5` / `6-17` / `18-39` / `40-64` / `65+`）だけを送信
- **GREEN のときは自動解析** — 右クリックから送られたテキストが GREEN 判定なら、
  ボタンを押さずに解析が始まる（YELLOW / RED は手動クリックが必要）
- **構造化された結果表示** — Common / Likely、⚠️ Must Not Miss、Red Flags、Rationale（根拠・反証・不足情報）、
  Next Steps、Chart Copy Summary の6セクション
- **カルテ記載用要約の自動コピー** — 解析完了時に `chart_copy_summary` をクリップボードへ自動コピー。
  「Copy to Clipboard」ボタンで再コピーも可能
- **APIキー4枠の自動ローテーション** — 1キーあたり1日20回（JST基準で日次リセット）。
  429/503 は5分、その他のエラーは1分のクールダウン、401/403 は当該キーを `disabled` にする。
  オプション画面で各キーの使用状況（Usage n/20・Active / COOLDOWN / DISABLED）を確認できる

## 必要権限

| 権限 | 用途 |
|---|---|
| `sidePanel` | 鑑別診断の入力欄と結果を表示するサイドパネル（`sidepanel.html`） |
| `contextMenus` | 選択テキスト上の右クリックメニュー「Open DDx Assistant」を登録 |
| `storage` | APIキー（`api_keys`）とキー使用状況（`key_usage`）を `chrome.storage.local` に保存 |
| `clipboardWrite` | カルテ記載用要約をクリップボードへ自動コピー |
| `offscreen` | **クリップボード書込専用**のヘッドレス文書。`reasons: [CLIPBOARD]` で作成し、サイドパネルへフォーカスが無い状態でも自動コピーを成立させるため（`document.execCommand('copy')` を使用） |

| ホスト権限 | 用途 |
|---|---|
| `https://generativelanguage.googleapis.com/*` | Gemini API への送信 |

マイク権限は使用しません。`web_accessible_resources` としてアイコン画像（`icons/*.png`）を
全 URL に公開しています。`content_security_policy` は `script-src 'self'` で、外部スクリプトを読み込みません。

## 依存API

**外部 LLM API**

| 項目 | 内容 |
|---|---|
| エンドポイント | `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent` |
| モデル | `gemini-3-flash-preview` |
| 生成設定 | `temperature: 0.2`、`responseMimeType: "application/json"` |
| 送信データ | 墨消し後のテキスト＋年齢カテゴリ＋タスク指示（`contents`）／出力スキーマを定めたシステムプロンプト（`systemInstruction`） |
| 応答 | JSON（`blocked` / `common_likely` / `cannot_miss` / `red_flags` / `next_questions_tests` / `why` / `chart_copy_summary`） |

**APIキーはユーザーが自分で用意し、オプション画面に入力します。** 拡張にキーは同梱されていません。
最大4つまで登録でき、`chrome.storage.local` にのみ保存されます。

**デジカル内部API**: **使用しません。** デジカルへのホスト権限も content script もありません。

**その他の外部API**: ありません（PubMed 等の文献データベースへの直接通信は行いません）。

## セットアップ

### 1. 拡張を読み込む

1. Chrome → `chrome://extensions/` → 右上「デベロッパーモード」をON
2. 「パッケージ化されていない拡張機能を読み込む」をクリック
3. このフォルダ（`extensions/ddx-assistant/`）を選択

### 2. APIキーを設定する

1. 拡張アイコンを右クリック →「オプション」（サイドパネル右上の ⚙ からも開ける）
2. Google AI Studio で取得した APIキーを最大4つまで入力
3. 「Save Settings」をクリック。保存後に各キーの使用状況が表示される

### 3. 使い方

1. 任意のページでテキストを選択 → 右クリック →「Open DDx Assistant」
2. バナーの色を確認する
   - 🟢 GREEN … そのまま自動解析が始まる
   - 🟡 YELLOW … 内容を確認して「Analyze」をクリック
   - 🔴 RED … 表示された検知項目を入力欄から削除するとボタンが有効になる
3. 結果を確認し、必要に応じて Chart Copy Summary をカルテへ貼り付け

## ファイル構成

```
ddx-assistant/
├── manifest.json            MV3マニフェスト（権限・サイドパネル・CSP・ESM service worker）
├── background.js            右クリックメニュー登録、サイドパネル起動、選択テキストの受け渡し、offscreen経由のコピー
├── sidepanel.html           サイドパネルのマークアップとスタイル（6セクションの結果表示枠）
├── sidepanel.js             PHI判定の呼び出し・Gemini API 呼び出し・結果描画・自動コピー
├── options.html             設定画面（APIキー4枠と使用状況の表示枠）
├── options.js               APIキーの保存/復元、キー使用状況（Usage・Active/COOLDOWN/DISABLED）の描画
├── offscreen.html           クリップボード書込用のホスト文書
├── offscreen.js             execCommand によるクリップボード書込
├── modules/phi_guard.js     PHI検出（HARD/SOFT パターン）と年齢の墨消し・カテゴリ化
├── modules/key_rotation.js  APIキーの選択・日次カウント（JST）・クールダウン・無効化
├── DESIGN_SPEC.md           設計仕様書（PHI判定ルールの意図）
├── PRIVACY_POLICY.md        プライバシーポリシー（日英）
├── STORE_LISTING.md         ストア掲載用の説明文
├── icon.png                 アイコン原本
└── icons/                   アイコン（16/48/128）
```

## プライバシー / 注意

- **入力テキスト（カルテ本文の抜粋を含みうる）は外部の LLM API に送信されます。**
  送信先は Google の Gemini API のみで、開発者や第三者のサーバーは経由しません。
- **`modules/phi_guard.js` の実際の挙動**（コードの読み取り結果）
  - `PhiGuard.analyze(text)` は `{ status, redactedText, ageContext, blockReason }` を返す
  - **自動的に置換されるのは年齢だけ** です。`\d{1,3}` ＋ 単位（`歳` / `yo` / `years` / `yrs` /
    `months` / `month` / `mo` / `ヶ月` / `か月`）と `age: 数値` を `[AGE_REDACTED]` に置換し、
    月単位は 12 で割って年齢化したうえでカテゴリ（`Infant` / `0-5` / `6-17` / `18-39` / `40-64` / `65+`）を作る。
    前後の文字が `/` `-` `.` の場合は日付とみなして置換しない
  - **氏名・ID・電話・住所などは置換されません。** 検知した場合は `status = 'RED'` を返し、
    UI 側が Analyze ボタンを無効化して送信そのものを止める設計です（`runAnalysis()` の冒頭でも再判定）
  - HARD（RED）判定のパターン: 「漢字2文字以上＋様/殿/さん/氏」、`Name:` ラベル、
    `MRN` / `ID` / `カルテ` / `診察券` / `患者番号` / `カルテ番号` / `受診番号` ＋数字、`[Patient ID: n]`、
    電話番号、メールアドレス、`住所` / `〒` / `Address` ラベル、和暦・西暦の日付、「〇〇病院（〇〇病棟）n号室」
  - SOFT（YELLOW）判定のパターン: 「〇〇病院 / クリニック / 医院 / 診療所」、「紹介状」「主治医」「担当医」。
    **YELLOW は送信をブロックしません**
  - 正規表現ベースの検出であり、**取りこぼしは起こりえます**。ローマ字氏名、ラベルの無い住所、
    ハイフン無しの電話番号などは検知されません。**送信前に本文を目視確認してください**
- **RED をすり抜けた本文はそのまま送信されます**（年齢以外の墨消しは行われないため）。
  患者を特定しうる記述は、貼り付ける前に手元で削除する運用を推奨します。
- **GREEN 判定のテキストは自動送信されます**（右クリック経由の初回と、パネルが開いた状態での再送時）。
  同梱の `DESIGN_SPEC.md` には "No Auto-Send" と書かれていますが、現行コードは GREEN のとき
  `runAnalysis()` を自動実行します。**コードの挙動が正です。**
- **入力テキスト・解析結果は保存されません。** `chrome.storage.local` に保存されるのは
  APIキーとキー使用状況のみで、履歴機能はありません。
- **クリップボード経由の拡散に注意** — Windows のクリップボード履歴（Win+V）でデバイス間同期を
  有効にしていると、要約が他端末へ同期されます。同期はオフを推奨します。
- 医療情報を入力する場合は、従量課金（Pay-as-you-go）のAPIキー、または Vertex AI の利用を検討してください。
  無料枠は入力がモデル改善に利用されます。

詳細は [PRIVACY_POLICY.md](./PRIVACY_POLICY.md) を参照してください。

## 免責

本ツールは診療補助・参考情報の提示を目的とした**非公式**のオープンソース・ソフトウェアです。
エムスリーデジカル株式会社とは無関係で、公式サポートはありません。

出力は鑑別候補・Red Flag・追加確認事項の**提示のみ**であり、治療方針・用量・転帰の判断は行いません
（システムプロンプトでも治療・用量・処遇の指示を出さないよう制約しています）。
生成AIは実在しない所見や疾患を「もっともらしく」生成することがあります。

**診断および診療上の判断は必ず医師が行ってください。** 本ツールはこれを代替しません。
医療現場での使用は各施設のポリシーに従い、APIキーの管理と契約は利用者の責任となります。

ライセンスはリポジトリルートの MIT License を継承します。
