# Contributing to digikar

このリポジトリへの貢献をご検討いただきありがとうございます。

## 行動規範

- **患者情報・施設固有情報を絶対にコミットしない** — このリポは非公式ツール集だが、誰かが個別クリニックで使った痕跡が残ると個人情報漏洩のリスクがある
- 商用利用を妨げないこと（MIT を維持）

## PR を出す前のチェックリスト

### 1. PHI / 施設情報のスクラブ

以下のキーワードでリポ全体をgrepし、ヒットがゼロであることを確認:

```bash
# 個人氏名・施設名（例。自院のものに置き換え）
grep -rE "(自院の名称|医師氏名|スタッフ氏名)" .

# 患者ID（4桁以上の連続数字を機械的にチェック）
grep -rE '"patient_id":\s*[0-9]+' .
grep -rE '"id":\s*[0-9]{4,}' .  # JSONサンプルの中の実IDも対象

# 住所・電話・地名
grep -rE "[都道府県市区町村]" .  # 結果を目視確認

# シークレット
grep -rE "(supabase|firebase|api_key|secret|password)" .
```

### 2. ビルドが通ること

```bash
cd extensions/reception && npm install && npm run build
cd ../clinical-tools && npm install && npm run build
```

### 3. lint

```bash
npm run lint  # 各拡張ディレクトリで
```

## PR の対象

歓迎:

- **API リファレンスの追加・修正**（`docs/csv-schema/dk-parameters.json`）— 実機観測ベースのエンドポイント発見・フィールド構造の確定
- **小児薬・ワクチン・成人計算の追加**（`extensions/clinical-tools/src/`）
- **スニペットの追加**（`templates/snippet-template.csv` 形式で、汎用的な定型句）
- **バグ修正**・型エラー修正
- **ドキュメント改善**・翻訳

歓迎しない:

- **特定クリニックに依存する機能**（自治体助成の具体額・施設固有のワークフロー）→ 汎用化した上で受け入れ
- **書き込み系の破壊的操作**（患者削除・カルテ書き換えなど）→ 受付の自動化や読み取り中心に留める
- **M3 公式サポート対象外の挙動を「公式である」と誤認させる文言**

## API リファレンスの追加方法

新規エンドポイントを発見した場合:

1. デジカルにログインしたブラウザで DevTools の Network タブを開く
2. 該当機能を実行してエンドポイントとエンベロープを観測
3. `docs/csv-schema/dk-parameters.json` の `additional_extractable_items.digikar_endpoints` 配列に1件追加
4. **患者個別データは記録しない**（マスタ部分・フィールド名のみ）
5. `docs/api/README.md` の表にも該当行を追加

## サンプルレスポンスを載せる場合

`docs/csv-schema/dk-parameters.json` 内の `sample_response` フィールドにJSON文字列を埋め込むときは:

- 患者IDは `0` に置換
- 患者氏名・住所・電話・保険番号は完全削除
- visit_id・カルテIDも `0` または `<example>` に置換
- 数値は適当な丸い値（100, 200 など）に置換

## ライセンス

PR を送信した時点で、その内容を MIT License 下で公開することに同意したものとみなします。
