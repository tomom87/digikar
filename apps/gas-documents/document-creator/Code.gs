/* ================================================================
 *  Digikar 書類作成アプリ — Code.gs（統合版）
 *  Standalone Apps Script。3書類（主治医意見書／訪問看護指示書／
 *  生活習慣病療養計画書 初回・継続）を1プロジェクトで処理する。
 *
 *  動作モデル：
 *  - 患者×書類ごとに 1 つのライブ.gsheet を Drive に永続的に保持
 *  - 初回作成時：テンプレSSをコピー → 不要シート削除 → ヘッダ埋込
 *  - 再開時：既存ファイルの日付プレースホルダだけ今日に更新
 *  - 医師は Sheets 上で直接編集（autosave）
 *  - PDF化はシート内のカスタムメニュー（bound.gs）で実行
 * ================================================================ */

/* ========== Constants ========== */

// 各 docType に対応するテンプレSS内のシート名（複数可：主治医意見書は表裏2シート）
var DOC_TYPES = {
  shujii:        { templateSheetNames: ['主治医意見書_表', '主治医意見書_裏'], label: '主治医意見書' },
  vnOrder:       { templateSheetNames: ['訪問看護指示書'],   label: '訪問看護指示書' },
  lifestyleInit: { templateSheetNames: ['生活習慣病_初回'],  label: '生活習慣病療養計画書_初回' },
  lifestyleCont: { templateSheetNames: ['生活習慣病_継続'],  label: '生活習慣病療養計画書_継続' }
};

/* ========== Properties / Setup ========== */

function getSharedSsId_() {
  return PropertiesService.getScriptProperties().getProperty('SHARED_SS_ID') || '';
}
function setSharedSsId_(id) {
  PropertiesService.getScriptProperties().setProperty('SHARED_SS_ID', id);
}
function getSS() {
  var id = getSharedSsId_();
  if (!id) throw new Error('SHARED_SS_ID 未設定。initialSetup() を実行してください。');
  return SpreadsheetApp.openById(id);
}

/**
 * 初期セットアップ（standalone GAS版）
 *
 * 使い方：
 *  1. 下の3つの値を書き込む
 *  2. 保存（Ctrl+S）
 *  3. エディタ上部の関数選択で「initialSetup」を選び、「実行」をクリック
 *  4. 初回は権限承認ダイアログが出るので「許可」する
 *  5. 「表示 → ログ」または下部の実行ログで完了メッセージを確認
 */
function initialSetup() {
  // ===== ▼▼ 値を書き込む ▼▼ =====
  var SHARED_SS_ID    = '';   // 共有SS「〇〇内科_文書作成」のID（URLの /d/【ここ】/edit）
  var TPL_SS_ID       = '';   // 統合テンプレSS「〇〇内科_書類テンプレ」のID
  var LIVE_FOLDER_ID  = '';   // ライブ保存先フォルダ「〇〇内科_書類ライブ」のID
  // ===== ▲▲ 値を書き込む ▲▲ =====

  if (!SHARED_SS_ID || !TPL_SS_ID || !LIVE_FOLDER_ID) {
    throw new Error('initialSetup() の上部 3つの ID を書き込んでから実行してください（SHARED_SS_ID / TPL_SS_ID / LIVE_FOLDER_ID）');
  }

  // アクセス検証
  var sharedSs;
  try { sharedSs = SpreadsheetApp.openById(SHARED_SS_ID); sharedSs.getName(); }
  catch (e) { throw new Error('共有SSが開けません（SHARED_SS_ID）: ' + e.message); }

  try { SpreadsheetApp.openById(TPL_SS_ID).getName(); }
  catch (e) { throw new Error('テンプレSSが開けません（TPL_SS_ID）: ' + e.message); }

  try { DriveApp.getFolderById(LIVE_FOLDER_ID).getName(); }
  catch (e) { throw new Error('ライブ保存先フォルダが開けません（LIVE_FOLDER_ID）: ' + e.message); }

  // ScriptProperties に SHARED_SS_ID を保存（getSS() がこれを参照する）
  setSharedSsId_(SHARED_SS_ID);

  // 共有SSの Config シートにテンプレIDとフォルダIDを保存
  saveConfig('TPL_SS_ID', TPL_SS_ID);
  saveConfig('LIVE_FOLDER_ID', LIVE_FOLDER_ID);
  saveConfig('SETUP_DONE', 'TRUE');

  Logger.log('=== 初期設定 完了 ===');
  Logger.log('SHARED_SS_ID:   ' + SHARED_SS_ID);
  Logger.log('TPL_SS_ID:      ' + TPL_SS_ID);
  Logger.log('LIVE_FOLDER_ID: ' + LIVE_FOLDER_ID);
  Logger.log('共有SS名:       ' + sharedSs.getName());
  Logger.log('');
  Logger.log('次のステップ：');
  Logger.log('  1. (必要なら) 医療機関情報を Config シートに記入：');
  Logger.log('     INSTITUTION_NAME / INSTITUTION_ADDR / INSTITUTION_TEL / INSTITUTION_FAX');
  Logger.log('  2. デプロイ → 新しいデプロイ → ウェブアプリ → 実行ユーザー：自分 / アクセス：自分のみ');
  Logger.log('  3. デプロイURLを控えて、テンプレSS の bound.gs の CENTRAL_GAS_URL に設定');
}

