/**
 * L-FIMS (Local-First Inventory Management System)
 * GAS Backend - Step 2
 *
 * 役割:
 *  - フロントエンドからの POST を受け取り、log シートに追記する
 *  - UUID による冪等性担保（同じUUIDが来たら無視）
 *  - 最小限の動作確認用 GET エンドポイント
 *
 * シート構成:
 *  - master:    品目マスタ
 *  - log:       トランザクションログ（追記専用）
 *  - inventory: 現況集計（関数で自動計算）
 */

// ========== 設定 ==========
const SHEET_MASTER = 'master';
const SHEET_LOG = 'log';
const SHEET_INVENTORY = 'inventory';

// log シートの列定義（1-indexed）
const LOG_COL = {
  TIMESTAMP: 1,
  UUID: 2,
  CODE: 3,
  MODE: 4,
  VOID_TARGET_UUID: 5,
  RECEIVED_AT: 6
};

// ========== エントリーポイント ==========

/**
 * POST: フロントエンドからスキャンデータを受信
 *
 * リクエストボディ (JSON):
 *   {
 *     "records": [
 *       {
 *         "uuid": "xxx-xxx-xxx",
 *         "timestamp": "2026-04-18T09:00:00.000Z",
 *         "code": "04987123456789",
 *         "mode": "in" | "out" | "void",
 *         "voidTargetUuid": "..." // modeがvoidの時のみ
 *       },
 *       ...
 *     ]
 *   }
 *
 * レスポンス:
 *   {
 *     "ok": true,
 *     "accepted": ["uuid1", "uuid2"],
 *     "duplicated": ["uuid3"]
 *   }
 */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const records = body.records || [];

    if (!Array.isArray(records) || records.length === 0) {
      return jsonResponse({ ok: false, error: 'records is empty' });
    }

    const result = appendRecords(records);
    return jsonResponse({ ok: true, ...result });

  } catch (err) {
    return jsonResponse({ ok: false, error: err.toString() });
  }
}

/**
 * GET: 動作確認用
 *   ?action=ping     → 生存確認
 *   ?action=master   → マスタ取得（キャッシュ用）
 */
function doGet(e) {
  const action = (e.parameter && e.parameter.action) || 'ping';

  if (action === 'ping') {
    return jsonResponse({ ok: true, message: 'L-FIMS GAS alive', time: new Date().toISOString() });
  }

  if (action === 'master') {
    return jsonResponse({ ok: true, master: getMasterData() });
  }

  return jsonResponse({ ok: false, error: 'unknown action' });
}

// ========== コアロジック ==========

/**
 * 複数レコードを log シートへ追記
 * UUIDでの重複排除を行う
 */
function appendRecords(records) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(SHEET_LOG);
  if (!logSheet) throw new Error('log シートが見つかりません');

  // 既存UUIDを取得（冪等性チェック）
  const existingUuids = getExistingUuids(logSheet);

  const accepted = [];
  const duplicated = [];
  const rowsToAppend = [];
  const now = new Date().toISOString();

  for (const r of records) {
    if (!r.uuid || !r.code || !r.mode) {
      // 不正レコードはスキップ
      continue;
    }
    if (existingUuids.has(r.uuid)) {
      duplicated.push(r.uuid);
      continue;
    }
    rowsToAppend.push([
      r.timestamp || now,
      r.uuid,
      String(r.code),  // 文字列として保存（先頭0を保持するため）
      r.mode,
      r.voidTargetUuid || '',
      now
    ]);
    accepted.push(r.uuid);
    // 同一バッチ内の重複も防ぐ
    existingUuids.add(r.uuid);
  }

  if (rowsToAppend.length > 0) {
    const lastRow = logSheet.getLastRow();
    const range = logSheet.getRange(lastRow + 1, 1, rowsToAppend.length, rowsToAppend[0].length);
    range.setValues(rowsToAppend);
    // code列を文字列として書式固定（先頭0の欠落防止）
    logSheet.getRange(lastRow + 1, LOG_COL.CODE, rowsToAppend.length, 1).setNumberFormat('@');
  }

  return { accepted, duplicated };
}

/**
 * 既存UUIDのSetを返す
 */
function getExistingUuids(logSheet) {
  const lastRow = logSheet.getLastRow();
  const set = new Set();
  if (lastRow < 2) return set;

  const values = logSheet.getRange(2, LOG_COL.UUID, lastRow - 1, 1).getValues();
  for (const row of values) {
    if (row[0]) set.add(String(row[0]));
  }
  return set;
}

/**
 * マスタデータを配列で返す（フロントエンドのキャッシュ用）
 */
function getMasterData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_MASTER);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  return values
    .filter(row => row[0]) // codeが空でない
    .map(row => ({
      code: String(row[0]),
      name: row[1] || '',
      category: row[2] || '',
      reorderPoint: Number(row[3]) || 0,
      reorderQty: Number(row[4]) || 0,
      note: row[5] || ''
    }));
}

// ========== ヘルパー ==========

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ========== 初期セットアップ（手動実行用） ==========

