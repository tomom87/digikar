/**
 * L-FIMS GAS Backend - Step 7b
 *
 * Step 7 からの変更点:
 *  - Gemini モデルを gemini-2.5-flash-lite に変更（RPD 1000）
 *  - Gemini呼び出しを 1件ずつ → 50件/バッチに変更
 *  - リジリエント設計：バッチ内一部失敗でも成功分は書き込む
 *
 * スクリプトプロパティに必要:
 *  - GEMINI_API_KEY  (https://aistudio.google.com/app/apikey で取得)
 *  - YAHOO_APP_ID    (Yahoo!ショッピングAPI用、既存)
 */

const SHEET_MASTER = 'master';
const SHEET_LOG = 'log';
const SHEET_INVENTORY = 'inventory';

const LOG_COL = {
  TIMESTAMP: 1, UUID: 2, CODE: 3, MODE: 4, VOID_TARGET_UUID: 5, RECEIVED_AT: 6
};

const MC = {
  CODE: 1, NAME: 2, MEMO: 3, ALIASES: 4, CATEGORY: 5,
  REORDER_POINT: 6, REORDER_QTY: 7,
  GEMINI_CANDIDATE: 8, GEMINI_SOURCE: 9, GEMINI_RUN_AT: 10,
  NOTE: 11, CONFIRMED_AT: 12
};
const MC_COLS = 12;

// Gemini 設定
const GEMINI_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_DAILY_FREE_LIMIT = 1000;
const BATCH_SIZE = 50;
const MAX_BATCHES_MANUAL = 5;   // 手動実行時の上限（50*5 = 250件/回）
const MAX_BATCHES_NIGHTLY = 10; // 夜間実行時の上限（50*10 = 500件/夜）

// ========== エントリーポイント ==========

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const type = body.type || 'scan';

    if (type === 'scan') {
      const records = body.records || [];
      if (!Array.isArray(records) || records.length === 0) {
        return jsonResponse({ ok: false, error: 'records is empty' });
      }
      return jsonResponse({ ok: true, ...appendRecords(records) });
    }

    if (type === 'register_master') {
      const item = body.item;
      if (!item || !item.code) {
        return jsonResponse({ ok: false, error: 'item.code required' });
      }
      return jsonResponse({ ok: true, ...registerMaster(item) });
    }

    if (type === 'register_memo') {
      const item = body.item;
      if (!item || !item.code || !item.memo) {
        return jsonResponse({ ok: false, error: 'item.code and item.memo required' });
      }
      return jsonResponse({ ok: true, ...registerMemo(item) });
    }

    return jsonResponse({ ok: false, error: 'unknown type: ' + type });

  } catch (err) {
    return jsonResponse({ ok: false, error: err.toString() });
  }
}

function doGet(e) {
  const action = (e.parameter && e.parameter.action) || 'ping';

  if (action === 'ping') {
    return jsonResponse({ ok: true, version: 'step7b', time: new Date().toISOString() });
  }
  if (action === 'master') {
    return jsonResponse({ ok: true, master: getMasterData() });
  }
  if (action === 'pending_count') {
    return jsonResponse({ ok: true, count: countPendingMaster() });
  }
  if (action === 'lookup') {
    const code = e.parameter.code;
    if (!code) return jsonResponse({ ok: false, error: 'code required' });
    return jsonResponse(lookupByYahoo(code));
  }

  return jsonResponse({ ok: false, error: 'unknown action' });
}

// ========== スキャンログ追記 ==========

function appendRecords(records) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(SHEET_LOG);
  if (!logSheet) throw new Error('log シートが見つかりません');

  const existingUuids = getExistingUuids(logSheet);
  const accepted = [], duplicated = [], rowsToAppend = [];
  const now = new Date().toISOString();

  for (const r of records) {
    if (!r.uuid || !r.code || !r.mode) continue;
    if (existingUuids.has(r.uuid)) { duplicated.push(r.uuid); continue; }
    rowsToAppend.push([
      r.timestamp || now, r.uuid, String(r.code), r.mode,
      r.voidTargetUuid || '', now
    ]);
    accepted.push(r.uuid);
    existingUuids.add(r.uuid);
  }

  if (rowsToAppend.length > 0) {
    const lastRow = logSheet.getLastRow();
    const range = logSheet.getRange(lastRow + 1, 1, rowsToAppend.length, rowsToAppend[0].length);
    range.setValues(rowsToAppend);
    logSheet.getRange(lastRow + 1, LOG_COL.CODE, rowsToAppend.length, 1).setNumberFormat('@');
  }
  return { accepted, duplicated };
}

