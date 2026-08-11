/* ================================================================
 *  訪問看護指示書作成システム — Code.gs
 *  Standalone GAS（共有スプレッドシートに openById で接続）
 * ================================================================ */

// 共有スプレッドシートID は ScriptProperties で管理。
// 初回起動時に「初期設定」メニューから登録する。
function getSharedSsId_() {
  return PropertiesService.getScriptProperties().getProperty('SHARED_SS_ID') || '';
}
function setSharedSsId_(id) {
  PropertiesService.getScriptProperties().setProperty('SHARED_SS_ID', id);
}

function getSS() {
  var id = getSharedSsId_();
  if (!id) throw new Error('SHARED_SS_ID未設定。初期設定を実行してください。');
  return SpreadsheetApp.openById(id);
}

/* ========== Setup ========== */

function onOpen() {
  // standalone なのでメニュー追加は不可。setupウィザードはdoGet分岐＋手動関数で代替。
  // ただし共有SSにバインドして使う場合に備えて呼んでおく
  try {
    var ui = SpreadsheetApp.getUi();
    ui.createMenu('★訪問看護指示書')
      .addItem('ツールを起動', 'openApp')
      .addSeparator()
      .addItem('初期設定（共有SSと医師登録）', 'initialSetup')
      .addItem('テンプレートID登録', 'setTemplateId')
      .addItem('Gemini APIキーの登録', 'setApiKey')
      .addToUi();
  } catch (e) {}
}

function doGet(e) {
  var config = getConfig();
  if (!config.SETUP_DONE) {
    return HtmlService.createHtmlOutput(
      '<h3>初期設定が完了していません。</h3>'
      + '<p>Apps Scriptエディタから initialSetup() を実行してください。</p>'
    );
  }
  var template = HtmlService.createTemplateFromFile('index');
  template.initialPatientJson = (e && e.parameter) ? JSON.stringify(e.parameter) : '{}';
  return template.evaluate()
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setTitle('訪問看護指示書作成');
}

function openApp() {
  var html = HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setWidth(1100)
    .setHeight(900)
    .setTitle('訪問看護指示書作成');
  SpreadsheetApp.getUi().showModalDialog(html, ' ');
}

/**
 * 初期設定：共有SS IDを ScriptProperties に登録 + Configシートを準備
 */
function initialSetup() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('共有スプレッドシートID',
    '〇〇内科_文書作成 スプレッドシートのIDを入力してください。\nURLの /d/【ここ】/edit の部分。',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var id = res.getResponseText().trim();
  if (!id) { ui.alert('IDが入力されていません。'); return; }
  try {
    var ss = SpreadsheetApp.openById(id);
    ss.getName(); // verify access
  } catch (e) {
    ui.alert('スプレッドシートを開けませんでした：' + e.message);
    return;
  }
  setSharedSsId_(id);
  saveConfig('SETUP_DONE', 'TRUE');
  ui.alert('共有SSを登録しました。続いて「テンプレートID登録」も行ってください。');
}

function setTemplateId() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('訪問看護指示書テンプレートID',
    'Drive上の Google Sheets テンプレート（05_訪問看護指示書_様式16）のIDを入力してください。',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  saveConfig('TPL_VN_ORDER', res.getResponseText().trim());
  ui.alert('テンプレートIDを登録しました。');
}

function setApiKey() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('Gemini APIキー設定', 'Google AI Studio で取得したAPIキーを入力してください。', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var key = res.getResponseText().trim();
  if (!key) { ui.alert('APIキーが入力されていません。'); return; }
  saveConfig('GEMINI_API_KEY', key);
  ui.alert('APIキーを登録しました。');
}

/* ========== Config ========== */

function getConfig() {
  var settings = {
    SETUP_DONE: "", INSTITUTION_NAME: "", INSTITUTION_ADDR: "",
    INSTITUTION_TEL: "", INSTITUTION_FAX: "", GEMINI_API_KEY: "",
    TPL_VN_ORDER: ""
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
  var found = false;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      found = true;
      break;
    }
  }
  if (!found) sheet.appendRow([key, value]);
}

/* ========== Sheets ========== */

var COL = { ID:0, DATE:1, PATIENT_ID:2, PATIENT_NAME:3, MEMO:4, DETAIL:5, DRAFT:6 };
var NUM_COLS = 7;

function ensureLogSheet() {
  var sheet = getSS().getSheetByName('VnOrders');
  if (!sheet) {
    sheet = getSS().insertSheet('VnOrders');
    sheet.appendRow(['ID','Date','PatientID','PatientName','PrivateMemo','DetailJSON','IsDraft']);
  }
  return sheet;
}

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