/**
 * 医療機関情報を一括登録（任意、Config シートに直接書いてもよい）
 *
 * 使い方：値を編集して保存→実行
 */
function setInstitution() {
  // ===== ▼▼ 値を書き込む ▼▼ =====
  var INSTITUTION_NAME = '〇〇内科クリニック';
  var INSTITUTION_ADDR = '〇〇県〇〇市〇〇町1-2-3 〇〇ビル';
  var INSTITUTION_TEL  = '03-0000-0000';
  var INSTITUTION_FAX  = '03-0000-0001';
  // ===== ▲▲ 値を書き込む ▲▲ =====

  saveConfig('INSTITUTION_NAME', INSTITUTION_NAME);
  saveConfig('INSTITUTION_ADDR', INSTITUTION_ADDR);
  saveConfig('INSTITUTION_TEL',  INSTITUTION_TEL);
  saveConfig('INSTITUTION_FAX',  INSTITUTION_FAX);
  Logger.log('医療機関情報を登録しました。');
}

/* ========== Web App ========== */

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var action = params.action || 'form';

  // 各ライブシートのbound scriptから呼ばれるPDF出力エンドポイント
  if (action === 'exportPdf') {
    return handleExportPdfRequest_(params.sheetId);
  }

  // デフォルト：書類作成フォーム
  var config = getConfig();
  if (!config.SETUP_DONE) {
    return HtmlService.createHtmlOutput('<h3>初期設定が完了していません。</h3><p>Apps Scriptエディタから initialSetup() / setTemplateId() / setLiveFolderId() を実行してください。</p>');
  }
  if (!config.TPL_SS_ID || !config.LIVE_FOLDER_ID) {
    return HtmlService.createHtmlOutput('<h3>テンプレSSまたは保存先フォルダのIDが未設定です。</h3>');
  }

  var template = HtmlService.createTemplateFromFile('index');
  template.docType = params.docType || 'shujii';
  template.initialPatientJson = JSON.stringify(params);
  return template.evaluate()
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setTitle('書類作成 — 〇〇内科クリニック');
}

/* ========== PDF出力エンドポイント（bound script から呼ばれる） ========== */

/**
 * ライブシートのbound scriptから新タブで呼ばれる。
 * sheetIdのスプレッドシートを Drive Export URL でPDF化し、親フォルダに保存する。
 *
 * ここに全てのPDF生成ロジックを集約しているため、ページ設定の修正は
 * 中央GASのデプロイ更新だけで全ライブシートに即時反映される
 * （bound script側を再修正する必要はない）。
 */