function getExistingUuids(logSheet) {
  const lastRow = logSheet.getLastRow();
  const set = new Set();
  if (lastRow < 2) return set;
  const values = logSheet.getRange(2, LOG_COL.UUID, lastRow - 1, 1).getValues();
  for (const row of values) if (row[0]) set.add(String(row[0]));
  return set;
}

// ========== マスタ操作 ==========

function getMasterData() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_MASTER);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, MC_COLS).getValues();
  return values
    .filter(row => row[MC.CODE - 1])
    .map(row => ({
      code: String(row[MC.CODE - 1]),
      name: row[MC.NAME - 1] || '',
      memo: row[MC.MEMO - 1] || '',
      aliases: row[MC.ALIASES - 1] || '',
      category: row[MC.CATEGORY - 1] || '',
      reorderPoint: Number(row[MC.REORDER_POINT - 1]) || 0,
      reorderQty: Number(row[MC.REORDER_QTY - 1]) || 0,
      geminiCandidate: row[MC.GEMINI_CANDIDATE - 1] || '',
      geminiSource: row[MC.GEMINI_SOURCE - 1] || '',
      note: row[MC.NOTE - 1] || '',
      confirmedAt: row[MC.CONFIRMED_AT - 1] || ''
    }));
}

function findMasterRow(sheet, code) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const values = sheet.getRange(2, 1, lastRow - 1, MC_COLS).getValues();
  const target = String(code).trim();
  // まず主キー(CODE列)で完全一致を探す
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][MC.CODE - 1]).trim() === target) return i + 2;
  }
  // 次に aliases 列を完全一致(カンマ区切りトークン)で探す
  for (let i = 0; i < values.length; i++) {
    const aliases = String(values[i][MC.ALIASES - 1] || '').trim();
    if (!aliases) continue;
    const tokens = aliases.split(/[,、\s]+/).map(s => s.trim()).filter(Boolean);
    if (tokens.indexOf(target) !== -1) return i + 2;
  }
  return 0;
}

function registerMaster(item) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_MASTER);
  if (!sheet) throw new Error('master シートが見つかりません');

  const code = String(item.code);
  const existingRow = findMasterRow(sheet, code);
  const now = new Date().toISOString();

  if (existingRow > 0) {
    if (item.name) {
      sheet.getRange(existingRow, MC.NAME).setValue(item.name);
      sheet.getRange(existingRow, MC.CONFIRMED_AT).setValue(now);
    }
    if (item.memo !== undefined) sheet.getRange(existingRow, MC.MEMO).setValue(item.memo);
    if (item.category) sheet.getRange(existingRow, MC.CATEGORY).setValue(item.category);
    if (item.reorderPoint !== undefined) sheet.getRange(existingRow, MC.REORDER_POINT).setValue(Number(item.reorderPoint) || 0);
    if (item.reorderQty !== undefined) sheet.getRange(existingRow, MC.REORDER_QTY).setValue(Number(item.reorderQty) || 0);
    if (item.note !== undefined) sheet.getRange(existingRow, MC.NOTE).setValue(item.note);
    return { updated: true, code: code };
  }

  const newRow = sheet.getLastRow() + 1;
  const row = new Array(MC_COLS).fill('');
  row[MC.CODE - 1] = code;
  row[MC.NAME - 1] = item.name || '';
  row[MC.MEMO - 1] = item.memo || '';
  row[MC.ALIASES - 1] = item.aliases || '';
  row[MC.CATEGORY - 1] = item.category || '';
  row[MC.REORDER_POINT - 1] = Number(item.reorderPoint) || 0;
  row[MC.REORDER_QTY - 1] = Number(item.reorderQty) || 0;
  row[MC.NOTE - 1] = item.note || '';
  if (item.name) row[MC.CONFIRMED_AT - 1] = now;

  sheet.getRange(newRow, 1, 1, MC_COLS).setValues([row]);
  sheet.getRange(newRow, MC.CODE).setNumberFormat('@');
  return { registered: true, code: code };
}

