/**
 * 訪問診療 SOAP 音声記録ツール — GAS バックエンド
 *
 * AI側は ai-medical-scribe 準拠:
 *   - model: gemini-3.1-flash-lite（DEFAULT_MODEL）
 *   - プロンプト: scribe の DEFAULT_PROMPT に完全準拠（Personal Context 抽出含む）
 *   - 出力: プレーンテキスト SOAP（JSON構造化出力なし）
 *
 * Gemini キー設定（優先順位）:
 *   1. 共有Configシート (GEMINI_API_KEY 行) — 他ツールと同じキーを自動再利用
 *   2. ScriptProperty GEMINI_API_KEY — フォールバック（任意）
 *   SHARED_SS_ID は共有スプレッドシートのID（他ツールと同じ値を設定すること）
 *
 * 役割:
 *   - doGet:            スマホ向けの録音画面(index.html)を返す
 *   - processRecording: 音声(base64)を受け取り、Driveに保存し、Geminiで
 *                       SOAP整形して結果を返す（google.script.run から呼ばれる）
 *
 * 設定（スクリプトプロパティ / プロジェクトの設定 → スクリプト プロパティ）:
 *   SHARED_SS_ID     … 共有スプレッドシートID（推奨。Configシートから GEMINI_API_KEY/MODEL を取得）
 *   GEMINI_API_KEY   … Gemini API キー（任意・フォールバック。共有SS未設定時のみ必要）
 *   PASSCODE         … 共有パスコード（医師のみ知る合言葉）                          ※必須
 *   MODEL            … 使用モデル（任意フォールバック。既定: gemini-3.1-flash-lite）
 *   AUDIO_FOLDER_ID  … 音声保存先 Drive フォルダID（任意。未設定なら自動作成）
 *
 * サーバ応答: { ok:boolean, text:string, truncated:boolean, audioFileName?:string, model?:string, error?:string }
 * 注意: コンプライアンスはMVP未対応（要件定義.md 第7章参照）。本番前に要対応。
 */

var DEFAULT_MODEL = 'gemini-3.1-flash-lite';
var AUDIO_FOLDER_NAME = 'SOAP_Recorder_音声';
var MAX_AUDIO_BYTES = 19 * 1024 * 1024; // Gemini インライン上限20MBの手前で安全側に制限

/** スマホ向け画面を返す */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('訪問診療 SOAP 記録')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** スクリプトプロパティ取得（無ければ例外） */
function prop_(key, required, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) {
    if (required) throw new Error('設定不足: スクリプトプロパティ "' + key + '" が未設定です。');
    return fallback;
  }
  return v;
}

// ── 共有Configシート取得ヘルパ（他GASツール=AIサブスクライバーと同じ鍵を再利用）──

function getSharedSsId_() {
  return PropertiesService.getScriptProperties().getProperty('SHARED_SS_ID') || '';
}

function getSS_() {
  var id = getSharedSsId_();
  if (!id) throw new Error('SHARED_SS_ID未設定。共有スプレッドシートIDをスクリプトプロパティに設定してください。');
  return SpreadsheetApp.openById(id);
}

function getConfig_() {
  var s = { GEMINI_API_KEY: '', GEMINI_MODEL: '' };
  try {
    var sh = getSS_().getSheetByName('Config');
    if (!sh) return s;
    var d = sh.getDataRange().getValues();
    for (var i = 0; i < d.length; i++) {
      var k = String(d[i][0]).trim();
      if (k && s.hasOwnProperty(k)) s[k] = String(d[i][1]).trim();
    }
  } catch (e) {}
  return s;
}

/**
 * クライアント(google.script.run)から呼ばれるメイン処理。
 * @param {Object} payload {passcode, patientName, mimeType, audioBase64, recId}
 * @return {Object} {ok:boolean, text:string, truncated:boolean, audioFileName?:string, model?:string, error?:string}
 */
