/* ================================================================
 *  templatePdf.gs — Sheetsテンプレート共通PDF生成モジュール
 *
 *  使い方：
 *    var blob = generatePdfFromTemplate(templateId, replacements, fileName);
 *
 *    templateId    : Drive上のSheetsテンプレートのファイルID
 *    replacements  : { key: value } 形式。{{key}} を value に置換
 *    fileName      : 出力PDFのファイル名（拡張子不要）
 *
 *  動作：
 *    1. テンプレートをコピー（一時ファイル）
 *    2. 全シートを走査して {{key}} を置換
 *    3. PDFとして出力
 *    4. 一時ファイルを削除
 *
 *  必要なAPI：DriveApp, SpreadsheetApp（標準）
 * ================================================================ */

/**
 * テンプレートからPDFを生成する。
 *
 * @param {string} templateId - Sheetsテンプレートのファイル ID
 * @param {Object} replacements - {{key}} → value のマップ
 * @param {string} fileName - 出力ファイル名（拡張子なし）
 * @return {GoogleAppsScript.Base.Blob} PDF Blob
 */
function generatePdfFromTemplate(templateId, replacements, fileName) {
  if (!templateId) throw new Error('テンプレートIDが指定されていません');

  var tempName = 'temp_' + fileName + '_' + new Date().getTime();
  var copy = DriveApp.getFileById(templateId).makeCopy(tempName);
  var copyId = copy.getId();

  try {
    var ss = SpreadsheetApp.openById(copyId);
    var sheets = ss.getSheets();

    // チェックボックス系プレースホルダ（{{chk_*}}）を ☑/☐ に正規化してから他と同じように置換する。
    // replacements 内で chk_J1: true / 'on' / 'J1' のような複数表現を許容する。
    var normalized = normalizeReplacements_(replacements);

    for (var s = 0; s < sheets.length; s++) {
      var sheet = sheets[s];
      Object.keys(normalized).forEach(function (key) {
        var token = '{{' + key + '}}';
        var value = normalized[key];
        if (value === null || value === undefined) value = '';
        sheet.createTextFinder(token)
          .matchEntireCell(false)
          .matchCase(true)
          .replaceAllWith(String(value));
      });
    }

    SpreadsheetApp.flush();

    var pdfBlob = copy.getAs('application/pdf').setName(fileName + '.pdf');
    // Blobの内容をメモリに展開してから一時ファイルを消す
    var bytes = pdfBlob.getBytes();
    return Utilities.newBlob(bytes, 'application/pdf', fileName + '.pdf');
  } finally {
    try { DriveApp.getFileById(copyId).setTrashed(true); } catch (e) {}
  }
}

/**
 * 置換マップの正規化：
 * - 値が null/undefined → 空文字
 * - 値が boolean true → ☑ / false → ☐
 * - 値が文字列 'true'/'on'/'1' → ☑ / 'false'/'off'/'0' → ☐
 *   （chk_xxxキーで使うことを想定）
 * - その他は元の値を維持
 */
function normalizeReplacements_(replacements) {
  var out = {};
  Object.keys(replacements).forEach(function (k) {
    var v = replacements[k];
    if (v === true) {
      out[k] = '☑';
    } else if (v === false) {
      out[k] = '☐';
    } else if (k.indexOf('chk_') === 0 || k.indexOf('r_') === 0) {
      // chk_*/r_* は特別扱い：truthyな文字列を☑、falsyを☐
      var s = String(v == null ? '' : v).toLowerCase();
      if (s === '' || s === '0' || s === 'false' || s === 'off' || s === 'no') {
        out[k] = '☐';
      } else {
        out[k] = '☑';
      }
    } else {
      out[k] = v == null ? '' : v;
    }
  });
  return out;
}

/**
 * ラジオグループ用ヘルパー：選択値に応じてキー一覧の chk_xxx を ☑/☐ に展開する。
 *
 * 例：
 *   buildRadioMap('chk_bedrest', ['J1','J2','A1','A2','B1','B2','C1','C2'], 'A1')
 *   → { chk_bedrest_J1: '☐', chk_bedrest_J2: '☐', chk_bedrest_A1: '☑', ... }
 */
function buildRadioMap(prefix, options, selectedValue) {
  var map = {};
  options.forEach(function (opt) {
    map[prefix + '_' + opt] = (String(opt) === String(selectedValue)) ? '☑' : '☐';
  });
  return map;
}

/**
 * チェックボックスグループ（複数選択可）用ヘルパー。
 *
 * 例：
 *   buildCheckMap('chk_dept', ['内科','精神科','外科'], '内科,外科')
 *   → { chk_dept_内科: '☑', chk_dept_精神科: '☐', chk_dept_外科: '☑' }
 */
function buildCheckMap(prefix, options, selectedCsv) {
  var selected = String(selectedCsv || '').split(',').map(function (s) { return s.trim(); });
  var map = {};
  options.forEach(function (opt) {
    map[prefix + '_' + opt] = (selected.indexOf(String(opt)) >= 0) ? '☑' : '☐';
  });
  return map;
}

/**
 * 日付（YYYY-MM-DD or Date）を「令和YY年MM月DD日」に変換。
 * 西暦→和暦変換は最小限の対応（令和 = 2019年〜、平成 = 1989年〜2019年、昭和 = 1926年〜1989年）。
 */
function formatJpDate(input) {
  if (!input) return '';
  var d;
  if (input instanceof Date) {
    d = input;
  } else {
    var m = String(input).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return String(input);
    d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  }
  var y = d.getFullYear();
  var mo = d.getMonth() + 1;
  var da = d.getDate();
  var era = '令和';
  var eraY = y - 2018;  // 2019 = 令和元年 = 1
  if (y < 2019) {
    era = '平成';
    eraY = y - 1988;    // 1989 = 平成元年 = 1
    if (y < 1989) {
      era = '昭和';
      eraY = y - 1925;
    }
  }
  return era + ('0' + eraY).slice(-2) + '年' + ('0' + mo).slice(-2) + '月' + ('0' + da).slice(-2) + '日';
}