function registerMemo(item) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_MASTER);
  if (!sheet) throw new Error('master シートが見つかりません');

  const code = String(item.code);
  const existingRow = findMasterRow(sheet, code);

  if (existingRow > 0) {
    sheet.getRange(existingRow, MC.MEMO).setValue(item.memo || '');
    if (item.category) sheet.getRange(existingRow, MC.CATEGORY).setValue(item.category);
    return { updated: true, code: code };
  }

  const newRow = sheet.getLastRow() + 1;
  const row = new Array(MC_COLS).fill('');
  row[MC.CODE - 1] = code;
  row[MC.NAME - 1] = '';
  row[MC.MEMO - 1] = item.memo || '';
  row[MC.CATEGORY - 1] = item.category || '';
  row[MC.REORDER_POINT - 1] = Number(item.reorderPoint) || 1;
  row[MC.REORDER_QTY - 1] = Number(item.reorderQty) || 1;

  sheet.getRange(newRow, 1, 1, MC_COLS).setValues([row]);
  sheet.getRange(newRow, MC.CODE).setNumberFormat('@');
  return { registered: true, code: code };
}

function countPendingMaster() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_MASTER);
  if (!sheet) return 0;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const names = sheet.getRange(2, MC.NAME, lastRow - 1, 1).getValues();
  let count = 0;
  for (const row of names) if (!row[0]) count++;
  return count;
}

// ========== Yahoo! API ==========

function lookupByYahoo(code) {
  const appId = PropertiesService.getScriptProperties().getProperty('YAHOO_APP_ID');
  if (!appId) return { ok: false, error: 'YAHOO_APP_ID not set' };

  let queryCode = String(code).trim();
  if (queryCode.length === 14 && queryCode.charAt(0) === '0') {
    queryCode = queryCode.substring(1);
  }

  const url = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch'
    + '?appid=' + encodeURIComponent(appId)
    + '&jan_code=' + encodeURIComponent(queryCode)
    + '&results=3';

  try {
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, method: 'get' });
    const status = response.getResponseCode();
    if (status !== 200) return { ok: false, error: 'Yahoo HTTP ' + status };
    const data = JSON.parse(response.getContentText());
    if (!data.hits || data.hits.length === 0) return { ok: true, found: false, code: code };
    const candidates = data.hits.slice(0, 3).map(h => ({
      name: (h.name || '').replace(/[\r\n\t]/g, ' ').trim(),
      url: h.url || null
    }));
    return { ok: true, found: true, code: code, candidates: candidates };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

// ========== Gemini バッチ補完 ==========

/**
 * 手動実行用エンドポイント
 */
