/* ================================================================
 *  テンプレSS bound script — bound.gs（薄いプロキシ版）
 *
 *  このスクリプトは「中央GASのexportPdf endpoint を新タブで開く」
 *  だけの最小ロジックです。
 *
 *  PDF生成の本体ロジック（A4設定・余白・スケーリング等）は
 *  全て中央GAS側にあり、デプロイ更新だけで全ライブシートに即反映されます。
 *
 *  ★★★ 初回セットアップで必ず CENTRAL_GAS_URL を書き換えてください ★★★
 *  中央GASをデプロイした後、その「ウェブアプリのURL」をここに貼り付ける。
 * ================================================================ */

var CENTRAL_GAS_URL = 'https://script.google.com/macros/s/REPLACE_ME/exec';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('★PDF出力')
    .addItem('現在の書類をPDF化して保存', 'exportPdfRequest')
    .addToUi();
}

function exportPdfRequest() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  SpreadsheetApp.flush();

  if (CENTRAL_GAS_URL.indexOf('REPLACE_ME') >= 0) {
    SpreadsheetApp.getUi().alert(
      'bound.gsの CENTRAL_GAS_URL が未設定です。\n\n'
      + '統合テンプレSSの拡張機能→Apps Scriptを開き、\n'
      + 'CENTRAL_GAS_URL に中央GASのデプロイURLを設定してください。'
    );
    return;
  }

  var url = CENTRAL_GAS_URL
    + '?action=exportPdf'
    + '&sheetId=' + encodeURIComponent(ss.getId());

  // 新タブで中央GASのPDF出力endpointを開く（中央GASがPDF生成→保存→結果画面）
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;padding:24px;text-align:center;">'
    + '<p style="font-size:14px;">PDF生成画面を新タブで開きます...</p>'
    + '<p style="font-size:12px;color:#666;">自動で開かない場合は<br>'
    + '<a href="' + url + '" target="_blank" style="color:#1e6f5c;font-weight:bold;">こちらをクリック</a></p>'
    + '<script>'
    + '  var newTab = window.open("' + url + '", "_blank");'
    + '  if (newTab) { setTimeout(function(){ google.script.host.close(); }, 800); }'
    + '</script>'
    + '</div>'
  ).setWidth(320).setHeight(160);
  SpreadsheetApp.getUi().showModalDialog(html, 'PDF出力');
}