function processRecording(payload) {
  try {
    payload = payload || {};

    // 1) 認証（パスコード照合）。タイミング非依存の単純比較で十分（MVP）。
    var expected = prop_('PASSCODE', true);
    if (String(payload.passcode || '') !== String(expected)) {
      return { ok: false, error: 'パスコードが正しくありません。' };
    }

    // 2) 入力チェック
    var b64 = payload.audioBase64 || '';
    if (!b64) return { ok: false, error: '音声データが空です。' };
    // base64 のおおよそのバイト数 = 長さ * 3/4
    var approxBytes = Math.floor(b64.length * 3 / 4);
    if (approxBytes > MAX_AUDIO_BYTES) {
      return { ok: false, error: '音声が大きすぎます（約' + Math.round(approxBytes / 1024 / 1024) +
        'MB）。20MBを超える長時間録音はFile API対応が必要です（要件定義.md 第8章）。' };
    }

    var mimeType = cleanMime_(payload.mimeType || 'audio/webm');
    var patientName = sanitizeName_(payload.patientName);
    // recId: IndexedDB側の一意キー。再送時の冪等性確保に使用
    var recId = payload.recId || '';

    // 3) 音声を Drive に保存（記録・後追い確認用）。recId渡しで冪等化
    var audioFileName = saveAudioToDrive_(b64, mimeType, patientName, recId);

    // 4) Gemini で SOAP 生成（ai-medical-scribe 準拠・プレーンテキスト出力）
    //    キーとモデルは共有Configシート優先、ScriptPropertyをフォールバックに使用
    var cfg = getConfig_();
    var apiKey = cfg.GEMINI_API_KEY || prop_('GEMINI_API_KEY', false, '');
    if (!apiKey) throw new Error('Gemini APIキーが未設定です。共有Configシート(GEMINI_API_KEY)に登録するか、スクリプトプロパティGEMINI_API_KEYを設定してください。');
    var model = cfg.GEMINI_MODEL || prop_('MODEL', false, DEFAULT_MODEL);

    var result = callGemini_(apiKey, model, mimeType, b64);
    result.ok = true;
    result.audioFileName = audioFileName;
    result.model = model;
    // truncated は callGemini_ が付与。result に維持（上書きしない）
    return result;

  } catch (e) {
    Logger.log(e);
    return { ok: false, error: '処理エラー: ' + (e && e.message ? e.message : e) };
  }
}

/** mime_type を Gemini 向けに正規化（codecs パラメータを除去） */
function cleanMime_(m) {
  return String(m).split(';')[0].trim().toLowerCase();
}