function geminiEnrichPending() {
  const result = runGeminiEnrichment(MAX_BATCHES_MANUAL);
  SpreadsheetApp.getUi().alert(
    'Gemini補完完了',
    `バッチ数: ${result.batches}\n処理対象: ${result.processed}件\n成功: ${result.succeeded}件\n失敗: ${result.failed}件\n未処理: ${result.remaining}件\n\n使用RPD: ${result.batches} / ${GEMINI_DAILY_FREE_LIMIT}`,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

/**
 * 夜間トリガー用
 */
function geminiEnrichPendingNightly() {
  const result = runGeminiEnrichment(MAX_BATCHES_NIGHTLY);
  Logger.log(`Nightly: batches=${result.batches}, processed=${result.processed}, succeeded=${result.succeeded}, failed=${result.failed}, remaining=${result.remaining}`);
}

/**
 * 本体：pending行を BATCH_SIZE ずつまとめて Gemini に投げる
 */
function runGeminiEnrichment(maxBatches) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY がスクリプトプロパティに設定されていません');
  }

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_MASTER);
  if (!sheet) throw new Error('master シートがありません');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { batches: 0, processed: 0, succeeded: 0, failed: 0, remaining: 0 };

  const values = sheet.getRange(2, 1, lastRow - 1, MC_COLS).getValues();
  const targets = [];
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const code = String(row[MC.CODE - 1] || '');
    const name = row[MC.NAME - 1];
    const geminiCandidate = row[MC.GEMINI_CANDIDATE - 1];
    if (code && !name && isRetryableGeminiCandidate(geminiCandidate)) {
      targets.push({
        rowIndex: i + 2,
        code: code,
        memo: row[MC.MEMO - 1] || ''
      });
    }
  }

  let totalBatches = 0;
  let totalProcessed = 0;
  let totalSucceeded = 0;
  let totalFailed = 0;

  for (let batchStart = 0;
       batchStart < targets.length && totalBatches < maxBatches;
       batchStart += BATCH_SIZE) {

    const batch = targets.slice(batchStart, batchStart + BATCH_SIZE);
    totalBatches++;
    totalProcessed += batch.length;

    let batchResults;
    try {
      batchResults = enrichBatch(batch, apiKey);
    } catch (e) {
      // バッチ全体が失敗（API呼び出し失敗など）
      // → エラーを各行に書き込む
      const errMsg = e.toString().substring(0, 200);
      for (const t of batch) {
        sheet.getRange(t.rowIndex, MC.GEMINI_CANDIDATE).setValue('');
        sheet.getRange(t.rowIndex, MC.GEMINI_SOURCE).setValue(errMsg);
        sheet.getRange(t.rowIndex, MC.GEMINI_RUN_AT).setValue(new Date().toISOString());
      }
      totalFailed += batch.length;
      Logger.log('Batch failed: ' + errMsg);
      continue;
    }

    // 結果を書き込み（部分成功対応）
    const now = new Date().toISOString();
    for (const t of batch) {
      const result = batchResults[t.code];
      if (result && (result.product_name || result.source)) {
        sheet.getRange(t.rowIndex, MC.GEMINI_CANDIDATE).setValue(result.product_name || '(不明)');
        sheet.getRange(t.rowIndex, MC.GEMINI_SOURCE).setValue(result.source || '');
        sheet.getRange(t.rowIndex, MC.GEMINI_RUN_AT).setValue(now);
        totalSucceeded++;
      } else {
        // このコードだけ結果が得られなかった
        sheet.getRange(t.rowIndex, MC.GEMINI_CANDIDATE).setValue('');
        sheet.getRange(t.rowIndex, MC.GEMINI_SOURCE).setValue('バッチ応答に含まれず');
        sheet.getRange(t.rowIndex, MC.GEMINI_RUN_AT).setValue(now);
        totalFailed++;
      }
    }

    // バッチ間で少し待機（負荷配慮）
    Utilities.sleep(1000);
  }

  return {
    batches: totalBatches,
    processed: totalProcessed,
    succeeded: totalSucceeded,
    failed: totalFailed,
    remaining: targets.length - totalProcessed
  };
}

function isRetryableGeminiCandidate(value) {
  const s = String(value || '').trim();
  return !s || s === '(バッチエラー)' || s === '(応答なし)';
}

/**
 * 50件を1リクエストで Gemini に問い合わせ
 * 返り値: { code1: {product_name, source}, code2: {...}, ... }
 */
function enrichBatch(batch, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const prompt = buildBatchPrompt(batch);

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 8192,
      responseMimeType: 'application/json'
    }
  };

  // 503 (UNAVAILABLE) / 429 (rate limit) は指数バックオフで最大3回リトライ
  const MAX_RETRIES = 3;
  let response = null;
  let lastErr = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    response = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = response.getResponseCode();
    if (code === 200) break;
    if (code !== 503 && code !== 429) {
      // リトライ不能エラーは即失敗
      throw new Error(`Gemini HTTP ${code}: ${response.getContentText().substring(0, 300)}`);
    }
    lastErr = `HTTP ${code}`;
    if (attempt < MAX_RETRIES) {
      // 2秒, 4秒, 8秒 と指数バックオフ
      const waitMs = Math.pow(2, attempt + 1) * 1000;
      Logger.log(`Gemini ${code}, retry after ${waitMs}ms (attempt ${attempt + 1}/${MAX_RETRIES})`);
      Utilities.sleep(waitMs);
    }
  }

  const status = response.getResponseCode();
  const respText = response.getContentText();
  if (status !== 200) {
    throw new Error(`Gemini HTTP ${status} (after retries): ${respText.substring(0, 300)}`);
  }

  const data = JSON.parse(respText);

  // finishReason 確認（MAX_TOKENS などで打ち切られていないか）
  const finishReason = data.candidates && data.candidates[0] && data.candidates[0].finishReason;
  if (finishReason && finishReason !== 'STOP') {
    Logger.log('Gemini finish reason: ' + finishReason);
  }

  const text = data.candidates && data.candidates[0] && data.candidates[0].content
    && data.candidates[0].content.parts && data.candidates[0].content.parts[0]
    && data.candidates[0].content.parts[0].text;

  if (!text) throw new Error('Gemini response empty');

  // レスポンスは { results: [{code, product_name, source}, ...] } を期待
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error('JSON parse failed: ' + text.substring(0, 300));
  }

  const results = {};
  if (parsed.results && Array.isArray(parsed.results)) {
    for (const r of parsed.results) {
      if (r.code) {
        results[String(r.code)] = {
          product_name: r.product_name || '',
          source: r.source || ''
        };
      }
    }
  }
  return results;
}