function handleExportPdfRequest_(sheetId) {
  if (!sheetId) return htmlErrorPage_('sheetIdが指定されていません');

  try {
    var ss = SpreadsheetApp.openById(sheetId);
    var meta = readMetaFromSheet_(ss);
    if (!meta.patientName || !meta.docLabel) {
      return htmlErrorPage_('メタデータがありません。このライブシートは中央書類作成アプリ経由で作成されている必要があります。');
    }

    // _meta シートが見えるとPDFに含まれてしまうので念のため hidden 化
    var metaSheet = ss.getSheetByName('_meta');
    if (metaSheet && !metaSheet.isSheetHidden()) {
      metaSheet.hideSheet();
      SpreadsheetApp.flush();
    }

    // 保存先 = ライブシートの親フォルダ
    var parents = DriveApp.getFileById(sheetId).getParents();
    if (!parents.hasNext()) return htmlErrorPage_('親フォルダが見つかりません');
    var folder = parents.next();

    // ファイル名（同日複数回出力時の重複回避付き）
    var dateStr = Utilities.formatDate(new Date(), 'JST', 'yyyyMMdd');
    var pdfName = meta.patientName + '_' + dateStr + '_' + meta.docLabel + '.pdf';
    var finalName = uniqueFileNameInFolder_(folder, pdfName);

    // PDF生成（Drive Export URL：A4・余白小・「ページに合わせる」スケーリング強制）
    var pdfBlob = exportSpreadsheetAsPdf_(sheetId, finalName);

    // 保存
    var pdfFile = folder.createFile(pdfBlob);

    return htmlSuccessPage_(pdfFile, folder, meta);
  } catch (err) {
    return htmlErrorPage_('PDF出力エラー：' + err.toString());
  }
}

/**
 * Drive Export URL でPDFを生成する。
 *   - A4縦・余白0.2インチ・「ページに合わせる」スケーリング（scale=4）
 *   - グリッド線・シート名・ページ番号なし
 *   - 主治医意見書（表＋裏の2シート）の場合は自然に2ページPDFになる
 *
 * このロジックを修正したら中央GASを再デプロイ。bound script側は変更不要。
 */
function exportSpreadsheetAsPdf_(ssId, fileName) {
  var url = 'https://docs.google.com/spreadsheets/d/' + ssId + '/export'
    + '?format=pdf'
    + '&size=A4'
    + '&portrait=true'
    + '&scale=4'
    + '&top_margin=0.2'
    + '&bottom_margin=0.2'
    + '&left_margin=0.2'
    + '&right_margin=0.2'
    + '&gridlines=false'
    + '&printtitle=false'
    + '&sheetnames=false'
    + '&pagenum=false'
    + '&fzr=false'
    + '&horizontal_alignment=CENTER'
    + '&vertical_alignment=TOP';

  var response = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });

  var code = response.getResponseCode();
  if (code !== 200) {
    throw new Error('Drive Export 失敗（HTTP ' + code + '）：' + response.getContentText().substring(0, 200));
  }
  return response.getBlob().setName(fileName);
}

function readMetaFromSheet_(ss) {
  var meta = {};
  var sheet = ss.getSheetByName('_meta');
  if (!sheet) return meta;
  var lastRow = sheet.getLastRow();
  if (lastRow < 1) return meta;
  var data = sheet.getRange(1, 1, lastRow, 2).getValues();
  for (var i = 0; i < data.length; i++) {
    if (data[i][0]) meta[String(data[i][0])] = String(data[i][1] || '');
  }
  return meta;
}

function uniqueFileNameInFolder_(folder, baseName) {
  var existing = {};
  var iter = folder.getFiles();
  while (iter.hasNext()) existing[iter.next().getName()] = true;
  if (!existing[baseName]) return baseName;
  var dotIdx = baseName.lastIndexOf('.');
  var stem = dotIdx > 0 ? baseName.substring(0, dotIdx) : baseName;
  var ext = dotIdx > 0 ? baseName.substring(dotIdx) : '';
  for (var n = 2; n <= 99; n++) {
    var candidate = stem + ' (' + n + ')' + ext;
    if (!existing[candidate]) return candidate;
  }
  return stem + '_' + new Date().getTime() + ext;
}

