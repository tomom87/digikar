# Digikar Lab Order（検査オーダー自動化）

デジカル（M3 DigiKar）のカルテ画面で、ホットキー1発で「保存 → 検査依頼 → 検査依頼送信 → ステータス『検査中』」までを自動実行する Chrome 拡張機能。
content script のみのバニラJS実装で、ビルド不要・宣言権限ゼロ・サービスワーカー無し。Stream Deck 等からホットキーを送るだけで完結します。

## 機能

- **実行（Ctrl+Shift+F9）**: 以下を順に自動実行
  1. 下部ツールバーの保存ボタンをクリック
  2. 保存時の警告モーダル（`.digikar-ui-modal-flag`）が出たら、モーダル内の「保存」で確定して続行（中断しない）
  3. 検査依頼ボタンをクリックして依頼欄を展開
  4. 展開後に現れる送信ボタン（既定は `ファルコ` + `検査依頼送信` を含むもの）をクリック
  5. 確認ダイアログ（本文に「依頼送信しますか」）の「送信」を、本文が消えるまで最大15回クリック
  6. 右下「→」ボタン → ステータス選択（`input[type=radio][value=TESTING]`）→「決定」をポップアップが消えるまでクリック
- **診断（Ctrl+Shift+F8）**: 保存 → 警告確定 → 検査依頼の展開 → 送信ボタンの検出可否までを確認し、検出した要素を赤枠でハイライトして結果をトースト表示する。**送信・ステータス変更は行わない**
- 進行状況・失敗理由は画面右上のトーストに表示（成功=緑、警告=橙、失敗=赤）
- 動作するのは URL パスが `/karte/` または `/patients/` を含む画面のみ（誤爆防止）
- 実行中の多重起動を抑止（`running` フラグ）
- デジカルのボタンは通常の `click` イベントに反応しないため、pointerdown/mousedown/pointerup/mouseup/click を連続発火する `realClick()` で操作する

## 必要権限

`manifest.json` に `permissions` / `host_permissions` の宣言は**一切ありません**。動作に必要なのは content script の注入先指定のみです。

| 宣言 | 値 | 理由 |
|---|---|---|
| `permissions` | （なし） | 画面上の DOM 操作だけで完結し、Chrome API を使わないため |
| `host_permissions` | （なし） | 拡張ページからのクロスオリジン通信を行わないため |
| `content_scripts.matches` | `https://digikar.jp/*`, `https://*.digikar.jp/*`, `https://digikar.co.jp/*`, `https://*.digikar.co.jp/*` | デジカルのカルテ画面にホットキーリスナーを読み込むため |
| `content_scripts.run_at` | `document_idle` | ツールバー描画後に読み込むため |

## 依存API

**デジカルの内部APIは呼びません。** 画面の DOM 構造・ボタンの表記に依存します（＝UI変更に弱い）。

| 依存箇所 | 特定方法 | 既定値（`CFG`） |
|---|---|---|
| 保存ボタン | SVG `path` の `d` 属性の先頭一致 | `savePath` |
| 検査依頼ボタン | SVG パス一致。外れた場合は「保存ボタンと同じ行の、すぐ左にある文字なしアイコンボタン」で代替特定 | `orderPath` |
| ステータス変更「→」ボタン | SVG パスの先頭一致 | `arrowPath` |
| 検査依頼送信ボタン | テキスト（`textContent` / `aria-label` / `title` / `value`）に全語を含むもの | `sendLabels: ['ファルコ', '検査依頼送信']` |
| 送信確認ダイアログ | 本文に `依頼送信しますか` を含むか／確定ボタンはテキスト完全一致 | `sendDialogText` / `sendConfirmText: '送信'` |
| 保存時の警告モーダル | セレクタ + モーダル内のテキスト完全一致 | `warnModalSel: '.digikar-ui-modal-flag'` / `warnConfirmText: '保存'` |
| ステータス選択 | ラジオの `value` / ポップアップ本文 / 確定ボタンのテキスト | `statusRadioValue: 'TESTING'` / `statusPopupText: '次のステータス'` / `statusConfirmText: '決定'` |

送信先の検査センターが異なる場合は `sendLabels` を実際の送信ボタンの表記に合わせて変更してください。

## セットアップ

ビルド不要です。

1. Chrome で `chrome://extensions/` を開き、右上の「デベロッパーモード」をON
2. 「パッケージ化されていない拡張機能を読み込む」をクリック
3. このフォルダ（`extensions/lab-order/`）を選択
4. デジカルのカルテ画面を開き、右上に「検査オーダー: 有効（Ctrl+Shift+F8=診断 / Ctrl+Shift+F9=実行）」のトーストが出れば読み込み完了

**更新時は「`chrome://extensions` で拡張を再読み込み」と「カルテ画面のリロード」の両方**が必要です（片方だけでは旧版の content script が動き続けます）。

Stream Deck 等から使う場合は、任意のキーに「ホットキー」アクションで `Ctrl+Shift+F9` を割り当てます。

### 調整

`content.js` 冒頭の `CFG` を編集します。

| キー | 既定値 | 説明 |
|---|---|---|
| `realKey` / `diagKey` | `Ctrl+Shift+F9` / `Ctrl+Shift+F8` | ホットキー |
| `savePath` / `orderPath` / `arrowPath` | （SVGパス文字列） | デジカルがアイコンを変えたら更新する |
| `sendLabels` / `sendConfirmText` / `warnConfirmText` / `statusConfirmText` | 上表参照 | テキスト照合の文言 |
| `statusRadioValue` | `TESTING` | 変更先ステータス |
| `saveSettleMs` | `900` | 保存確定までの待ち時間(ms) |
| `confirmSettleMs` | `350` | 確認ボタン押下後の再確認間隔(ms) |
| `waitButtonMs` | `8000` | ボタン／ダイアログ出現の待ち上限(ms) |
| `pollMs` | `200` | ポーリング間隔(ms) |
| `pathPattern` | `/\/(karte\|patients)\//` | 動作対象パス |

## ファイル構成

```
lab-order/
├── manifest.json          MV3 マニフェスト（content script のみ、権限宣言なし）
├── content.js             本体。CFG 設定・要素特定・realClick・実行/診断フロー・ホットキー登録
└── README_セットアップ.md   導入・調整メモ（実機での動作確認手順）
```

## 免責

- M3 / エムスリーデジカル株式会社とは無関係な**非公式**ツール。公式サポートはありません。
- デジカルの画面構造（SVGアイコンのパス値・ボタン文言・モーダルのクラス名）に依存しているため、**デジカル側のUI変更で動作しなくなります**。動かなくなったら `CFG` を実機で採取し直してください。
- Ctrl+Shift+F9 は**実際に検査依頼を送信し、ラベルを印刷し、ステータスを変更します**。検証は必ずテスト患者で行ってください。
- ライセンスはリポジトリルートの MIT を継承。無保証です。