function buildBatchPrompt(batch) {
  const items = batch.map(t => ({
    code: t.code,
    memo: t.memo || ''
  }));

  return [
    'あなたはバーコード(JAN/GTIN)から製品を特定する専門家です。',
    '以下の複数のバーコードを一括で判定してください。',
    '',
    '【入力（JSON配列）】',
    JSON.stringify(items, null, 2),
    '',
    '【タスク】',
    '各バーコードについて、あなたの知識の範囲で製品を推定してください。',
    'スタッフメモ(memo)が医療材料や医薬品を示唆する場合は、医療関連製品を優先。',
    '',
    '【重要】',
    '- 確信が持てない場合は product_name を "不明" としてください（誤った推測は有害です）',
    '- source には判断の根拠を簡潔に記載（例: "GS1事業者コード 4987xxx は日本の医薬品メーカー"）',
    '- 入力の code 全件について、必ず結果を返してください',
    '',
    '【出力形式（JSON のみ）】',
    '{',
    '  "results": [',
    '    { "code": "<入力と同じcode>", "product_name": "<製品名または不明>", "source": "<根拠>" },',
    '    ...',
    '  ]',
    '}'
  ].join('\n');
}

// ========== ヘルパー ==========

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ========== セットアップ ==========

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let master = ss.getSheetByName(SHEET_MASTER);
  if (!master) master = ss.insertSheet(SHEET_MASTER);

  const headers = ['code', 'name', 'memo', 'aliases', 'category', 'reorder_point', 'reorder_qty',
                   'gemini_candidate', 'gemini_source', 'gemini_run_at', 'note', 'confirmed_at'];

  if (master.getLastRow() === 0) {
    master.getRange(1, 1, 1, headers.length).setValues([headers]);
    master.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8f0fe');
    master.getRange('A:A').setNumberFormat('@');
    master.setFrozenRows(1);
  } else {
    migrateMasterHeaders(master, headers);
  }

  let log = ss.getSheetByName(SHEET_LOG);
  if (!log) log = ss.insertSheet(SHEET_LOG);
  if (log.getLastRow() === 0) {
    log.getRange(1, 1, 1, 6).setValues([[
      'timestamp', 'uuid', 'code', 'mode', 'void_target_uuid', 'received_at'
    ]]);
    log.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#fde8e8');
    log.getRange('C:C').setNumberFormat('@');
    log.setFrozenRows(1);
  }

  let inv = ss.getSheetByName(SHEET_INVENTORY);
  if (!inv) inv = ss.insertSheet(SHEET_INVENTORY);
  if (inv.getLastRow() === 0) {
    inv.getRange(1, 1, 1, 7).setValues([[
      'code', 'name', 'qty', 'reorder_point', 'status', 'last_in', 'last_out'
    ]]);
    inv.getRange(1, 1, 1, 7).setFontWeight('bold').setBackground('#e8f5e9');
    inv.getRange('A:A').setNumberFormat('@');
    inv.setFrozenRows(1);

    installInventoryFormulas(inv, true);

    const range = inv.getRange('E2:E1000');
    const rules = inv.getConditionalFormatRules();
    rules.push(
      SpreadsheetApp.newConditionalFormatRule()
        .whenTextEqualTo('要発注').setBackground('#fff3cd').setRanges([range]).build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenTextEqualTo('欠品').setBackground('#f8d7da').setFontColor('#721c24').setRanges([range]).build()
    );
    inv.setConditionalFormatRules(rules);
  } else {
    installInventoryFormulas(inv, false);
  }

  SpreadsheetApp.getUi().alert(
    'セットアップ完了',
    '次の作業:\n' +
    '1. スクリプトプロパティに GEMINI_API_KEY を設定\n' +
    '2. setupTrigger() を実行して夜間自動処理を有効化（任意）\n' +
    '3. デプロイを新バージョンで再発行',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function migrateMasterHeaders(master, headers) {
  const currentCols = master.getLastColumn();
  const existingHeaders = master.getRange(1, 1, 1, currentCols).getValues()[0].map(String);

  const OLD_HEADERS_6 = ['code', 'name', 'category', 'reorder_point', 'reorder_qty', 'note'];
  const OLD_HEADERS_11 = ['code', 'name', 'memo', 'category', 'reorder_point', 'reorder_qty',
                          'gemini_candidate', 'gemini_source', 'gemini_run_at', 'note', 'confirmed_at'];
  const BROKEN_OLD6_PARTIAL = ['code', 'name', 'category', 'reorder_point', 'reorder_qty', 'note',
                               'reorder_qty', 'gemini_candidate', 'gemini_source', 'gemini_run_at',
                               'note', 'confirmed_at'];

  if (arraysEqual(existingHeaders, headers)) {
    return;
  }

  if (arraysEqual(existingHeaders, OLD_HEADERS_6)) {
    master.insertColumnsAfter(2, 2);
    master.insertColumnsAfter(7, 3);
    master.insertColumnAfter(11);
    setMasterHeaders(master, headers);
    return;
  }

  if (arraysEqual(existingHeaders, OLD_HEADERS_11)) {
    master.insertColumnBefore(4);
    setMasterHeaders(master, headers);
    return;
  }

  if (arraysEqual(existingHeaders, BROKEN_OLD6_PARTIAL)) {
    repairBrokenOld6PartialMigration(master, headers);
    return;
  }

  if (currentCols < headers.length && arraysEqual(existingHeaders, headers.slice(0, currentCols))) {
    const toAdd = headers.slice(currentCols);
    master.getRange(1, currentCols + 1, 1, toAdd.length).setValues([toAdd]);
    master.getRange(1, currentCols + 1, 1, toAdd.length).setFontWeight('bold').setBackground('#e8f0fe');
    return;
  }

  for (let i = 0; i < Math.min(existingHeaders.length, headers.length); i++) {
    if (existingHeaders[i] !== headers[i]) {
      throw new Error(`master列順序が期待と異なります: 列${i + 1} 期待=${headers[i]}, 実際=${existingHeaders[i]}`);
    }
  }
  throw new Error(`master列数が期待と異なります: 期待=${headers.length}, 実際=${currentCols}`);
}

function repairBrokenOld6PartialMigration(master, headers) {
  const lastRow = master.getLastRow();
  const values = lastRow >= 2 ? master.getRange(2, 1, lastRow - 1, 12).getValues() : [];
  const repaired = values.map(row => ([
    row[0], row[1], '', '', row[2], row[3], row[4], '', '', '', row[5], row[11] || ''
  ]));

  master.getRange(1, 1, Math.max(lastRow, 1), 12).clearContent();
  setMasterHeaders(master, headers);
  if (repaired.length > 0) {
    master.getRange(2, 1, repaired.length, headers.length).setValues(repaired);
  }
}

function setMasterHeaders(master, headers) {
  master.getRange(1, 1, 1, headers.length).setValues([headers]);
  master.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8f0fe');
  master.getRange('A:A').setNumberFormat('@');
  master.setFrozenRows(1);
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (String(a[i]) !== String(b[i])) return false;
  }
  return true;
}