function htmlSuccessPage_(pdfFile, folder, meta) {
  var body = ''
    + '<!DOCTYPE html><html><head><meta charset="UTF-8">'
    + '<title>PDF出力完了</title>'
    + '<style>body{font-family:"Helvetica Neue",Arial,"Hiragino Kaku Gothic ProN",sans-serif;background:#f1f5f9;margin:0;padding:40px;}'
    + '.card{background:#fff;max-width:560px;margin:0 auto;padding:32px;border-radius:10px;border:1px solid #e2e8f0;}'
    + 'h2{color:#1e6f5c;margin-top:0;}'
    + '.row{margin:14px 0;font-size:14px;}'
    + '.muted{color:#64748b;font-size:12px;}'
    + '.btn{display:inline-block;padding:10px 20px;background:#1e6f5c;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;margin-right:8px;margin-top:8px;}'
    + '.btn.secondary{background:#fff;color:#1e6f5c;border:1px solid #1e6f5c;}'
    + '</style></head><body>'
    + '<div class="card">'
    + '<h2>✅ PDFを保存しました</h2>'
    + '<div class="row"><strong>患者：</strong>' + escHtml_(meta.patientName) + '</div>'
    + '<div class="row"><strong>書類：</strong>' + escHtml_(meta.docLabel) + '</div>'
    + '<div class="row"><strong>ファイル：</strong>' + escHtml_(pdfFile.getName()) + '</div>'
    + '<div class="row"><a class="btn" href="' + pdfFile.getUrl() + '" target="_blank">PDFを開く</a>'
    + '<a class="btn secondary" href="' + folder.getUrl() + '" target="_blank">患者フォルダを開く</a></div>'
    + '<p class="muted">このタブは閉じて、ライブシートのタブで編集を続けてください。</p>'
    + '</div></body></html>';
  return HtmlService.createHtmlOutput(body)
    .setTitle('PDF出力完了')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function htmlErrorPage_(message) {
  var body = ''
    + '<!DOCTYPE html><html><head><meta charset="UTF-8">'
    + '<title>PDF出力エラー</title>'
    + '<style>body{font-family:sans-serif;background:#fef2f2;margin:0;padding:40px;}'
    + '.card{background:#fff;max-width:560px;margin:0 auto;padding:32px;border-radius:10px;border:1px solid #fca5a5;}'
    + 'h2{color:#b91c1c;margin-top:0;}'
    + '.msg{padding:14px;background:#fee2e2;border-radius:6px;font-family:monospace;font-size:13px;white-space:pre-wrap;word-break:break-all;}'
    + '</style></head><body>'
    + '<div class="card"><h2>⚠️ PDF出力エラー</h2>'
    + '<div class="msg">' + escHtml_(message) + '</div>'
    + '</div></body></html>';
  return HtmlService.createHtmlOutput(body).setTitle('PDF出力エラー');
}

function escHtml_(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ========== Config ========== */

function getConfig() {
  var settings = {
    SETUP_DONE: '', INSTITUTION_NAME: '', INSTITUTION_ADDR: '',
    INSTITUTION_TEL: '', INSTITUTION_FAX: '', GEMINI_API_KEY: '',
    TPL_SS_ID: '', LIVE_FOLDER_ID: ''
  };
  try {
    var sheet = getSS().getSheetByName('Config');
    if (!sheet) return settings;
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (settings.hasOwnProperty(data[i][0])) settings[data[i][0]] = data[i][1];
    }
  } catch (e) {}
  return settings;
}

function saveConfig(key, value) {
  var sheet = getSS().getSheetByName('Config');
  if (!sheet) {
    sheet = getSS().insertSheet('Config');
    sheet.appendRow(['Key', 'Value']);
  }
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === key) { sheet.getRange(i + 1, 2).setValue(value); return; }
  }
  sheet.appendRow([key, value]);
}

/* ========== Sheet ensure helpers ========== */

function ensurePatientsSheet() {
  var sheet = getSS().getSheetByName('Patients');
  if (!sheet) {
    sheet = getSS().insertSheet('Patients');
    sheet.appendRow([
      'ID','Name','Kana','Gender','BirthEra','BirthY','BirthM','BirthD','Age',
      'Zip','Address','Tel','InsurerNo','InsuredNo','DigikarPatientId'
    ]);
  } else if (sheet.getLastColumn() < 15) {
    sheet.getRange(1, 15).setValue('DigikarPatientId');
  }
  return sheet;
}

function ensureDoctorsSheet() {
  var sheet = getSS().getSheetByName('Doctors');
  if (!sheet) {
    sheet = getSS().insertSheet('Doctors');
    sheet.appendRow(['ID', 'Name']);
  }
  return sheet;
}

function ensureLiveSheetsSheet() {
  var sheet = getSS().getSheetByName('LiveSheets');
  if (!sheet) {
    sheet = getSS().insertSheet('LiveSheets');
    sheet.appendRow(['PatientID', 'DocType', 'FileID', 'FolderID', 'CreatedAt', 'UpdatedAt']);
  }
  return sheet;
}

/* ========== Master Data API（クライアント呼び出し用） ========== */

