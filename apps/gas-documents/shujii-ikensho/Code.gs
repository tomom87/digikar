/* ================================================================
 *  主治医意見書作成システム — Code.gs
 *  Google Sheets + Apps Script
 * ================================================================ */

/* ========== Setup ========== */

function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu('★主治医意見書')
    .addItem('ツールを起動', 'openApp')
    .addSeparator()
    .addItem('初期設定（医療機関情報）', 'initialSetup')
    .addItem('医師を追加', 'addDoctor')
    .addItem('Gemini APIキーの登録', 'setApiKey')
    .addToUi();
}

function onInstall(e) { onOpen(e); }

function doGet(e) {
  var config = getConfig();
  if (!config.SETUP_DONE) {
    return HtmlService.createHtmlOutput(
      '<h3>初期設定が完了していません。</h3>'
      + '<p>スプレッドシートに戻り、メニューの「★主治医意見書」から初期設定を行ってください。</p>'
    );
  }
  // dr-extension からのクエリ（digikarId, name, kana, gender, birthEra, birthY, birthM, birthD, age, zip, address, tel, insurerNo, insuredNo）を受け取り、
  // index.html 側で初期値として流し込む。クエリなしで開いた場合は空オブジェクトを渡す。
  var template = HtmlService.createTemplateFromFile('index');
  template.initialPatientJson = (e && e.parameter) ? JSON.stringify(e.parameter) : '{}';
  return template.evaluate()
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setTitle('主治医意見書作成');
}

function getSS() { return SpreadsheetApp.getActiveSpreadsheet(); }

function openApp() {
  var config = getConfig();
  if (!config.SETUP_DONE) { initialSetup(); return; }
  var html = HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setWidth(1100)
    .setHeight(900)
    .setTitle('主治医意見書作成');
  SpreadsheetApp.getUi().showModalDialog(html, ' ');
}

function initialSetup() {
  var ui = SpreadsheetApp.getUi();

  var instRes = ui.prompt('医療機関名', '医療機関名を入力してください。', ui.ButtonSet.OK_CANCEL);
  if (instRes.getSelectedButton() !== ui.Button.OK) return;
  saveConfig('INSTITUTION_NAME', instRes.getResponseText().trim());

  var addrRes = ui.prompt('医療機関所在地', '医療機関の所在地を入力してください。', ui.ButtonSet.OK_CANCEL);
  if (addrRes.getSelectedButton() === ui.Button.OK) {
    saveConfig('INSTITUTION_ADDR', addrRes.getResponseText().trim());
  }

  var telRes = ui.prompt('電話番号', '医療機関の電話番号を入力してください。', ui.ButtonSet.OK_CANCEL);
  if (telRes.getSelectedButton() === ui.Button.OK) {
    saveConfig('INSTITUTION_TEL', telRes.getResponseText().trim());
  }

  var faxRes = ui.prompt('FAX番号', '医療機関のFAX番号を入力してください。', ui.ButtonSet.OK_CANCEL);
  if (faxRes.getSelectedButton() === ui.Button.OK) {
    saveConfig('INSTITUTION_FAX', faxRes.getResponseText().trim());
  }

  // Doctors シートがなければ作成
  ensureDoctorsSheet();

  saveConfig('SETUP_DONE', 'TRUE');
  ui.alert('医療機関設定完了！\n次に「★主治医意見書」→「医師を追加」で医師を登録してください。');
}

function addDoctor() {
  var ui = SpreadsheetApp.getUi();
  var nameRes = ui.prompt('医師追加', '追加する医師の氏名を入力してください。', ui.ButtonSet.OK_CANCEL);
  if (nameRes.getSelectedButton() !== ui.Button.OK) return;
  var name = nameRes.getResponseText().trim();
  if (!name) { ui.alert('氏名が入力されていません。'); return; }

  var sheet = ensureDoctorsSheet();
  var id = "doc_" + new Date().getTime();
  sheet.appendRow([id, name]);
  ui.alert('医師「' + name + '」を登録しました。');
}