function installInventoryFormulas(inv, force) {
  const qtyFormula = inv.getRange('C2').getFormula();
  const shouldInstall = force || !qtyFormula || (
    qtyFormula.indexOf('COUNTIFS(log!C:C,A2:A,log!D:D,"in")') !== -1 &&
    qtyFormula.indexOf('MATCH(log!B') === -1
  );
  if (!shouldInstall) return;

  inv.getRange('A2').setFormula('=IFERROR(ARRAYFORMULA(IF(master!A2:A="","",master!A2:A)),"")');
  inv.getRange('B2').setFormula(
    '=IFERROR(ARRAYFORMULA(IF(A2:A="","",' +
    'IFERROR(IF(VLOOKUP(A2:A,master!A:B,2,FALSE)="",VLOOKUP(A2:A,master!A:C,3,FALSE)&" (未確認)",VLOOKUP(A2:A,master!A:B,2,FALSE)),"")' +
    ')),"")'
  );
  inv.getRange('C2').setFormula(
    '=MAP(A2:A,LAMBDA(c,IF(c="","",IFNA(SUM(FILTER(IF(log!D$2:D="in",1,IF(log!D$2:D="out",-1,0)),log!C$2:C=c,ISNA(MATCH(log!B$2:B,IFERROR(FILTER(log!E$2:E,log!E$2:E<>""),"__NO_VOID__"),0)))),0))))'
  );
  inv.getRange('D2').setFormula('=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(VLOOKUP(A2:A,master!A:F,6,FALSE),""))),"")');
  inv.getRange('E2').setFormula(
    '=IFERROR(ARRAYFORMULA(IF(A2:A="","",IF(C2:C<=0,"欠品",IF(C2:C<=D2:D,"要発注","")))),"")'
  );
  inv.getRange('F2').setFormula(
    '=MAP(A2:A,LAMBDA(c,IF(c="","",IFNA(MAX(FILTER(log!A$2:A,log!C$2:C=c,log!D$2:D="in",ISNA(MATCH(log!B$2:B,IFERROR(FILTER(log!E$2:E,log!E$2:E<>""),"__NO_VOID__"),0)))),""))))'
  );
  inv.getRange('G2').setFormula(
    '=MAP(A2:A,LAMBDA(c,IF(c="","",IFNA(MAX(FILTER(log!A$2:A,log!C$2:C=c,log!D$2:D="out",ISNA(MATCH(log!B$2:B,IFERROR(FILTER(log!E$2:E,log!E$2:E<>""),"__NO_VOID__"),0)))),""))))'
  );
}