function getMasterData() {
  try {
    var config = getConfig();
    var docSheet = ensureDoctorsSheet();
    var doctors = [];
    if (docSheet.getLastRow() >= 2) {
      doctors = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, 2).getDisplayValues()
        .filter(function (r) { return r[0] && r[1]; })
        .map(function (r) { return { id: String(r[0]), name: String(r[1]) }; });
    }
    var patSheet = ensurePatientsSheet();
    var patients = [];
    if (patSheet.getLastRow() >= 2) {
      patients = patSheet.getRange(2, 1, patSheet.getLastRow() - 1, patSheet.getLastColumn()).getDisplayValues()
        .filter(function (r) { return r[0] && r[1]; })
        .map(function (r) {
          return {
            id: String(r[0]), name: String(r[1]), kana: String(r[2] || ''),
            gender: String(r[3] || ''), birthEra: String(r[4] || ''),
            birthY: String(r[5] || ''), birthM: String(r[6] || ''),
            birthD: String(r[7] || ''), age: String(r[8] || ''),
            zip: String(r[9] || ''), address: String(r[10] || ''),
            tel: String(r[11] || ''), insurerNo: String(r[12] || ''),
            insuredNo: String(r[13] || ''),
            digikarId: String(r[14] || '')
          };
        });
    }
    return JSON.stringify({
      status: 'SUCCESS', patients: patients, doctors: doctors,
      config: {
        institutionName: config.INSTITUTION_NAME,
        institutionAddr: config.INSTITUTION_ADDR,
        institutionTel: config.INSTITUTION_TEL,
        institutionFax: config.INSTITUTION_FAX
      }
    });
  } catch (e) {
    return JSON.stringify({ status: 'ERROR', message: e.toString() });
  }
}

/**
 * 履歴 = 患者フォルダ内のPDFファイル名一覧（書類タイプでフィルタ）
 */
function getHistory(patientId, docType) {
  try {
    var def = DOC_TYPES[docType];
    if (!def) return JSON.stringify([]);
    var live = findLiveSheet_(patientId, docType);
    if (!live) return JSON.stringify([]);
    var folder = DriveApp.getFolderById(live.folderId);
    var pdfIter = folder.getFilesByType(MimeType.PDF);
    var entries = [];
    while (pdfIter.hasNext()) {
      var pdf = pdfIter.next();
      var name = pdf.getName();
      // ファイル名規約：氏名_yyyymmdd_書類名.pdf
      if (name.indexOf(def.label) >= 0) {
        entries.push({
          name: name,
          url: pdf.getUrl(),
          createdAt: pdf.getDateCreated().toISOString()
        });
      }
    }
    entries.sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
    return JSON.stringify(entries);
  } catch (e) {
    return JSON.stringify({ error: e.toString() });
  }
}

/* ========== Patient ensure ========== */

function ensurePatient_(form) {
  var patSheet = ensurePatientsSheet();

  // 既存IDがあればそれを使う
  if (form.patientId) {
    // digikarId が新規で渡されてかつ既存行に未設定なら埋める
    if (form.digikarId) {
      var rows = patSheet.getDataRange().getValues();
      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][0]) === String(form.patientId) && !rows[i][14]) {
          patSheet.getRange(i + 1, 15).setValue(String(form.digikarId));
          break;
        }
      }
    }
    return form.patientId;
  }

  // digikarId で既存マッチを探す
  if (form.digikarId) {
    var rows2 = patSheet.getDataRange().getValues();
    for (var j = 1; j < rows2.length; j++) {
      if (String(rows2[j][14]) === String(form.digikarId)) return String(rows2[j][0]);
    }
  }

  // 新規作成
  if (!form.patientName) throw new Error('患者氏名が未入力です。');
  var patientId = 'pat_' + new Date().getTime();
  patSheet.appendRow([
    patientId, form.patientName || '', form.patientKana || '',
    form.gender || '', form.birthEra || '',
    form.birthY || '', form.birthM || '', form.birthD || '',
    form.age || '', form.zip || '', form.address || '',
    form.tel || '', form.insurerNo || '', form.insuredNo || '',
    form.digikarId || ''
  ]);
  return patientId;
}

/* ========== LiveSheet 管理 ========== */

