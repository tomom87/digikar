/**
 * デジカル AI サマリー - Background Service Worker
 * LM Studio API へのリクエストを中継する（CORSの制約を回避）
 */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'LLM_SUMMARIZE') {
    callLmStudio(request.payload)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async response
  }

  if (request.type === 'LLM_HEALTH_CHECK') {
    checkLmStudio(request.endpoint)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

/**
 * LM Studio の OpenAI互換API を呼び出してカルテを要約する
 */
async function callLmStudio(payload) {
  const { endpoint, karteText, patientInfo, diseaseNames,
          allergies, sideEffects, anamneses, existingSummary } = payload;

  const systemPrompt = `あなたは内科クリニックの医療事務AIです。
カルテ（SOAP形式）と患者情報をもとに、構造化サマリーを生成します。

【出力フォーマット】必ず以下の形式で出力してください。
■基本情報: （年齢・性別。患者メモがあればそのまま保持）
■アレルギー・副作用: （データから転記。なければ「なし」）
■既往歴: （データから転記。なければ「特記なし」）
■疾患名: （傷病名一覧から転記）
■経過: （本日のカルテSOAPから要約。体言止め・簡潔に）
■投薬: （薬剤名・用量・用法を列挙。新規/変更があれば★マーク）
■検査: （オーダー済み・結果・次回予定）
■特記: （生活指導、患者の好み等。既存サマリーにあれば保持）

【ルール】
- 新しい薬剤の投与（特に抗生剤）は★を付けて必ず記載する
- 継続薬の変更（用量変更・中止・追加）があれば★を付ける
- バイタルサインに異常値があれば経過に記載する
- 「継続処方のみ・特に変化なし」の場合は経過を「著変なし」とする
- ですます調は使わず、カルテ風の簡潔な体言止めで記載する
- 出力はプレーンテキストのみ（HTML不可）
- ■特記 の中に患者の性格・好み（「時間優先」「説明詳しめ」等）の記載がある場合は必ずそのまま保持する`;

  // 構造化入力を構築
  let userPrompt = `【患者基本情報】
氏名: ${patientInfo.name || '不明'}
年齢・性別: ${patientInfo.age_label || '不明'} ${patientInfo.gender || ''}
患者メモ: ${patientInfo.comment || 'なし'}

【アレルギー】
${allergies || 'なし'}

【副作用歴】
${sideEffects || 'なし'}

【既往歴】
${anamneses || '特記なし'}

【傷病名】
${diseaseNames || '未登録'}

【本日のカルテ内容】
${karteText}
`;

  if (existingSummary && existingSummary.trim()) {
    userPrompt += `
【既存サマリー】
${existingSummary}

上記の情報をもとに、既存サマリーを更新してください。
■特記 にある患者の好み・性格メモは必ずそのまま保持してください。
変化がない項目はそのまま維持し、変化がある項目のみ更新してください。`;
  } else {
    userPrompt += `
上記の情報をもとに、構造化サマリーを新規作成してください。`;
  }

  const response = await fetch(`${endpoint}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen/qwen3.5-9b',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.3,
      max_tokens: 800
    })
  });

  if (!response.ok) {
    throw new Error(`LM Studio returned ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  const msg = data.choices[0].message;
  // Qwen3.5 thinking mode対策: contentが空ならreasoning_contentから取得
  const content = msg.content || msg.reasoning_content || '';
  return content.trim();
}

/**
 * LM Studio の接続確認
 */
async function checkLmStudio(endpoint) {
  const response = await fetch(`${endpoint}/v1/models`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`LM Studio not reachable: ${response.status}`);
  }

  const data = await response.json();
  return data;
}