/* ========== Master Data ========== */

function getMasterData() {
  try {
    var config = getConfig();
    var docSheet = getSS().getSheetByName('Doctors');
    var doctors = [];
    if (docSheet && docSheet.getLastRow() >= 2) {
      doctors = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, 2).getDisplayValues()
        .filter(function(r) { return r[0] && r[1]; })
        .map(function(r) { return { id: String(r[0]), name: String(r[1]) }; });
    }
    var patSheet = getSS().getSheetByName('Patients');
    var patients = [];
    if (patSheet && patSheet.getLastRow() >= 2) {
      patients = patSheet.getRange(2, 1, patSheet.getLastRow() - 1, patSheet.getLastColumn()).getDisplayValues()
        .filter(function(r) { return r[0] && r[1]; })
        .map(function(r) {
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
      status: "SUCCESS", patients: patients, doctors: doctors, config: {
        institutionName: config.INSTITUTION_NAME,
        institutionAddr: config.INSTITUTION_ADDR,
        institutionTel: config.INSTITUTION_TEL,
        institutionFax: config.INSTITUTION_FAX
      }
    });
  } catch (e) {
    return JSON.stringify({ status: "ERROR", message: e.toString() });
  }
}

/* ========== History ========== */

function getHistory(patientId) {
  try {
    var sheet = getSS().getSheetByName('VnOrders');
    if (!sheet || sheet.getLastRow() < 2) return JSON.stringify([]);
    var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, NUM_COLS).getDisplayValues();
    var logs = data
      .filter(function(r) { return String(r[COL.PATIENT_ID]) === String(patientId); })
      .map(function(r) {
        var detail = {};
        try { detail = JSON.parse(r[COL.DETAIL] || '{}'); } catch(e) {}
        return {
          id: r[COL.ID], date: r[COL.DATE], patientName: r[COL.PATIENT_NAME],
          privateMemo: r[COL.MEMO], detail: detail,
          isDraft: r[COL.DRAFT] === 'TRUE',
          summary: buildSummary(detail)
        };
      })
      .reverse();
    return JSON.stringify(logs);
  } catch(e) { return JSON.stringify([]); }
}

function buildSummary(d) {
  var parts = [];
  if (d.primaryDiagnosis1) parts.push(d.primaryDiagnosis1);
  if (d.primaryDiagnosis2) parts.push(d.primaryDiagnosis2);
  if (d.bedridden) parts.push('寝たきり度:' + d.bedridden);
  if (d.dementia) parts.push('認知症:' + d.dementia);
  return parts.join(' / ') || '記載なし';
}

/* ========== Save ========== */

