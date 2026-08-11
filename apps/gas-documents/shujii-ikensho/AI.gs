/* ================================================================
 *  主治医意見書作成システム — AI.gs
 *  Gemini API を使った自動入力
 * ================================================================ */

var GEMINI_MODEL = "gemini-2.5-pro";

/**
 * サマリーから全フィールドを自動入力する
 * @param {string} memo - 自由記述のサマリー
 * @return {Object} フォームフィールドのキー・値
 */
function getAIFormData(memo) {
  if (!memo) return {};

  var outputSchema = '{\n'
    + '  "diag1": "診断名1（特定疾病または生活機能低下の直接の原因となっている傷病名）",\n'
    + '  "diag1Date": "発症年月日1（例: 令和3年4月頃）",\n'
    + '  "diag2": "診断名2（あれば）",\n'
    + '  "diag2Date": "発症年月日2",\n'
    + '  "diag3": "診断名3（あれば）",\n'
    + '  "diag3Date": "発症年月日3",\n'
    + '  "stability": "安定 / 不安定 / 不明 から1つ",\n'
    + '  "stabilityDetail": "不安定の場合の具体的状況",\n'
    + '  "courseAndTreatment": "生活機能低下の直接の原因となっている傷病の経過及び投薬内容を含む治療内容（概ね6ヶ月以内、特定疾病の場合は診断根拠も記載）",\n'
    + '  "specialMedical": "過去14日間の特別な医療（該当するもの全てカンマ区切り）: 点滴の管理,中心静脈栄養,透析,ストーマの処置,酸素療法,レスピレーター,気管切開の処置,疼痛の看護,経管栄養,モニター測定,褥瘡の処置,カテーテル",\n'
    + '  "adlDisability": "障害高齢者の日常生活自立度: 自立,J1,J2,A1,A2,B1,B2,C1,C2 から1つ",\n'
    + '  "adlDementia": "認知症高齢者の日常生活自立度: 自立,I,IIa,IIb,IIIa,IIIb,IV,M から1つ",\n'
    + '  "shortTermMemory": "問題なし / 問題あり",\n'
    + '  "cognition": "自立 / いくらか困難 / 見守りが必要 / 判断できない",\n'
    + '  "communication": "伝えられる / いくらか困難 / 具体的要求に限られる / 伝えられない",\n'
    + '  "bpsdNone": "true（BPSDなし）またはfalse",\n'
    + '  "bpsd": "該当するもの全てカンマ区切り: 幻視・幻聴,妄想,昼夜逆転,暴言,暴行,介護への抵抗,徘徊,火の不始末,不潔行為,異食行動,性的問題行動,その他",\n'
    + '  "bpsdOther": "BPSDのその他の内容",\n'
    + '  "otherPsychNeuro": "無 / 有",\n'
    + '  "otherPsychNeuroDetail": "その他の精神・神経症状の症状名",\n'
    + '  "otherPsychNeuroSpecialist": "専門医受診: 有 / 無",\n'
    + '  "otherPsychNeuroSpecialistName": "専門医名",\n'
    + '  "dominantHand": "右 / 左",\n'
    + '  "height": "身長(cm)",\n'
    + '  "weight": "体重(kg)",\n'
    + '  "weightChange": "増加 / 維持 / 減少",\n'
    + '  "limbDeficiency": "四肢欠損の部位（なければ空）",\n'
    + '  "paralysis": "麻痺部位と程度をJSON文字列: {\"rightUpper\":\"軽/中/重\",\"leftUpper\":\"\",\"rightLower\":\"\",\"leftLower\":\"\",\"other\":\"\",\"otherSite\":\"\"}",\n'
    + '  "muscleWeakness": "筋力低下の部位",\n'
    + '  "muscleWeaknessDeg": "軽/中/重",\n'
    + '  "jointContracture": "関節拘縮の部位",\n'
    + '  "jointContractureDeg": "軽/中/重",\n'
    + '  "jointPain": "関節痛の部位",\n'
    + '  "jointPainDeg": "軽/中/重",\n'
    + '  "ataxia": "失調・不随意運動（カンマ区切り: 上肢右,上肢左,下肢右,下肢左,体幹右,体幹左）",\n'
    + '  "bedsore": "褥瘡部位",\n'
    + '  "bedsoreDeg": "軽/中/重",\n'
    + '  "otherSkin": "その他の皮膚疾患部位",\n'
    + '  "otherSkinDeg": "軽/中/重",\n'
    + '  "outdoorWalking": "自立 / 介護があればしている / していない",\n'
    + '  "wheelchair": "用いていない / 主に自分で操作 / 主に他人が操作",\n'
    + '  "walkingAid": "用いていない / 屋外で使用 / 屋内で使用 （複数カンマ区切り可）",\n'
    + '  "eating": "自立ないし何とか自分で食べられる / 全面介助",\n'
    + '  "nutrition": "良好 / 不良",\n'
    + '  "nutritionNote": "栄養・食生活上の留意点",\n'
    + '  "currentOrFutureConditions": "該当するもの全てカンマ区切り: 尿失禁,転倒・骨折,移動能力の低下,褥瘡,心肺機能の低下,閉じこもり,意欲低下,徘徊,低栄養,摂食・嚥下機能低下,脱水,易感染性,がん等による疼痛,その他",\n'
    + '  "currentOrFutureOther": "その他の内容",\n'
    + '  "managementPolicy": "対処方針",\n'
    + '  "servicePrognosis": "期待できる / 期待できない / 不明",\n'
    + '  "medicalManagement": "該当するもの全てカンマ区切り: 訪問診療,訪問看護,訪問歯科診療,訪問薬剤管理指導,訪問リハビリテーション,短期入所療養介護,訪問歯科衛生指導,訪問栄養食事指導,通所リハビリテーション,その他",\n'
    + '  "medicalManagementOther": "その他の医療系サービスの内容",\n'
    + '  "precautionBP": "特になし / あり",\n'
    + '  "precautionBPDetail": "血圧の留意事項詳細",\n'
    + '  "precautionMove": "特になし / あり",\n'
    + '  "precautionMoveDetail": "移動の留意事項詳細",\n'
    + '  "precautionEat": "特になし / あり",\n'
    + '  "precautionEatDetail": "摂食の留意事項詳細",\n'
    + '  "precautionExercise": "特になし / あり",\n'
    + '  "precautionExerciseDetail": "運動の留意事項詳細",\n'
    + '  "precautionSwallow": "特になし / あり",\n'
    + '  "precautionSwallowDetail": "嚥下の留意事項詳細",\n'
    + '  "precautionOther": "その他の留意事項",\n'
    + '  "infection": "無 / 有 / 不明",\n'
    + '  "infectionDetail": "感染症の詳細（有の場合）",\n'
    + '  "specialNotes": "特記すべき事項（要介護認定及び介護サービス計画作成時に必要な医学的意見）"\n'
    + '}';

  var prompt = '背景と目的：私は主治医です。以下の「患者サマリー」に基づき、介護保険の主治医意見書の各項目を埋めてください。JSON形式で回答してください。\n\n'
    + '【記述のルール】\n'
    + '1. 選択項目は指定の選択肢から厳密に選んでください。\n'
    + '2. メモに記載がない項目は空文字列にしてください。推測で埋めないでください。\n'
    + '3. 経過・治療内容は医学的に正確な記述をしてください。\n'
    + '4. 特定疾病に該当する場合は、その根拠も「経過及び治療内容」に含めてください。\n\n'
    + '【患者サマリー】\n' + memo + '\n\n'
    + '【出力JSONフォーマット】\n以下のキーを持つJSONオブジェクトのみを返してください。\n' + outputSchema;

  var resultText = callGemini_(prompt, true);
  return JSON.parse(resultText);
}

/**
 * Gemini API共通呼び出し
 */
function callGemini_(prompt, jsonMode) {
  var config = getConfig();
  var apiKey = config.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini APIキーが設定されていません。メニューの「APIキーの登録」から設定してください。");

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODEL + ':generateContent?key=' + apiKey;

  var genConfig = { temperature: 0.2 };
  if (jsonMode) genConfig.responseMimeType = "application/json";

  var payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: genConfig
  };

  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var json = JSON.parse(response.getContentText());
  if (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts[0]) {
    return json.candidates[0].content.parts[0].text;
  }
  throw new Error("AIからのデータ取得に失敗しました。");
}