function ensureDoctorsSheet() {
  var sheet = getSS().getSheetByName('Doctors');
  if (!sheet) {
    sheet = getSS().insertSheet('Doctors');
    sheet.appendRow(['ID', 'Name']);
  }
  return sheet;
}

function setApiKey() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('Gemini APIキー設定', 'Google AI Studioで取得したAPIキーを入力してください。', ui.ButtonSet.OK_CANCEL);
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
    // Phase B: テンプレ方式PDF生成用
    PDF_METHOD: "",      // "template" でテンプレ方式、それ以外は legacy HTML 方式
    TPL_SHUJII: ""       // 主治医意見書テンプレートのSheets ID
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

/* ========== Column constants ========== */

var COL = { ID:0, DATE:1, PATIENT_ID:2, PATIENT_NAME:3, MEMO:4, DETAIL:5, DRAFT:6 };
var NUM_COLS = 7;

function ensureLogSheet() {
  var sheet = getSS().getSheetByName('Opinions');
  if (!sheet) {
    sheet = getSS().insertSheet('Opinions');
    sheet.appendRow(['ID','Date','PatientID','PatientName','PrivateMemo','DetailJSON','IsDraft']);
  }
  return sheet;
}

// Patientsシートの存在保証＋DigikarPatientId列（15列目）の保証。
// dr-extensionから渡されたデジカル内部IDを保存して、次回以降の自動マッチに使う。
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

    // Doctors
    var docSheet = getSS().getSheetByName('Doctors');
    var doctors = [];
    if (docSheet && docSheet.getLastRow() >= 2) {
      doctors = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, 2).getDisplayValues()
        .filter(function(r) { return r[0] && r[1]; })
        .map(function(r) { return { id: String(r[0]), name: String(r[1]) }; });
    }

    // Patients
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
    var sheet = getSS().getSheetByName('Opinions');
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
  if (d.diag1) parts.push(d.diag1);
  if (d.diag2) parts.push(d.diag2);
  if (d.adlDisability) parts.push('障害自立度:' + d.adlDisability);
  if (d.adlDementia) parts.push('認知症自立度:' + d.adlDementia);
  return parts.join(' / ') || '記載なし';
}

/* ========== Save ========== */

function saveRecord(form) {
  try {
    var logSheet = ensureLogSheet();
    var patSheet = ensurePatientsSheet();

    // Patient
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
      // 既存患者にdigikarIdが未設定なら埋める（初回dr-extension経由起動時）
      var allRows = patSheet.getDataRange().getValues();
      for (var pi = 1; pi < allRows.length; pi++) {
        if (String(allRows[pi][0]) === String(patientId) && !allRows[pi][14]) {
          patSheet.getRange(pi + 1, 15).setValue(String(form.digikarId));
          break;
        }
      }
    }
    if (!patientId) throw new Error("患者名未入力");

    // Build detail JSON (all form fields)
    var detail = {};
    var skipKeys = ['patientId', 'patientName', 'privateMemo', 'recordId', 'isDraft', 'digikarId'];
    for (var key in form) {
      if (skipKeys.indexOf(key) < 0) detail[key] = form[key];
    }

    // Resolve doctor name from Doctors sheet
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

    // PDF
    var pdfBase64 = "";
    var fileName = Utilities.formatDate(new Date(), "JST", "yyyyMMdd") + "_" + patientName + "_主治医意見書";

    if (!form.isDraft) {
      var config = getConfig();
      var pdfBlob;
      if (config.PDF_METHOD === 'template' && config.TPL_SHUJII) {
        // Phase B: テンプレ方式
        var replacements = buildShujiiReplacements_(form, detail, doctorName, config, patientName);
        pdfBlob = generatePdfFromTemplate(config.TPL_SHUJII, replacements, fileName);
      } else {
        // Legacy HTML方式（既存挙動）
        var pdfData = {
          config: {
            doctorName: doctorName,
            institutionName: config.INSTITUTION_NAME,
            institutionAddr: config.INSTITUTION_ADDR,
            institutionTel: config.INSTITUTION_TEL,
            institutionFax: config.INSTITUTION_FAX
          },
          detail: detail,
          patientName: patientName
        };
        pdfBlob = createPdfBlob_(pdfData, fileName);
      }
      pdfBase64 = Utilities.base64Encode(pdfBlob.getBytes());
    }

    // Write row
    var id = form.recordId;
    var isNew = !id;
    if (isNew) id = Utilities.getUuid();
    var dateStr = Utilities.formatDate(new Date(), "JST", "yyyy/MM/dd");

    var rowData = [
      id, dateStr, patientId, patientName,
      form.privateMemo || '', JSON.stringify(detail),
      form.isDraft ? 'TRUE' : 'FALSE'
    ];

    if (isNew) {
      logSheet.appendRow(rowData);
    } else {
      var allData = logSheet.getDataRange().getValues();
      var foundRow = -1;
      for (var j = 1; j < allData.length; j++) {
        if (String(allData[j][0]) === String(id)) { foundRow = j + 1; break; }
      }
      if (foundRow > 0) {
        logSheet.getRange(foundRow, 1, 1, rowData.length).setValues([rowData]);
      } else {
        logSheet.appendRow(rowData);
      }
    }

    return JSON.stringify({
      status: "SUCCESS",
      message: form.isDraft ? "下書き保存しました。" : "意見書の作成が完了しました。",
      pdfBase64: pdfBase64, fileName: fileName + ".pdf", id: id
    });
  } catch(e) {
    return JSON.stringify({ status: "ERROR", message: "エラー: " + e.message });
  }
}