function saveRecord(form) {
  try {
    var logSheet = ensureLogSheet();
    var patSheet = ensurePatientsSheet();

    var patientId = form.patientId;
    var patientName = form.patientName;
    if (!patientId && patientName) {
      patientId = "pat_" + new Date().getTime();
      patSheet.appendRow([
        patientId, patientName, form.patientKana || '',
        form.gender || '', form.birthEra || '',
        form.birthY || '', form.birthM || '', form.birthD || '',
        form.age || '', form.zip || '', form.address || '',
        form.tel || '', form.insurerNo || '', form.insuredNo || '',
        form.digikarId || ''
      ]);
    } else if (patientId && form.digikarId) {
      var allRows = patSheet.getDataRange().getValues();
      for (var pi = 1; pi < allRows.length; pi++) {
        if (String(allRows[pi][0]) === String(patientId) && !allRows[pi][14]) {
          patSheet.getRange(pi + 1, 15).setValue(String(form.digikarId));
          break;
        }
      }
    }
    if (!patientId) throw new Error("患者名未入力");

    var detail = {};
    var skipKeys = ['patientId', 'patientName', 'privateMemo', 'recordId', 'isDraft', 'digikarId'];
    for (var key in form) {
      if (skipKeys.indexOf(key) < 0) detail[key] = form[key];
    }

    var doctorName = "";
    if (form.doctorId) {
      var docSheet = getSS().getSheetByName('Doctors');
      if (docSheet && docSheet.getLastRow() >= 2) {
        var docData = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, 2).getDisplayValues();
        for (var di = 0; di < docData.length; di++) {
          if (String(docData[di][0]) === String(form.doctorId)) { doctorName = docData[di][1]; break; }
        }
      }
    }
    detail.doctorId = form.doctorId || '';
    detail.doctorName = doctorName;

    var pdfBase64 = "";
    var fileName = Utilities.formatDate(new Date(), "JST", "yyyyMMdd") + "_" + patientName + "_訪問看護指示書";

    if (!form.isDraft) {
      var config = getConfig();
      if (!config.TPL_VN_ORDER) {
        throw new Error("テンプレートIDが未設定です。Apps Scriptで setTemplateId() を実行してください。");
      }
      var replacements = buildVnOrderReplacements_(form, detail, doctorName, config, patientName);
      var pdfBlob = generatePdfFromTemplate(config.TPL_VN_ORDER, replacements, fileName);
      pdfBase64 = Utilities.base64Encode(pdfBlob.getBytes());
    }

    var id = form.recordId;
    var isNew = !id;
    if (isNew) id = Utilities.getUuid();
    var dateStr = Utilities.formatDate(new Date(), "JST", "yyyy/MM/dd");
    var rowData = [id, dateStr, patientId, patientName,
                   form.privateMemo || '', JSON.stringify(detail),
                   form.isDraft ? 'TRUE' : 'FALSE'];
    if (isNew) {
      logSheet.appendRow(rowData);
    } else {
      var allData = logSheet.getDataRange().getValues();
      var foundRow = -1;
      for (var j = 1; j < allData.length; j++) {
        if (String(allData[j][0]) === String(id)) { foundRow = j + 1; break; }
      }
      if (foundRow > 0) logSheet.getRange(foundRow, 1, 1, rowData.length).setValues([rowData]);
      else logSheet.appendRow(rowData);
    }

    return JSON.stringify({
      status: "SUCCESS",
      message: form.isDraft ? "下書き保存しました。" : "指示書の作成が完了しました。",
      pdfBase64: pdfBase64, fileName: fileName + ".pdf", id: id
    });
  } catch(e) {
    return JSON.stringify({ status: "ERROR", message: "エラー: " + e.message });
  }
}

/* ========== Phase B: テンプレ方式PDF用 ==========
 * 訪問看護指示書テンプレート（05_訪問看護指示書_様式16）への
 * フォーム値マッピング。Phase B.1 はヘッダ + 主要本文（傷病名・現状・期間）。
 * チェックボックス系（寝たきり度、認知症ランク、装着医療機器など）は Phase C で対応。
 */
function buildVnOrderReplacements_(form, detail, doctorName, config, patientName) {
  function jp(s) { return (typeof formatJpDate === 'function') ? formatJpDate(s) : (s || ''); }

  var birthDateText = '';
  if (form.birthEra && form.birthY && form.birthM && form.birthD) {
    birthDateText = form.birthEra + ('0' + form.birthY).slice(-2) + '年'
                  + ('0' + form.birthM).slice(-2) + '月'
                  + ('0' + form.birthD).slice(-2) + '日';
  }

  return {
    // ── ヘッダ ──
    recordDate:      jp(new Date()),
    patientName:     patientName || '',
    patientKana:     form.patientKana || '',
    patientAddress:  form.address || '',
    patientTel:      form.tel || '',
    birthDate:       birthDateText,
    age:             form.age || '',
    doctorName:      doctorName || '',
    institutionName: config.INSTITUTION_NAME || '',
    institutionAddr: config.INSTITUTION_ADDR || '',
    institutionTel:  config.INSTITUTION_TEL || '',
    institutionFax:  config.INSTITUTION_FAX || '',
    // ── 指示期間 ──
    vnFrom:          jp(form.vnFrom),
    vnTo:            jp(form.vnTo),
    ivFrom:          jp(form.ivFrom),
    ivTo:            jp(form.ivTo),
    // ── 本文（Phase B.5 でテンプレ側にもセル追加） ──
    primaryDiagnosis1: form.primaryDiagnosis1 || '',
    primaryDiagnosis2: form.primaryDiagnosis2 || '',
    primaryDiagnosis3: form.primaryDiagnosis3 || '',
    currentStatus:    form.currentStatus || '',
    medications:      form.medications || '',
    careNotesI:       form.careNotesI || '',
    rehabContent:     form.rehabContent || '',
    bedsoreCare:      form.bedsoreCare || '',
    deviceManagement: form.deviceManagement || '',
    otherNotes:       form.otherNotes || '',
    ivInstructions:   form.ivInstructions || '',
    emergencyContact: form.emergencyContact || '',
    absenceResponse:  form.absenceResponse || '',
    specialNotes:     form.specialNotes || ''
    // チェックボックス系（chk_bedrest_J1 等）は Phase C 追加
  };
}
