/* ================================================================
 *  訪問看護指示書作成システム — AI.gs
 *  Gemini 2.5 Pro による自動入力
 * ================================================================ */

var GEMINI_MODEL = "gemini-2.5-pro";

function getAIFormData(memo) {
  if (!memo) return {};

  var outputSchema = '{\n'
    + '  "primaryDiagnosis1": "主たる傷病名1",\n'
    + '  "primaryDiagnosis2": "主たる傷病名2（あれば、なければ空）",\n'
    + '  "primaryDiagnosis3": "主たる傷病名3（あれば、なければ空）",\n'
    + '  "currentStatus": "現在の病状・治療状況の要約",\n'
    + '  "medications": "投与中の薬剤名・用量・用法（複数行可）",\n'
    + '  "consciousness": "清明 / 意識障害あり",\n'
    + '  "consciousnessDetail": "意識障害の内容（あれば）",\n'
    + '  "bedridden": "J1 / J2 / A1 / A2 / B1 / B2 / C1 / C2 のいずれか1つ",\n'
    + '  "dementia": "なし / I / IIa / IIb / IIIa / IIIb / IV / M のいずれか",\n'
    + '  "careLevel": "要支援1/要支援2/要介護1〜5/未認定 のいずれか",\n'
    + '  "bedsore": "なし / DESIGN-R2020 D3/D4/D5 / NPUAP III度/IV度",\n'
    + '  "devices": "装着・使用医療機器（複数カンマ区切り）：自動腹膜灌流装置,透析液供給装置,酸素療法,吸引器,中心静脈栄養,輸液ポンプ,経管栄養,留置カテーテル,人工呼吸器,気管カニューレ,人工肛門,人工膀胱,その他",\n'
    + '  "deviceDetails": "経管栄養や留置カテーテルのサイズ/部位など補足情報",\n'
    + '  "careNotesI": "I. 療養生活指導上の留意事項（自由記述）",\n'
    + '  "rehabContent": "II. リハビリテーション 1日あたり何分・週何回・内容",\n'
    + '  "bedsoreCare": "III. 褥瘡の処置等",\n'
    + '  "deviceManagement": "IV. 装着・使用医療機器等の操作援助・管理",\n'
    + '  "otherNotes": "V. その他の留意事項",\n'
    + '  "ivInstructions": "在宅患者訪問点滴注射に関する指示（投与薬剤・投与量・投与方法等）",\n'
    + '  "emergencyContact": "緊急時の連絡先",\n'
    + '  "absenceResponse": "不在時の対応方法",\n'
    + '  "specialNotes": "特記すべき留意事項（薬の相互作用・副作用・薬物アレルギー等）"\n'
    + '}';

  var prompt = '背景：私は主治医で、訪問看護ステーションへの訪問看護指示書（厚労省 別紙様式16）を作成しています。\n\n'
    + '【ルール】\n'
    + '1. 選択項目は指定の選択肢から厳密に選ぶこと。\n'
    + '2. メモに記載がない項目は空文字列にし、推測で埋めない。\n'
    + '3. 医学的に正確な記述をする。\n\n'
    + '【患者サマリー】\n' + memo + '\n\n'
    + '【出力JSON】\n以下のキーを持つJSONオブジェクトのみを返してください。\n' + outputSchema;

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