/* ========== Phase B: テンプレ方式PDF用 ==========
 * Shujii主治医意見書テンプレート（02_主治医意見書_2026年4月改定版.xlsx）への
 * フォーム値マッピング。Phase B.1 ではヘッダフィールドのみ対応。
 * 本体フィールド（傷病名、ADL、特別な医療など）は Phase B.2 で順次追加予定。
 */
function buildShujiiReplacements_(form, detail, doctorName, config, patientName) {
  function fmtJpDate_local(s) {
    // formatJpDate is defined in templatePdf.gs
    if (typeof formatJpDate === 'function') return formatJpDate(s);
    return s || '';
  }
  // 生年月日：和暦パーツが揃っていればそれを使う、なければ formatJpDate にフォールバック
  var birthDateText = '';
  if (form.birthEra && form.birthY && form.birthM && form.birthD) {
    birthDateText = form.birthEra + ('0' + form.birthY).slice(-2) + '年'
                  + ('0' + form.birthM).slice(-2) + '月'
                  + ('0' + form.birthD).slice(-2) + '日';
  }
  return {
    // ── ヘッダ（Phase A.2 マッピング済） ──
    recordDate:       fmtJpDate_local(form.opinionDate) || fmtJpDate_local(new Date()),
    patientName:      patientName || '',
    patientKana:      form.patientKana || '',
    patientZip:       form.zip || '',
    patientAddress:   form.address || '',
    patientTel:       form.tel || '',
    birthDate:        birthDateText,
    age:              form.age || '',
    gender:           form.gender || '',
    doctorName:       doctorName || '',
    institutionName:  config.INSTITUTION_NAME || '',
    institutionAddr:  config.INSTITUTION_ADDR || '',
    institutionTel:   config.INSTITUTION_TEL || '',
    institutionFax:   config.INSTITUTION_FAX || ''
    // ── TODO Phase B.2 (フォーム本体) ──
    //   diag1, diag1Date, diag2, diag2Date, diag3, diag3Date,
    //   stability, stabilityDetail, courseAndTreatment,
    //   adlDisability (radio), adlDementia (radio),
    //   shortTermMemory, cognition, communication, bpsd, ...
    // 詳細は Tools/Templates/SCHEMA.md §2 参照。
    // 各キーを上記オブジェクトに追加し、generate_placeholders.py 側でも対応セルに {{key}} を入れる。
  };
}