function findLiveSheet_(patientId, docType) {
  var sheet = ensureLiveSheetsSheet();
  if (sheet.getLastRow() < 2) return null;
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getDisplayValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === String(patientId) && String(data[i][1]) === String(docType)) {
      return {
        row: i + 2,
        patientId: data[i][0], docType: data[i][1],
        fileId: data[i][2], folderId: data[i][3],
        createdAt: data[i][4], updatedAt: data[i][5]
      };
    }
  }
  return null;
}

function upsertLiveSheet_(patientId, docType, fileId, folderId, isNew) {
  var sheet = ensureLiveSheetsSheet();
  var nowStr = Utilities.formatDate(new Date(), 'JST', 'yyyy-MM-dd HH:mm:ss');
  if (isNew) {
    sheet.appendRow([patientId, docType, fileId, folderId, nowStr, nowStr]);
  } else {
    var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getDisplayValues();
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]) === String(patientId) && String(data[i][1]) === String(docType)) {
        sheet.getRange(i + 2, 6).setValue(nowStr);
        return;
      }
    }
  }
}

/* ========== メインAPI（クライアントから呼ばれる） ========== */

/**
 * フォームから呼ばれる「シートを開く」のメイン処理。
 * 1) 患者を確定（既存マッチ or 新規）
 * 2) ライブシートを取得 or 新規作成
 * 3) 既存の場合は日付プレースホルダを今日へ更新
 * 4) シートのURLを返す → クライアント側で新タブを開く
 */
function openOrCreateLiveSheet(form) {
  try {
    var docType = form.docType;
    var def = DOC_TYPES[docType];
    if (!def) throw new Error('未知の書類タイプ：' + docType);

    var config = getConfig();
    if (!config.TPL_SS_ID) throw new Error('テンプレSS ID 未設定');
    if (!config.LIVE_FOLDER_ID) throw new Error('保存先フォルダID 未設定');

    var patientId = ensurePatient_(form);
    var patientName = form.patientName;

    var existing = findLiveSheet_(patientId, docType);
    var fileId, folderId;

    if (existing) {
      fileId = existing.fileId;
      folderId = existing.folderId;
      updateDateInLiveSheet_(fileId);
      upsertLiveSheet_(patientId, docType, fileId, folderId, false);
    } else {
      var created = createLiveSheet_(patientId, patientName, docType, def, form, config);
      fileId = created.fileId;
      folderId = created.folderId;
      upsertLiveSheet_(patientId, docType, fileId, folderId, true);
    }

    return JSON.stringify({
      status: 'SUCCESS',
      patientId: patientId,
      fileId: fileId,
      sheetUrl: 'https://docs.google.com/spreadsheets/d/' + fileId + '/edit',
      isNew: !existing
    });
  } catch (e) {
    return JSON.stringify({ status: 'ERROR', message: e.toString() });
  }
}

/**
 * テンプレSSをコピー → 不要シート削除 → ヘッダ埋込 → 患者フォルダへ
 */
function createLiveSheet_(patientId, patientName, docType, def, form, config) {
  // 1. 患者フォルダ取得 or 作成
  var rootFolder = DriveApp.getFolderById(config.LIVE_FOLDER_ID);
  var folderName = '患者_' + patientName + '_' + patientId;
  var folder = null;
  var folderIter = rootFolder.getFoldersByName(folderName);
  if (folderIter.hasNext()) folder = folderIter.next();
  else folder = rootFolder.createFolder(folderName);

  // 2. テンプレSSコピー
  var fileName = patientName + '_' + def.label;
  var copy = DriveApp.getFileById(config.TPL_SS_ID).makeCopy(fileName, folder);
  var ss = SpreadsheetApp.openById(copy.getId());

  // 3. 対象シートが全て存在することを確認
  var keepNames = def.templateSheetNames;
  keepNames.forEach(function (name) {
    if (!ss.getSheetByName(name)) {
      throw new Error('テンプレSSにシート「' + name + '」が見つかりません。');
    }
  });

  // 4. 不要シート削除（対象シート以外を削除。_meta は後で追加）
  var allSheets = ss.getSheets();
  for (var i = allSheets.length - 1; i >= 0; i--) {
    if (keepNames.indexOf(allSheets[i].getName()) < 0) {
      ss.deleteSheet(allSheets[i]);
    }
  }

  // 5. ヘッダプレースホルダを各シートで置換
  var replacements = buildHeaderReplacements_(form, patientName, config);
  keepNames.forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    Object.keys(replacements).forEach(function (key) {
      sheet.createTextFinder('{{' + key + '}}')
        .matchEntireCell(false)
        .replaceAllWith(String(replacements[key] == null ? '' : replacements[key]));
    });
  });

  // 6. _meta シートを追加（PDF出力時にbound scriptが参照）
  var metaSheet = ss.insertSheet('_meta');
  metaSheet.getRange(1, 1, 5, 2).setValues([
    ['patientName', patientName],
    ['patientId', patientId],
    ['docType', docType],
    ['docLabel', def.label],
    ['createdAt', Utilities.formatDate(new Date(), 'JST', 'yyyy-MM-dd HH:mm:ss')]
  ]);
  metaSheet.hideSheet();

  SpreadsheetApp.flush();
  return { fileId: copy.getId(), folderId: folder.getId() };
}