/** 患者名をファイル名に使える形へ */
function sanitizeName_(name) {
  name = String(name || '').trim();
  if (!name) return '無名';
  name = name.replace(/[\\/:*?"<>|]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 40);
  if (!name) return '無名';
  return name;
}

/**
 * 音声を Drive に保存し、ファイル名を返す。
 * recId が渡された場合はファイル名に使い、同名ファイルが既存なら作成をスキップして冪等化する。
 * recId 未指定時は UUID で代替（後方互換）。
 */
function saveAudioToDrive_(b64, mimeType, patientName, recId) {
  var folder = getAudioFolder_();
  var ext = mimeToExt_(mimeType);
  // 一意キー: recId優先、無ければUUIDの先頭8文字でフォールバック
  var uniqueKey = recId || Utilities.getUuid().slice(0, 8);
  var fileName = patientName + '_' + uniqueKey + ext;
  // 同名ファイルが存在する場合は再作成しない（再送での重複保存を防ぐ）
  if (folder.getFilesByName(fileName).hasNext()) {
    return fileName;
  }
  var bytes = Utilities.base64Decode(b64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  folder.createFile(blob);
  return fileName;
}

function mimeToExt_(m) {
  if (m.indexOf('mp4') >= 0) return '.m4a';
  if (m.indexOf('ogg') >= 0) return '.ogg';
  if (m.indexOf('aac') >= 0) return '.aac';
  if (m.indexOf('mpeg') >= 0 || m.indexOf('mp3') >= 0) return '.mp3';
  if (m.indexOf('wav') >= 0) return '.wav';
  return '.webm';
}

/** 保存先フォルダを取得（AUDIO_FOLDER_ID 優先、無ければ名前で検索/作成） */
function getAudioFolder_() {
  var id = prop_('AUDIO_FOLDER_ID', false, '');
  if (id) {
    try { return DriveApp.getFolderById(id); }
    catch (e) { /* IDが無効なら名前検索にフォールバック */ }
  }
  var it = DriveApp.getFoldersByName(AUDIO_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(AUDIO_FOLDER_NAME);
}

/**
 * Gemini generateContent を呼び、プレーンテキスト SOAP を返す（ai-medical-scribe 準拠）。
 * @return {Object} { text: string, truncated: boolean }
 */
function callGemini_(apiKey, model, mimeType, audioBase64) {
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
            encodeURIComponent(model) + ':generateContent';

  var body = {
    contents: [{
      role: 'user',
      parts: [
        { text: SOAP_PROMPT_ },
        { inlineData: { mimeType: mimeType, data: audioBase64 } }
      ]
    }],
    generationConfig: {
      temperature: 0.2,
      topP: 0.9,
      maxOutputTokens: 1024
      // responseMimeType / responseSchema は使用しない（プレーンテキスト出力）
    }
  };

  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': apiKey },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });

  var code = res.getResponseCode();
  var text = res.getContentText();

  if (code !== 200) {
    // 詳細はサーバログにのみ残し、クライアントには簡潔なメッセージを返す
    try {
      var errJson = JSON.parse(text);
      var detail = (errJson.error && errJson.error.message) ? errJson.error.message : text.slice(0, 300);
      Logger.log('Gemini APIエラー詳細: ' + detail);
      // 400 かつ MIMEタイプ未対応エラーの場合は端末向け親切文言
      if (code === 400 && /mime|unsupported/i.test(detail)) {
        throw new Error('この端末/ブラウザの音声形式が未対応の可能性があります。Android Chrome等での録音をお試しください。(' + code + ')');
      }
    } catch (e) {
      if (e.message && e.message.indexOf('Android Chrome') >= 0) throw e; // 上記の親切文言をそのまま伝播
      Logger.log('Gemini APIエラー本文: ' + text.slice(0, 300));
    }
    throw new Error('Gemini APIエラー (' + code + ')');
  }

  var json = JSON.parse(text);

  // 安全フィルタ等で候補が無い場合
  if (!json.candidates || !json.candidates.length) {
    var fb = json.promptFeedback ? JSON.stringify(json.promptFeedback) : '(理由不明)';
    throw new Error('Geminiが応答を返しませんでした: ' + fb);
  }
  var cand = json.candidates[0];
  // MAX_TOKENS は途中切れ扱い（throwせずtruncatedフラグを立てる）。それ以外の異常終了はthrow。
  var truncated = (cand.finishReason === 'MAX_TOKENS');
  if (cand.finishReason && cand.finishReason !== 'STOP' && cand.finishReason !== 'MAX_TOKENS') {
    throw new Error('Geminiが処理を中断しました (' + cand.finishReason + ')。');
  }

  var partText = '';
  if (cand.content && cand.content.parts) {
    for (var i = 0; i < cand.content.parts.length; i++) {
      if (cand.content.parts[i].text) partText += cand.content.parts[i].text;
    }
  }
  if (!partText) throw new Error('Geminiの出力が空でした。');

  // プレーンテキストのままフロントへ返す（JSON.parse しない）
  return { text: partText, truncated: truncated };
}

/**
 * Gemini への指示プロンプト（ai-medical-scribe DEFAULT_PROMPT に完全準拠）
 * Personal Context 抽出含む。プレーンテキスト SOAP を出力させる。
 */
var SOAP_PROMPT_ = `# Role
あなたは優秀な日本の診療クラークです。提供される「医師と患者の診察音声」を解析し、日本の標準的な電子カルテ（SOAP形式）に準拠した診療録を作成してください。

# Constraints
- 日本の医療現場で一般的に使われる略語（DM, HT, DL, 処方など）を適切に使用し、簡潔な箇条書きで構成してください。
- 診察に関係のない雑談はカットしますが、「P」の項目については以下の指示に従ってください。

# Output Format (SOAP)
【S: Subjective】患者の主訴、症状、訴え。
【O: Objective】バイタルデータ、診察所見、検査結果（音声から聞き取れる範囲で）。
【A: Assessment】医師の見立て、診断の方向性。
【P: Plan】
  - 今後の治療方針、処方変更、次回の予約、指導内容。

【Personal Context】
  - ★最重要：患者のプライベートな情報（家族の近況、趣味、記念日、生活上の出来事など）を独立した項目として必ず抽出してください（例：長男が来年成人式、来月旅行の予定、等）。

# Input Data
- 診察室の音声データ（audio/webm）

# Output Data
- コピーするテキストのみ（解説や挨拶は不要）`;
