/* ================================================================
 *  生活習慣病療養計画書 — AI.gs
 * ================================================================ */

var GEMINI_MODEL = "gemini-2.5-pro";

function getAIFormData(memo) {
  if (!memo) return {};

  var outputSchema = '{\n'
    + '  "primaryDisease": "高血圧 / 糖尿病 / 脂質異常症 / 複合（カンマ区切り）",\n'
    + '  "weight": "体重kg（数値のみ）",\n'
    + '  "bmi": "BMI（数値のみ、小数1桁）",\n'
    + '  "bpSys": "収縮期血圧mmHg（数値のみ）",\n'
    + '  "bpDia": "拡張期血圧mmHg（数値のみ）",\n'
    + '  "hba1c": "HbA1c %（数値のみ、小数1桁）",\n'
    + '  "fpg": "空腹時血糖 mg/dL",\n'
    + '  "tcho": "総コレステロール mg/dL",\n'
    + '  "tg": "中性脂肪 mg/dL",\n'
    + '  "hdl": "HDLコレステロール mg/dL",\n'
    + '  "ldl": "LDLコレステロール mg/dL",\n'
    + '  "achievementGoal": "達成目標（自由記述、患者と相談した目標）",\n'
    + '  "behaviorGoal": "行動目標（自由記述、患者が実行する具体的行動）",\n'
    + '  "achievementStatus": "目標の達成状況（継続用のみ。前回目標に対する達成度）",\n'
    + '  "nutritionStatus": "良好 / 低栄養状態の恐れ / 肥満 のいずれか",\n'
    + '  "otherNotes": "その他特記事項"\n'
    + '}';

  var prompt = '背景：私は主治医で、生活習慣病療養計画書（厚労省 別紙様式9または9の2）を作成しています。\n\n'
    + '【ルール】\n'
    + '1. メモに記載がない数値は空文字列にし、推測で埋めない。\n'
    + '2. 単位は付けず数値のみで返す（フォームに単位ラベルあり）。\n'
    + '3. 達成目標・行動目標は患者目線で具体的に記述する。\n\n'
    + '【患者サマリー】\n' + memo + '\n\n'
    + '【出力JSON】\n以下のキーを持つJSONのみを返してください。\n' + outputSchema;

  var resultText = callGemini_(prompt, true);
  return JSON.parse(resultText);
}

function callGemini_(prompt, jsonMode) {
  var config = getConfig();
  var apiKey = config.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini APIキーが設定されていません。");

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODEL + ':generateContent?key=' + apiKey;
  var genConfig = { temperature: 0.2 };
  if (jsonMode) genConfig.responseMimeType = "application/json";

  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: genConfig
    }),
    muteHttpExceptions: true
  });

  var json = JSON.parse(response.getContentText());
  if (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts[0]) {
    return json.candidates[0].content.parts[0].text;
  }
  throw new Error("AIからのデータ取得に失敗しました。");
}