function updateDateInLiveSheet_(fileId) {
  var ss = SpreadsheetApp.openById(fileId);
  var todayJp = formatJpDate_(new Date());
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var s = sheets[i];
    if (s.getName() === '_meta') continue;
    // 既存日付（令和XX年XX月XX日／平成／昭和）→ 今日に置換
    ['令和', '平成', '昭和'].forEach(function (era) {
      s.createTextFinder(era + '\\d{2}年\\d{2}月\\d{2}日')
        .useRegularExpression(true)
        .replaceAllWith(todayJp);
    });
    // {{recordDate}} がまだ残っていたら今日に置換（万一）
    s.createTextFinder('{{recordDate}}').replaceAllWith(todayJp);
  }
  SpreadsheetApp.flush();
}

/* ========== Header Replacements ========== */

function buildHeaderReplacements_(form, patientName, config) {
  var birthDateText = '';
  if (form.birthEra && form.birthY && form.birthM && form.birthD) {
    birthDateText = form.birthEra
      + ('0' + form.birthY).slice(-2) + '年'
      + ('0' + form.birthM).slice(-2) + '月'
      + ('0' + form.birthD).slice(-2) + '日';
  } else if (form.birthY && form.birthM && form.birthD) {
    // 西暦のみ → 和暦変換
    birthDateText = formatJpDate_(new Date(parseInt(form.birthY, 10), parseInt(form.birthM, 10) - 1, parseInt(form.birthD, 10)));
  }

  var doctorName = '';
  if (form.doctorId) {
    var docSheet = ensureDoctorsSheet();
    if (docSheet.getLastRow() >= 2) {
      var docData = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, 2).getDisplayValues();
      for (var i = 0; i < docData.length; i++) {
        if (String(docData[i][0]) === String(form.doctorId)) { doctorName = docData[i][1]; break; }
      }
    }
  }

  return {
    recordDate: formatJpDate_(new Date()),
    patientName: patientName || '',
    patientKana: form.patientKana || '',
    patientZip: form.zip || '',
    patientAddress: form.address || '',
    patientTel: form.tel || '',
    birthDate: birthDateText,
    age: form.age || '',
    gender: form.gender || '',
    doctorName: doctorName,
    institutionName: config.INSTITUTION_NAME || '',
    institutionAddr: config.INSTITUTION_ADDR || '',
    institutionTel: config.INSTITUTION_TEL || '',
    institutionFax: config.INSTITUTION_FAX || '',
    visitCount: form.visitCount || '',
    // 訪問看護指示書 期間プレースホルダ（未入力なら空のまま）
    vnFrom: form.vnFrom || '',
    vnTo: form.vnTo || '',
    ivFrom: form.ivFrom || '',
    ivTo: form.ivTo || ''
  };
}

/* ========== JP Date util ========== */

function formatJpDate_(input) {
  if (!input) return '';
  var d;
  if (input instanceof Date) d = input;
  else {
    var m = String(input).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return String(input);
    d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  }
  var y = d.getFullYear(), mo = d.getMonth() + 1, da = d.getDate();
  var era = '令和', eraY = y - 2018;
  if (y < 2019) {
    era = '平成'; eraY = y - 1988;
    if (y < 1989) { era = '昭和'; eraY = y - 1925; }
  }
  return era + ('0' + eraY).slice(-2) + '年' + ('0' + mo).slice(-2) + '月' + ('0' + da).slice(-2) + '日';
}