/**
 * スプレッドシートに必要な3シートを作成し、ヘッダー行をセットする
 * GASエディタから一度だけ手動実行してください
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // master シート
  let master = ss.getSheetByName(SHEET_MASTER);
  if (!master) master = ss.insertSheet(SHEET_MASTER);
  if (master.getLastRow() === 0) {
    master.getRange(1, 1, 1, 6).setValues([[
      'code', 'name', 'category', 'reorder_point', 'reorder_qty', 'note'
    ]]);
    master.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#e8f0fe');
    master.getRange('A:A').setNumberFormat('@'); // code列を文字列に
    master.setFrozenRows(1);
  }

  // log シート
  let log = ss.getSheetByName(SHEET_LOG);
  if (!log) log = ss.insertSheet(SHEET_LOG);
  if (log.getLastRow() === 0) {
    log.getRange(1, 1, 1, 6).setValues([[
      'timestamp', 'uuid', 'code', 'mode', 'void_target_uuid', 'received_at'
    ]]);
    log.getRange(1, 1, 1, 6).setFontWeight('bold').setBackground('#fde8e8');
    log.getRange('C:C').setNumberFormat('@'); // code列を文字列に
    log.setFrozenRows(1);
  }

  // inventory シート
  let inv = ss.getSheetByName(SHEET_INVENTORY);
  if (!inv) inv = ss.insertSheet(SHEET_INVENTORY);
  if (inv.getLastRow() === 0) {
    inv.getRange(1, 1, 1, 7).setValues([[
      'code', 'name', 'qty', 'reorder_point', 'status', 'last_in', 'last_out'
    ]]);
    inv.getRange(1, 1, 1, 7).setFontWeight('bold').setBackground('#e8f5e9');
    inv.getRange('A:A').setNumberFormat('@');
    inv.setFrozenRows(1);

    // A2以降に集計式を投入（マスタの code をベースに）
    // コードが多いと重くなるので、ARRAYFORMULA で一括計算する設計
    inv.getRange('A2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(master!A2:A="","",master!A2:A)),"")'
    );
    inv.getRange('B2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(VLOOKUP(A2:A,master!A:B,2,FALSE),""))),"")'
    );
    // qty: 有効なログ（voidされていない in/out）を集計
    // ここは少し複雑なので、将来 QUERY で書き直す余地あり
    inv.getRange('C2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",' +
      'COUNTIFS(log!C:C,A2:A,log!D:D,"in") - ' +
      'COUNTIFS(log!C:C,A2:A,log!D:D,"out") - ' +
      // void された元レコード(in)を引き戻す
      '(COUNTIFS(log!E:E,IFERROR(VLOOKUP(A2:A&"-dummy",{A2:A,""},2,FALSE),""))*0)' +
      ')),"")'
    );
    // 簡易版：void を考慮しない集計（Step 2 では十分、Step 4 で精緻化）
    inv.getRange('C2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",' +
      'COUNTIFS(log!C:C,A2:A,log!D:D,"in") - ' +
      'COUNTIFS(log!C:C,A2:A,log!D:D,"out")' +
      ')),"")'
    );
    inv.getRange('D2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(VLOOKUP(A2:A,master!A:D,4,FALSE),""))),"")'
    );
    inv.getRange('E2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",' +
      'IF(C2:C<=0,"欠品",IF(C2:C<=D2:D,"要発注",""))' +
      ')),"")'
    );
    inv.getRange('F2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(MAXIFS(log!A:A,log!C:C,A2:A,log!D:D,"in"),""))),"")'
    );
    inv.getRange('G2').setFormula(
      '=IFERROR(ARRAYFORMULA(IF(A2:A="","",IFERROR(MAXIFS(log!A:A,log!C:C,A2:A,log!D:D,"out"),""))),"")'
    );

    // E列（status）に条件付き書式
    const range = inv.getRange('E2:E1000');
    const rules = inv.getConditionalFormatRules();
    const ruleWarn = SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('要発注')
      .setBackground('#fff3cd')
      .setRanges([range])
      .build();
    const ruleStock = SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('欠品')
      .setBackground('#f8d7da')
      .setFontColor('#721c24')
      .setRanges([range])
      .build();
    rules.push(ruleWarn, ruleStock);
    inv.setConditionalFormatRules(rules);
  }

  SpreadsheetApp.getUi().alert(
    'セットアップ完了',
    '3つのシート (master / log / inventory) を作成しました。\n\n' +
    '次の手順:\n' +
    '1. master シートに品目を登録\n' +
    '2. デプロイ → 新しいデプロイ → ウェブアプリとして公開\n' +
    '3. フロントエンド (Step 3) に URL を設定',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

/**
 * テスト用：サンプルレコードを1件投入
 * GASエディタから実行すると動作確認ができる
 */
function testAppend() {
  const records = [{
    uuid: 'test-' + Utilities.getUuid(),
    timestamp: new Date().toISOString(),
    code: '04987123456789',
    mode: 'in'
  }];
  const result = appendRecords(records);
  Logger.log(JSON.stringify(result));
}