function repairInventoryFormulas() {
  const inv = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_INVENTORY);
  if (!inv) throw new Error('inventory シートがありません');
  installInventoryFormulas(inv, true);
  SpreadsheetApp.getUi().alert('inventory の数式を再設定しました');
}

function setupTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    if (t.getHandlerFunction() === 'geminiEnrichPendingNightly') {
      ScriptApp.deleteTrigger(t);
    }
  }
  ScriptApp.newTrigger('geminiEnrichPendingNightly')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();
  SpreadsheetApp.getUi().alert('毎夜2時に geminiEnrichPendingNightly を実行するトリガーを設定しました');
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('L-FIMS')
    .addItem(`未確認品目をGeminiで補完（最大${BATCH_SIZE * MAX_BATCHES_MANUAL}件）`, 'geminiEnrichPending')
    .addItem('未確認品目数を確認', 'showPendingCount')
    .addSeparator()
    .addItem('シート初期化 / 列拡張', 'setupSheets')
    .addItem('inventory 数式を修復', 'repairInventoryFormulas')
    .addItem('夜間自動実行のトリガー設定', 'setupTrigger')
    .addToUi();
}

function showPendingCount() {
  const n = countPendingMaster();
  SpreadsheetApp.getUi().alert(`未確認品目（name が空の行）: ${n}件`);
}

// テスト: 3件だけダミーで試す（master未編集、APIと出力形式の動作確認用）
function testGeminiBatch() {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY 未設定');
  const batch = [
    { code: '04987123456789', memo: 'ガーゼ' },
    { code: '04987654321098', memo: 'アムロ' },
    { code: '04901234567890', memo: 'シリンジ' }
  ];
  const result = enrichBatch(batch, apiKey);
  Logger.log(JSON.stringify(result, null, 2));
}
