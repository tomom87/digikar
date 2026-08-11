// --- D1: 診察音声の一時保存（IndexedDB） ---
// 識別子・患者情報は一切保持しない。メタデータ（timestamp/mimeType/status）とBlobのみ。
// 失敗しても録音・解析を止めないよう、呼び出し側は必ず try/catch または .catch で握りつぶす。
const PENDING_AUDIO_DB_NAME = 'ai-medical-scribe-db';
const PENDING_AUDIO_DB_VERSION = 1;
const PENDING_AUDIO_STORE = 'pendingAudio';
const PENDING_AUDIO_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24時間
const PENDING_AUDIO_MAX_COUNT = 10;

const openPendingAudioDb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(PENDING_AUDIO_DB_NAME, PENDING_AUDIO_DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(PENDING_AUDIO_STORE)) {
      db.createObjectStore(PENDING_AUDIO_STORE, { keyPath: 'id', autoIncrement: true });
    }
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error || new Error('IndexedDBのオープンに失敗しました。'));
});

// { blob, timestamp, mimeType } → 新規レコードの id を返す
const putPendingAudio = async ({ blob, timestamp, mimeType }) => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, 'readwrite');
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const record = { blob, timestamp, mimeType, status: 'pending' };
      const req = store.add(record);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('音声の一時保存に失敗しました。'));
    });
  } finally {
    db.close();
  }
};

const getAllPendingAudio = async () => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, 'readonly');
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error('一時保存音声の読み込みに失敗しました。'));
    });
  } finally {
    db.close();
  }
};

const deletePendingAudio = async (id) => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, 'readwrite');
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('一時保存音声の削除に失敗しました。'));
    });
  } finally {
    db.close();
  }
};

// 24時間より古いレコードを削除し、それでも件数が10件を超える場合は古い順に削除する
const prunePendingAudio = async () => {
  try {
    const all = await getAllPendingAudio();
    const now = Date.now();
    const expired = all.filter(r => (now - (r.timestamp || 0)) > PENDING_AUDIO_MAX_AGE_MS);
    for (const r of expired) {
      await deletePendingAudio(r.id).catch(() => {});
    }
    let remaining = all.filter(r => !expired.includes(r));
    remaining.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    while (remaining.length > PENDING_AUDIO_MAX_COUNT) {
      const oldest = remaining.shift();
      await deletePendingAudio(oldest.id).catch(() => {});
    }
  } catch (err) {
    console.error('prunePendingAudio failed:', err);
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  const startBtn = document.getElementById('start-btn');
  const stopBtn = document.getElementById('stop-btn');
  const statusMsg = document.getElementById('status-msg');
  const openOptionsBtn = document.getElementById('open-options');
  const clearHistoryBtn = document.getElementById('clear-history');
  const resultsList = document.getElementById('results-list');
  const cardTemplate = document.getElementById('result-card-template');
  const micErrorContainer = document.getElementById('mic-error-container');
  const openSettingsBtn = document.getElementById('open-settings-btn');

  let mediaRecorder;
  let activeStream = null; // 録音停止時にトラックを確実に止めるための参照
  let apiKeyLock = Promise.resolve();
  // 直近のAPI失敗時の音声を保持。停止・解析ボタンが「再試行」モードのときに使用
  let pendingRetry = null;
  let recordStartedAt = null; // mediaRecorder.start() 時刻（recordSeconds算出用）
  // D3: 既定OFF。ONのときのみ生のSSEペイロード/応答先頭断片等をコンソールに出力する（患者情報の混入防止）。
  let debugMode = false;
  // C5: 503連続 or 再生成失敗でのみ chain[1] へフォールバック。サイレント切替はしない。
  const MODEL_CHAIN = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
  // C2: 1診察あたりの自動送信上限（初回＋障害リトライ＋品質再生成の合計）
  const MAX_SEND_BUDGET = 5;
  // 音声キャプチャ制約：音声認識用途なのでモノラル/16kHz/低ビットレートに固定
  const AUDIO_CONSTRAINTS = {
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  };
  const RECORDER_OPTIONS = {
    mimeType: 'audio/webm;codecs=opus',
    audioBitsPerSecond: 24000
  };
  const RECORDER_TIMESLICE_MS = 1000; // 1秒ごとにチャンクを吐き出し、stop 時のBlob化を軽量化

  // 大きな Blob を高速に base64 化する（FileReader.readAsDataURL より速く、メモリも安定）
  const blobToBase64Fast = async (blob) => {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const CHUNK = 0x8000; // 32KB ずつ fromCharCode.apply
    for (let i = 0; i < buf.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, buf.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  };
  const getErrorMessage = (err) => {
    if (!err) return '不明なエラーが発生しました。';
    if (typeof err === 'string') return err;
    if (err instanceof Error && err.message) return err.message;
    return String(err);
  };
  const DEFAULT_PROMPT = `# Role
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

  // --- UI Helpers ---
  const updateStatus = (msg, type = 'normal') => {
    statusMsg.textContent = msg;
    statusMsg.style.color = type === 'error' ? '#e74c3c' : (type === 'processing' ? '#3498db' : '#7f8c8d');
  };

  // 停止・解析ボタンの3モード切替: idle / recording / retry
  // retry: 直近の解析がAPIエラーで失敗した状態。クリックで保持済みの音声を再送する。
  const setStopBtnMode = (mode) => {
    stopBtn.dataset.mode = mode;
    stopBtn.classList.remove('danger', 'retry-mode');
    if (mode === 'retry') {
      stopBtn.classList.add('retry-mode');
      stopBtn.disabled = false;
      stopBtn.innerHTML = '<i class="fas fa-rotate-right"></i> 再試行';
    } else {
      stopBtn.classList.add('danger');
      stopBtn.disabled = (mode !== 'recording');
      stopBtn.innerHTML = '<i class="fas fa-stop"></i> 停止・解析';
    }
  };

  const handleMicError = (err) => {
    const message = getErrorMessage(err);
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      updateStatus('マイクの許可が必要です。', 'error');
      micErrorContainer.style.display = 'block';
    } else {
      updateStatus('マイクエラー: ' + message, 'error');
    }
  };

  const addResultCard = (text, timestamp, isPast = false) => {
    const clone = cardTemplate.content.cloneNode(true);
    const card = clone.querySelector('.result-card');
    const timeSpan = clone.querySelector('.card-time');
    const textArea = clone.querySelector('.result-text');
    const copyBtn = clone.querySelector('.copy-btn');
    const deleteBtn = clone.querySelector('.delete-btn');
    const regenBtn = clone.querySelector('.regen-btn');

    // C6/再生成UI: カードに紐づく直近の解析ペイロードを保持し、再生成ボタンから再実行する
    card._retryPayload = null;
    regenBtn.addEventListener('click', () => {
      hideCardWarning(card);
      if (card._retryPayload) {
        const { base64Audio, mimeType, recordSeconds } = card._retryPayload;
        runAnalysis(base64Audio, card, mimeType, recordSeconds);
      }
    });

    // Store timestamp for history persistence
    const ts = timestamp || Date.now();
    card.dataset.timestamp = ts;

    const date = new Date(ts);
    timeSpan.textContent = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + " " + date.toLocaleDateString();

    if (isPast) {
      card.classList.add('complete');
      textArea.value = text;
    }

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(textArea.value);
      } catch (err) {
        // サイドパネルにフォーカスがない場合等、offscreen経由でフォールバック
        try {
          const response = await chrome.runtime.sendMessage({ action: 'write-to-clipboard', text: textArea.value });
          if (!response || !response.success) {
            throw new Error(response?.error || 'コピーに失敗しました');
          }
        } catch (fallbackErr) {
          console.error('Copy failed:', fallbackErr);
          updateStatus('コピーに失敗しました', 'error');
          return;
        }
      }
      const icon = copyBtn.querySelector('i');
      icon.className = 'fas fa-check';
      setTimeout(() => icon.className = 'fas fa-copy', 1500);
    });

    deleteBtn.addEventListener('click', () => {
      card.remove();
      saveHistory(); // Save immediately after deletion
    });

    resultsList.prepend(card);
    return card;
  };

  const saveHistory = async () => {
    const cards = document.querySelectorAll('.result-card.complete');
    const history = Array.from(cards).map(card => {
      const text = card.querySelector('.result-text').value;
      // Use existing dataset timestamp if available, else current time (fallback)
      const timestamp = parseInt(card.dataset.timestamp) || Date.now();
      return { text, timestamp };
    }).slice(0, 100);

    chrome.storage.local.set({ history: history.reverse() });
  };

  const updateCardContent = async (card, text) => {
    card.classList.add('complete');
    const textArea = card.querySelector('.result-text');
    textArea.value = text;
    saveHistory();

    try {
      // ユーザーのフォーカスが外れてタイムアウトした場合でもコピーできるようBackground経由で実行
      const response = await chrome.runtime.sendMessage({ action: 'write-to-clipboard', text: text });
      if (response && response.success) {
        updateStatus('最新の解析結果をコピーしました');
      } else {
        throw new Error(response ? response.error : 'No response from background');
      }
    } catch (err) {
      console.error('Auto-copy failed:', err);
      updateStatus('自動コピーに失敗: ' + getErrorMessage(err), 'error');
    }
  };

  // C3: 検証不合格の最終確定時。テキスト表示＋履歴保存はするが、自動コピーはしない（疑わしきはコピーしない）
  const displayWithoutAutoCopy = (card, text) => {
    card.classList.add('complete');
    const textArea = card.querySelector('.result-text');
    textArea.value = text;
    saveHistory();
  };

  const showCardWarning = (card, message) => {
    const warningEl = card.querySelector('.card-warning');
    const textEl = card.querySelector('.card-warning-text');
    if (!warningEl || !textEl) return;
    textEl.textContent = message;
    warningEl.style.display = 'flex';
  };

  const hideCardWarning = (card) => {
    const warningEl = card.querySelector('.card-warning');
    if (!warningEl) return;
    warningEl.style.display = 'none';
  };

  // --- API Key Management ---
  const withApiKeyLock = async (fn) => {
    const previous = apiKeyLock;
    let release;
    apiKeyLock = new Promise(resolve => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  // 正規化（日付リセット・counts配列のサイズ合わせ）のみ行い、ストレージへ書き戻す共通処理。
  // increment は行わない。selectApiKey / consumeApiKey の両方から使う。
  const normalizeUsageLog = (keys, usageLog) => {
    const today = new Date().toISOString().split('T')[0];
    let normalized = usageLog || { date: today, counts: [] };
    if (normalized.date !== today) normalized = { date: today, counts: [] };
    const counts = Array.isArray(normalized.counts) ? normalized.counts.slice(0, keys.length) : [];
    while (counts.length < keys.length) counts.push(0);
    return { date: today, counts };
  };

  // C4: 「選択」のみを行い、使用回数はカウントしない（post-paid化）。解析の再試行を何度行ってもここでは消費されない。
  // excludeIndices: 429ローテーションで直前に失敗したキー番号を除外するために使う。
  const selectApiKey = async (excludeIndices = []) => {
    return withApiKeyLock(() => new Promise((resolve, reject) => {
      chrome.storage.local.get(['apiKeys', 'usageLog'], (result) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError.message || 'APIキー設定の読み込みに失敗しました。');
          return;
        }
        const keys = result.apiKeys || [];
        if (!keys.some(k => k && k.trim() !== '')) return reject('APIキーが設定されていません。右上の歯車アイコンから設定してください。');
        const usageLog = normalizeUsageLog(keys, result.usageLog);

        const activeIndex = keys.findIndex((k, i) => k && k.trim() !== '' && usageLog.counts[i] < 20 && !excludeIndices.includes(i));
        if (activeIndex === -1) return reject('全APIキーの使用回数上限に到達しました。');

        // 日付リセット/サイジングの正規化結果のみ永続化（回数は増やさない）
        chrome.storage.local.set({ usageLog }, () => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError.message || 'APIキー情報の保存に失敗しました。');
            return;
          }
          resolve({ key: keys[activeIndex], index: activeIndex });
        });
      });
    }));
  };

  // C4: 解析が最終成功したときに1回だけ呼ぶ。ここで初めて日次使用回数を+1する。
  const consumeApiKey = async (index) => {
    return withApiKeyLock(() => new Promise((resolve, reject) => {
      chrome.storage.local.get(['apiKeys', 'usageLog'], (result) => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError.message || 'APIキー使用回数の保存に失敗しました。');
          return;
        }
        const keys = result.apiKeys || [];
        const usageLog = normalizeUsageLog(keys, result.usageLog);
        if (index >= 0 && index < usageLog.counts.length) {
          usageLog.counts[index]++;
        }
        chrome.storage.local.set({ usageLog }, () => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError.message || 'APIキー使用回数の保存に失敗しました。');
            return;
          }
          resolve();
        });
      });
    }));
  };

  // --- Recording Logic ---
  const startRecording = async () => {
    let stream;
    let recorder;
    try {
      stream = await navigator.mediaDevices.getUserMedia(AUDIO_CONSTRAINTS);
      micErrorContainer.style.display = 'none';
      // 環境が指定 mimeType に対応していなければデフォルトにフォールバック
      let recorderOpts = RECORDER_OPTIONS;
      if (typeof MediaRecorder.isTypeSupported === 'function'
          && !MediaRecorder.isTypeSupported(RECORDER_OPTIONS.mimeType)) {
        recorderOpts = { audioBitsPerSecond: RECORDER_OPTIONS.audioBitsPerSecond };
      }
      recorder = new MediaRecorder(stream, recorderOpts);
      const chunks = [];
      mediaRecorder = recorder;
      activeStream = stream;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };

      recorder.onstop = async () => {
        try {
          const mimeType = recorder.mimeType || 'audio/webm';
          const audioBlob = new Blob(chunks, { type: mimeType });
          // 録音秒数: 開始時刻からの経過を優先。不明な場合はビットレートから概算（24kbps opus ≈ 3000 bytes/s）
          let recordSeconds = recordStartedAt ? (Date.now() - recordStartedAt) / 1000 : 0;
          if (!recordSeconds || recordSeconds <= 0) {
            recordSeconds = audioBlob.size > 0 ? audioBlob.size / 3000 : 0;
          }
          const newCard = addResultCard('', Date.now(), false);
          // API の inline_data.mime_type は codec パラメータ無しの方が安全
          const pureMime = mimeType.split(';')[0];
          // D1: 解析送信前に音声をIndexedDBへ一時保存（障害時の再試行・クロスセッション復旧用）。
          // 保存失敗は解析継続をブロックしない（fail-soft）。
          try {
            const recordId = await putPendingAudio({ blob: audioBlob, timestamp: Date.now(), mimeType: pureMime });
            newCard._recordId = recordId;
          } catch (idbErr) {
            console.error('putPendingAudio failed:', idbErr);
          }
          const base64Audio = await blobToBase64Fast(audioBlob);
          runAnalysis(base64Audio, newCard, pureMime, recordSeconds);
        } catch (err) {
          console.error('Post-stop processing error:', err);
          updateStatus('音声変換に失敗: ' + getErrorMessage(err), 'error');
        } finally {
          stream.getTracks().forEach(track => track.stop());
          if (activeStream === stream) {
            activeStream = null;
          }
          if (mediaRecorder === recorder) {
            mediaRecorder = null;
          }
        }
      };

      // 新しい録音を始めたら、前回の失敗（再試行モード）は破棄する
      pendingRetry = null;
      // timeslice を指定して録音中にチャンクを分割取得（stop 時のブロッキングを回避）
      recordStartedAt = Date.now();
      mediaRecorder.start(RECORDER_TIMESLICE_MS);
      updateStatus('録音中...', 'processing');
      startBtn.disabled = true;
      setStopBtnMode('recording');
    } catch (err) {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (activeStream === stream) {
        activeStream = null;
      }
      if (mediaRecorder === recorder) {
        mediaRecorder = null;
      }
      handleMicError(err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      updateStatus('解析リクエストを送信しました');
      startBtn.disabled = false;
      setStopBtnMode('idle');
    }
  };

  // --- C2: エラー分類・待機ユーティリティ ---
  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  // status(HTTPステータス) と errStatus(errJson.error.status 文字列) の両方から分類する。
  // 'network' はここでは判定せず、fetch の TypeError / watchdog abort 側で個別に扱う。
  const classifyFailure = (status, errStatus) => {
    if (status === 429 || errStatus === 'RESOURCE_EXHAUSTED') return 'rate_limit';
    if (status === 503 || errStatus === 'UNAVAILABLE') return 'overloaded';
    if (status === 500 || status === 502 || status === 504 || errStatus === 'INTERNAL') return 'server';
    if (status === 400 || status === 401 || status === 403 || status === 404) return 'permanent';
    return 'server';
  };

  // RetryInfo (errJson.error.details[].retryDelay, 例 "5s") または Retry-After ヘッダから秒数を取り出す。
  // 見つからなければ null（呼び出し側は指数バックオフのみを使う＝下限として opportunistic に利用）。
  const extractRetryDelaySeconds = (errJson, headers) => {
    try {
      const details = errJson?.error?.details;
      if (Array.isArray(details)) {
        for (const d of details) {
          if (typeof d?.retryDelay === 'string') {
            const m = d.retryDelay.match(/([\d.]+)s/);
            if (m) return parseFloat(m[1]);
          }
        }
      }
    } catch {}
    if (headers && typeof headers.get === 'function') {
      const ra = headers.get('Retry-After');
      if (ra) {
        const n = parseFloat(ra);
        if (!isNaN(n)) return n;
      }
    }
    return null;
  };

  // --- C3: 出力検証（周期反復・同一行連続・完全性） ---
  // 末尾300字の窓で、6〜60字の部分文字列が4回以上連続反復していないかを見る。O(window * len) で軽量。
  const detectCyclic = (text) => {
    const window = text.slice(-300);
    for (let len = 6; len <= 60; len++) {
      if (window.length < len * 4) continue;
      for (let start = 0; start <= window.length - len * 4; start++) {
        const unit = window.slice(start, start + len);
        if (!unit.trim()) continue;
        let repeats = 1;
        let pos = start + len;
        while (window.slice(pos, pos + len) === unit) {
          repeats++;
          pos += len;
          if (repeats >= 4) return true;
        }
      }
    }
    return false;
  };

  // 完全一致の行が3回以上連続しているか（空行は対象外）
  const detectRepeatedLines = (text) => {
    const lines = text.split(/\r?\n/).map(l => l.trim());
    let run = 1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] && lines[i] === lines[i - 1]) {
        run++;
        if (run >= 3) return true;
      } else {
        run = 1;
      }
    }
    return false;
  };

  // 構造非依存の検出器のみで判定（カスタムプロンプト時もSOAP見出し等のチェックは行っていないため、
  // isCustomPrompt は将来の拡張のために受け取るのみで現状は分岐なし）
  const validateOutput = (text, finishReason, isCustomPrompt = false) => {
    if (!text || !text.trim()) return { ok: false, reason: 'empty', warn: '生成テキストが空です。' };

    const isRepetitive = detectCyclic(text) || detectRepeatedLines(text);

    if (!finishReason) {
      return { ok: false, reason: 'incomplete', warn: 'ストリームが途中で切断された可能性があります。' };
    }
    if (finishReason === 'MAX_TOKENS') {
      return isRepetitive
        ? { ok: false, reason: 'cyclic', warn: '繰り返し出力を検知し、上限トークンで打ち切られました。' }
        : { ok: false, reason: 'truncated', warn: '出力が長すぎて途中で打ち切られた可能性があります。' };
    }
    if (isRepetitive) {
      return { ok: false, reason: 'cyclic', warn: '同じ内容の繰り返しを検知しました。' };
    }
    if (finishReason !== 'STOP') {
      return { ok: false, reason: 'incomplete', warn: `生成が正常終了しませんでした (finishReason: ${finishReason})` };
    }
    return { ok: true, reason: 'ok', warn: null };
  };

  // --- エラー表示: API生メッセージをUIに出さず、分類→固定文言にマッピング ---
  // blocked（安全フィルタ）は呼び出し側で個別に固定文言を出しているため、ここでは扱わない。
  const mapErrorToUserMessage = (classification) => {
    if (classification === 'permanent') return 'APIキーが無効か権限がありません。設定を確認してください。';
    if (classification === 'rate_limit') return '本日の利用上限に達しました。時間をおいて再試行してください。音声は保全済みです。';
    return 'Gemini側の障害で解析できませんでした。音声は保全済みです。時間をおいて再試行してください。';
  };

  // SSE / JSON 配列どちらで返ってきても解釈できる寛容なストリームパーサ。
  // signal: AbortController.signal。onDelta 内で末尾の繰り返しを検知した場合、abortController.abort('repetition') を
  //   呼び出せるよう、呼び出し側からラップして渡す想定（本関数はAbortErrorを捕捉して蓄積済みぶんを返すのみ）。
  const consumeGeminiStream = async (response, onDelta, signal) => {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isSSE = contentType.includes('event-stream');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';
    let rawAll = '';
    let accumulated = '';
    let blockedReason = null;
    let finishReason = null;

    const handleJson = (obj) => {
      if (!obj) return;
      if (obj.promptFeedback?.blockReason) blockedReason = obj.promptFeedback.blockReason;
      const cand = obj.candidates?.[0];
      if (cand?.finishReason) finishReason = cand.finishReason;
      const parts = cand?.content?.parts;
      if (Array.isArray(parts)) {
        const delta = parts.map(p => p.text || '').join('');
        if (delta) {
          accumulated += delta;
          onDelta(accumulated, delta);
        }
      }
    };

    // SSE 用: CRLF 正規化してから \n\n 区切りで 1 イベントずつ処理
    const drainSSE = (flush = false) => {
      sseBuffer = sseBuffer.replace(/\r\n/g, '\n');
      let sep;
      while ((sep = sseBuffer.indexOf('\n\n')) >= 0) {
        const rawEvent = sseBuffer.slice(0, sep);
        sseBuffer = sseBuffer.slice(sep + 2);
        const payload = rawEvent
          .split('\n')
          .filter(l => l.startsWith('data:'))
          .map(l => l.slice(5).replace(/^\s/, ''))
          .join('\n')
          .trim();
        if (!payload || payload === '[DONE]') continue;
        try { handleJson(JSON.parse(payload)); }
        catch (e) {
          // D3: 診療テキストの断片が含まれ得るペイロード原文は既定では出力しない（debugModeのときのみ）
          if (debugMode) {
            console.warn('SSE parse skipped:', e.message, payload.slice(0, 200));
          } else {
            console.warn('SSE parse skipped:', { name: e.name, message: e.message, bytes: payload.length });
          }
        }
      }
      if (flush && sseBuffer.trim()) {
        // flush 時の末尾残留（通常は空）
        const payload = sseBuffer.split('\n').filter(l => l.startsWith('data:'))
          .map(l => l.slice(5).replace(/^\s/, '')).join('\n').trim();
        if (payload && payload !== '[DONE]') {
          try { handleJson(JSON.parse(payload)); } catch {}
        }
        sseBuffer = '';
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        rawAll += chunk;
        if (isSSE) {
          sseBuffer += chunk;
          drainSSE(false);
        }
      }
      const tail = decoder.decode();
      if (tail) {
        rawAll += tail;
        if (isSSE) { sseBuffer += tail; }
      }
      if (isSSE) drainSSE(true);
    } catch (err) {
      // abort（watchdog または repetition 検知）は蓄積済みぶんを返して呼び出し側に判断させる
      if (err && err.name === 'AbortError') {
        return { text: accumulated, blockedReason, finishReason, contentType, raw: rawAll, aborted: true };
      }
      throw err;
    }

    // フォールバック: SSE と見なしたのに何も取れない or そもそもJSON配列で返ってきた
    if (!accumulated) {
      const trimmed = rawAll.trim();
      try {
        if (trimmed.startsWith('[')) {
          // Gemini の非SSEストリーミング: JSON配列
          const arr = JSON.parse(trimmed);
          if (Array.isArray(arr)) arr.forEach(handleJson);
        } else if (trimmed.startsWith('{')) {
          handleJson(JSON.parse(trimmed));
        } else {
          // "data: {...}" 形式だが Content-Type が違うケース
          const lines = trimmed.split(/\r?\n/).filter(l => l.startsWith('data:'));
          for (const l of lines) {
            const p = l.slice(5).trim();
            if (!p || p === '[DONE]') continue;
            try { handleJson(JSON.parse(p)); } catch {}
          }
        }
      } catch (e) {
        console.warn('Fallback JSON parse failed:', e.message);
      }
    }

    // デバッグ: 何も取れない場合の情報をコンソールに残す。生の応答本文（患者の発話が含まれ得る）は
    // debugMode が true のときのみ出力し、既定では非機密メタデータのみに留める（D3）。
    if (!accumulated) {
      if (debugMode) {
        console.warn('[AI Medical Scribe] stream produced no text.',
          { contentType, bytes: rawAll.length, finishReason, head: rawAll.slice(0, 500) });
      } else {
        console.warn('[AI Medical Scribe] stream produced no text.',
          { contentType, bytes: rawAll.length, finishReason });
      }
    }

    return { text: accumulated, blockedReason, finishReason, contentType, raw: rawAll, aborted: false };
  };

  // 非ストリーミング呼び出し（フォールバック用）。model はチェーン中の現在のモデルを渡す。
  const callGenerateContentOnce = async (model, key, body) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(data?.error?.message ? `API Error: ${data.error.message}` : `API Error: ${res.status}`);
      err.status = res.status;
      err.errStatus = data?.error?.status;
      err.errJson = data;
      throw err;
    }
    const parts = data?.candidates?.[0]?.content?.parts;
    const finishReason = data?.candidates?.[0]?.finishReason;
    const blockedReason = data?.promptFeedback?.blockReason;
    const text = Array.isArray(parts) ? parts.map(p => p.text || '').join('').trim() : '';
    return { text, blockedReason, finishReason };
  };

  // C2/C3/C4/C5/C6 を統合した本体。1診察につき最大 MAX_SEND_BUDGET 回まで自動送信する。
  // payload: { base64Audio, mimeType, recordSeconds }
  const runAnalysis = async (base64Audio, card, mimeType = 'audio/webm', recordSeconds = 0) => {
    const textArea = card.querySelector('.result-text');
    const spinner = card.querySelector('.loading-spinner');
    // 再試行時にエラー表示・部分テキスト・カード状態をリセット
    if (spinner) {
      spinner.style.display = '';
      spinner.style.color = '';
      spinner.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> 解析中...';
    }
    if (textArea) textArea.value = '';
    card.classList.remove('complete');
    hideCardWarning(card);
    // 再生成ボタン・pendingRetry から同じ音声を再送できるよう、カードに払い出しペイロードを保持する
    card._retryPayload = { base64Audio, mimeType, recordSeconds };

    // 音声長に応じた可変タイムアウト（thinking対応モデルの初回トークン待ちが長引き得るため）
    const timeoutMs = 60000 + Math.round((recordSeconds || 0) * 500);

    const storage = await new Promise(resolve => chrome.storage.local.get({ customPrompt: null }, resolve));
    const prompt = storage.customPrompt || DEFAULT_PROMPT;
    const isCustomPrompt = !!storage.customPrompt;

    const body = JSON.stringify({
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64Audio } }] }],
      // C1: Gemini 3.x系ではサンプリングパラメータ（temperature/topP等）の指定自体が非推奨のため削除。
      // thinkingConfig は P0-2（thinkingトークンがmaxOutputTokensに算入されるか）の実機確認が済むまで見送り。
      generationConfig: {
        maxOutputTokens: 2048
      }
    });

    let modelIndex = 0; // MODEL_CHAIN 上の現在位置
    let sendCount = 0; // 予算消費（初回送信＋障害リトライ＋品質再生成の合計）
    let consecutiveOverloadedSameModel = 0; // 同一モデルでの503連続回数
    let regenAttemptsOnCurrentModel = 0; // 現在のモデルでの品質再生成回数
    let usedFallbackModel = false;
    let excludeKeyIndices = [];
    let backoffMs = 1000; // 指数バックオフ初期値
    let lastClassification = null;

    const giveUp = (finalMessage) => {
      updateStatus(finalMessage, 'error');
      card.classList.remove('complete');
      if (spinner) {
        spinner.style.display = '';
        spinner.style.color = '#e74c3c';
        spinner.innerHTML = '';
        const errLine = document.createElement('div');
        errLine.innerHTML = '<i class="fas fa-circle-exclamation"></i> ';
        errLine.appendChild(document.createTextNode(finalMessage));
        spinner.appendChild(errLine);
      }
      // 録音中でなければ、上部の停止・解析ボタンを「再試行」モードに切り替える
      const isRecording = mediaRecorder && mediaRecorder.state === 'recording';
      if (!isRecording) {
        pendingRetry = { base64Audio, card, mimeType, recordSeconds };
        setStopBtnMode('retry');
      }
    };

    // C3: 検証不合格の最終確定を共通化。テキスト表示＋履歴保存はするが自動コピーはしない。
    // giveUp と同様、録音中は再試行モードへ切り替えない（進行中の新規録音の停止操作を妨げないため）。
    const finalizeUnverified = (finalText, warnMsg, statusText) => {
      displayWithoutAutoCopy(card, finalText);
      showCardWarning(card, warnMsg);
      updateStatus(statusText, 'error');
      const isRecording = mediaRecorder && mediaRecorder.state === 'recording';
      if (!isRecording) {
        pendingRetry = { base64Audio, card, mimeType, recordSeconds };
        setStopBtnMode('retry');
      }
    };

    while (sendCount < MAX_SEND_BUDGET) {
      sendCount++;
      const model = MODEL_CHAIN[modelIndex];
      let keyInfo;
      try {
        keyInfo = await selectApiKey(excludeKeyIndices);
      } catch (err) {
        // キー未設定・全キー枯渇はここで即座に確定的な失敗（リトライしても変わらない）
        console.error('selectApiKey failed:', err);
        const msg = getErrorMessage(err);
        giveUp(msg.includes('上限') ? '本日の利用上限に達しました。時間をおいて再試行してください。音声は保全済みです。' : msg);
        return;
      }
      const { key, index: keyIndex } = keyInfo;

      const controller = new AbortController();
      let abortReason = null;
      let watchdogTimer = null;
      const resetWatchdog = () => {
        if (watchdogTimer) clearTimeout(watchdogTimer);
        watchdogTimer = setTimeout(() => {
          abortReason = 'watchdog';
          controller.abort();
        }, timeoutMs);
      };

      try {
        resetWatchdog();
        let response;
        try {
          response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${key}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
              body,
              signal: controller.signal
            }
          );
        } catch (networkErr) {
          if (networkErr && networkErr.name === 'AbortError') {
            throw Object.assign(new Error('通信がタイムアウトしました。'), { transient: 'network' });
          }
          if (networkErr instanceof TypeError) {
            throw Object.assign(new Error('通信に失敗しました。manifest の host_permissions / ネットワーク接続 / APIキー設定を確認してください。'), { transient: 'network' });
          }
          throw networkErr;
        }

        if (!response.ok) {
          let errJson = null;
          try { errJson = await response.json(); } catch {}
          const errStatus = errJson?.error?.status;
          const classification = classifyFailure(response.status, errStatus);
          const err = new Error(errJson?.error?.message ? `API Error: ${errJson.error.message}` : `API Error: ${response.status}`);
          err.classification = classification;
          err.status = response.status;
          err.errJson = errJson;
          err.headers = response.headers;
          throw err;
        }

        updateStatus('解析中（ストリーミング受信）', 'processing');

        let firstDeltaShown = false;
        const onDelta = (accumulated) => {
          resetWatchdog(); // チャンク到着のたびにウォッチドッグをリセット
          if (!firstDeltaShown) {
            card.classList.add('complete');
            if (spinner) spinner.style.display = 'none';
            firstDeltaShown = true;
          }
          textArea.value = accumulated;
          // ストリーミング中も末尾窓で繰り返しを検知し、確定を待たず即abortして再生成へ回す
          if (accumulated.length >= 60 && (detectCyclic(accumulated) || detectRepeatedLines(accumulated))) {
            abortReason = 'repetition';
            controller.abort();
          }
        };

        let { text, blockedReason, finishReason, aborted } = await consumeGeminiStream(response, onDelta, controller.signal);
        clearTimeout(watchdogTimer);
        watchdogTimer = null;

        if (aborted) {
          if (abortReason === 'repetition') {
            const err = new Error('繰り返し出力を検知しました。');
            err.qualityIssue = 'cyclic';
            throw err;
          }
          // watchdog abort（または想定外abort）はネットワーク系の一時障害として扱う
          const err = new Error('応答がタイムアウトしました。');
          err.transient = 'network';
          throw err;
        }

        // ストリームから何も取り出せなかった場合、安全ネットとして非ストリーミングで再試行
        if ((!text || !text.trim()) && !blockedReason) {
          console.warn('[AI Medical Scribe] streaming returned empty; retrying with non-streaming endpoint');
          updateStatus('ストリームが空、通常リクエストで再試行中', 'processing');
          const fb = await callGenerateContentOnce(model, key, body);
          text = fb.text;
          blockedReason = fb.blockedReason || blockedReason;
          finishReason = fb.finishReason || finishReason;
          if (text) textArea.value = text;
        }

        if (blockedReason) {
          const err = new Error(`生成がブロックされました: ${blockedReason}`);
          err.blocked = true;
          throw err;
        }

        // --- C3: 出力検証ゲート（自動コピーの直前） ---
        const validation = validateOutput(text, finishReason, isCustomPrompt);

        if (validation.ok) {
          // 使用回数の計上は成功時に1回だけ。計上保存の失敗で成功結果を捨てない（soft-limitのため非致命）。
          await consumeApiKey(keyIndex).catch(err => console.error('consumeApiKey failed:', err));
          // クリップボード/カルテ本文は常にクリーンに保つ（ツール由来の注記を混入させない）。
          await updateCardContent(card, text.trim());
          // バックアップモデルで生成した場合は、本文を汚さずカード上の注記で注意喚起する。
          if (usedFallbackModel) {
            showCardWarning(card, `※バックアップモデル（${model}）で生成しました。内容を特に慎重にご確認ください。`);
          }
          card._retryPayload = { base64Audio, mimeType, recordSeconds };
          card._usedModel = model;
          pendingRetry = null;
          // D1: 解析が確定成功したので一時保存済み音声は不要 → 削除（fail-soft）
          if (card._recordId != null) {
            const idToDelete = card._recordId;
            card._recordId = null;
            deletePendingAudio(idToDelete).catch(err => console.error('deletePendingAudio failed:', err));
          }
          return;
        }

        // MAX_TOKENSで打ち切られただけ（繰り返しなし）なら、再生成しても長さ上限は同じで無意味。
        // 患者音声の不要な再送を避け、即座に警告表示＋手動コピーへ回す。
        if (validation.reason === 'truncated') {
          finalizeUnverified(text.trim(), validation.warn, '出力が長すぎて途中で打ち切られました。内容を確認してください。');
          return;
        }

        // --- C6: 品質再生成（繰り返し/空/不完全の場合に自動再送） ---
        if (sendCount >= MAX_SEND_BUDGET) {
          // 予算切れ。最終テキストは表示・履歴保存し、自動コピーはしない。
          finalizeUnverified(text.trim(), validation.warn || '出力の検証に失敗しました。内容を確認のうえ手動でコピーしてください。', '自動再生成の上限に達しました。内容を確認してください。');
          return;
        }

        if (regenAttemptsOnCurrentModel === 0) {
          regenAttemptsOnCurrentModel++;
          updateStatus(`出力品質に問題を検知、再生成中（2回目）…`, 'processing');
          continue; // 同一モデルでもう1回
        } else if (!usedFallbackModel && modelIndex < MODEL_CHAIN.length - 1) {
          modelIndex++;
          usedFallbackModel = true;
          regenAttemptsOnCurrentModel = 0;
          consecutiveOverloadedSameModel = 0;
          updateStatus(`出力品質に問題を検知、バックアップモデルで再生成中…`, 'processing');
          continue;
        } else {
          // フォールバックモデルでも駄目。ユーザーの手動判断に委ねる。
          finalizeUnverified(text.trim(), validation.warn || '出力の検証に失敗しました。内容を確認のうえ手動でコピーしてください。', '出力品質の自動修復に失敗しました。内容を確認してください。');
          return;
        }

      } catch (err) {
        if (watchdogTimer) clearTimeout(watchdogTimer);

        // ブロック・品質検知の再送は上のロジックで完結しているため、ここでは"送信そのものの失敗"のみ扱う
        if (err.blocked) {
          console.error('Blocked:', err);
          giveUp('安全フィルタにより生成がブロックされました。');
          return;
        }
        if (err.qualityIssue) {
          // ストリーミング中断の再送（同一モデル→フォールバックモデルの順で C6 と同じ規則を適用）
          if (sendCount >= MAX_SEND_BUDGET) {
            finalizeUnverified(textArea.value || '', '繰り返し出力を検知しました。内容を確認のうえ手動でコピーしてください。', '自動再生成の上限に達しました。内容を確認してください。');
            return;
          }
          if (regenAttemptsOnCurrentModel === 0) {
            regenAttemptsOnCurrentModel++;
            updateStatus(`出力品質に問題を検知、再生成中（2回目）…`, 'processing');
            continue;
          } else if (!usedFallbackModel && modelIndex < MODEL_CHAIN.length - 1) {
            modelIndex++;
            usedFallbackModel = true;
            regenAttemptsOnCurrentModel = 0;
            consecutiveOverloadedSameModel = 0;
            updateStatus(`出力品質に問題を検知、バックアップモデルで再生成中…`, 'processing');
            continue;
          } else {
            finalizeUnverified(textArea.value || '', '繰り返し出力を検知しました。内容を確認のうえ手動でコピーしてください。', '出力品質の自動修復に失敗しました。内容を確認してください。');
            return;
          }
        }

        // ネットワーク/watchdogの一時障害
        const classification = err.transient === 'network' ? 'network' : (err.classification || classifyFailure(err.status, err.errJson?.error?.status));
        lastClassification = classification;
        console.error('Process error:', err, { classification, sendCount });

        if (classification === 'permanent') {
          giveUp(mapErrorToUserMessage('permanent'));
          return;
        }

        if (sendCount >= MAX_SEND_BUDGET) {
          giveUp(mapErrorToUserMessage(classification === 'rate_limit' ? 'rate_limit' : 'server'));
          return;
        }

        if (classification === 'rate_limit') {
          // C4: 429時は当該キーを除外して次回は別キーを選ぶ（同一GCPプロジェクト発行の場合は効果なし＝P0-3未検証、
          // 別プロジェクト発行の場合のみ意味を持つ opportunistic な対策）
          excludeKeyIndices = [...excludeKeyIndices, keyIndex];
          consecutiveOverloadedSameModel = 0; // 503の「連続」記録はrate_limitで途切れる
          updateStatus(`利用上限のためキーを切替えて再試行中…`, 'processing');
        } else if (classification === 'overloaded') {
          consecutiveOverloadedSameModel++;
          if (consecutiveOverloadedSameModel >= 2 && modelIndex < MODEL_CHAIN.length - 1) {
            modelIndex++;
            usedFallbackModel = true;
            consecutiveOverloadedSameModel = 0;
            updateStatus(`Gemini側の障害です。バックアップモデルに切替えて再試行中…`, 'processing');
          } else {
            updateStatus(`Gemini側の障害です。自動再試行中（${sendCount}/${MAX_SEND_BUDGET}）…`, 'processing');
          }
        } else {
          consecutiveOverloadedSameModel = 0; // 503以外（network/server）で「連続」記録は途切れる
          updateStatus(`Gemini側の障害です。自動再試行中（${sendCount}/${MAX_SEND_BUDGET}）…`, 'processing');
        }

        // 指数バックオフ＋ジッタ。RetryInfo/Retry-Afterがあれば下限として尊重。
        const retryAfterSec = extractRetryDelaySeconds(err.errJson, err.headers);
        const jitter = Math.random() * 0.4 + 0.8; // 0.8〜1.2倍
        let waitMs = Math.min(backoffMs, 30000) * jitter;
        if (retryAfterSec) waitMs = Math.max(waitMs, retryAfterSec * 1000);
        backoffMs = Math.min(backoffMs * 2, 30000);
        await sleep(waitMs);
        continue;
      }
    }

    // 予算を使い切ってループを抜けた場合の保険（通常は上のreturnで抜ける）
    giveUp(mapErrorToUserMessage(lastClassification || 'server'));
  };

  // --- Initialize: Load History and Request Permission ---
  // D4: 保持期間（既定30日）より古い履歴を読み込み時に間引き、生存分のみ描画・永続化し直す。
  const loadHistory = async () => {
    const result = await new Promise(resolve => chrome.storage.local.get({ history: [], historyRetentionDays: 30 }, resolve));
    const retentionDays = Number(result.historyRetentionDays) > 0 ? Number(result.historyRetentionDays) : 30;
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const history = Array.isArray(result.history) ? result.history : [];
    const survivors = history.filter(item => (item.timestamp || 0) >= cutoff);

    survivors.forEach(item => {
      addResultCard(item.text, item.timestamp, true);
    });

    // 期限切れが存在した場合のみ、間引いた結果を書き戻す（fail-soft）
    if (survivors.length !== history.length) {
      try {
        chrome.storage.local.set({ history: survivors });
      } catch (err) {
        console.error('history pruning save failed:', err);
      }
    }
  };

  // D1: 起動時に未解析の一時保存音声を復元。まず期限切れ・上限超過を掃除してから残りを表示する。
  const restorePendingAudio = async () => {
    await prunePendingAudio();
    let records = [];
    try {
      records = await getAllPendingAudio();
    } catch (err) {
      console.error('getAllPendingAudio failed:', err);
      return;
    }
    records.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    records.forEach((record) => {
      const restoreCard = document.createElement('div');
      restoreCard.className = 'result-card';

      const header = document.createElement('div');
      header.className = 'card-header';
      const timeSpan = document.createElement('span');
      timeSpan.className = 'card-time';
      const d = new Date(record.timestamp || Date.now());
      timeSpan.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ' + d.toLocaleDateString();
      header.appendChild(timeSpan);

      const body = document.createElement('div');
      body.className = 'card-body';
      const warning = document.createElement('div');
      warning.className = 'card-warning';
      warning.style.display = 'flex';
      const warningText = document.createElement('span');
      warningText.className = 'card-warning-text';
      warningText.textContent = '未解析の録音があります。';
      warning.appendChild(warningText);

      const btnGroup = document.createElement('div');
      btnGroup.style.display = 'flex';
      btnGroup.style.gap = '6px';

      const retryBtn = document.createElement('button');
      retryBtn.className = 'card-btn regen-btn';
      retryBtn.innerHTML = '<i class="fas fa-rotate-right"></i> 再試行';
      const discardBtn = document.createElement('button');
      discardBtn.className = 'card-btn delete-btn';
      discardBtn.innerHTML = '<i class="fas fa-xmark"></i> 破棄';

      retryBtn.addEventListener('click', async () => {
        retryBtn.disabled = true;
        discardBtn.disabled = true;
        try {
          const base64Audio = await blobToBase64Fast(record.blob);
          const estSeconds = Math.round((record.blob.size || 0) / 3000);
          const newCard = addResultCard('', Date.now(), false);
          newCard._recordId = record.id;
          newCard._retryPayload = { base64Audio, mimeType: record.mimeType, recordSeconds: estSeconds };
          restoreCard.remove();
          runAnalysis(base64Audio, newCard, record.mimeType, estSeconds);
        } catch (err) {
          console.error('restore retry failed:', err);
          updateStatus('録音の復元に失敗: ' + getErrorMessage(err), 'error');
          retryBtn.disabled = false;
          discardBtn.disabled = false;
        }
      });

      discardBtn.addEventListener('click', () => {
        if (!confirm('この未解析の録音を破棄しますか？診察音声は復元できなくなります。')) return;
        deletePendingAudio(record.id)
          .catch(err => console.error('deletePendingAudio failed:', err))
          .finally(() => restoreCard.remove());
      });

      btnGroup.appendChild(retryBtn);
      btnGroup.appendChild(discardBtn);
      warning.appendChild(btnGroup);
      body.appendChild(warning);

      restoreCard.appendChild(header);
      restoreCard.appendChild(body);
      resultsList.prepend(restoreCard);
    });
  };

  const requestMicPermission = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      updateStatus('待機中');
      micErrorContainer.style.display = 'none';
    } catch (err) {
      console.warn('Microphone permission status:', err.name || err);
      handleMicError(err);
    }
  };

  // --- Events ---
  startBtn.addEventListener('click', startRecording);
  // 停止・解析 / 再試行 の二役を担うボタンのディスパッチャ
  stopBtn.addEventListener('click', () => {
    if (stopBtn.dataset.mode === 'retry' && pendingRetry) {
      const { base64Audio, card, mimeType, recordSeconds } = pendingRetry;
      pendingRetry = null;
      setStopBtnMode('idle');
      hideCardWarning(card);
      runAnalysis(base64Audio, card, mimeType, recordSeconds);
    } else {
      stopRecording();
    }
  });
  openOptionsBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'options.html' });
  });
  clearHistoryBtn.addEventListener('click', () => {
    if (confirm('すべての履歴を削除しますか？')) {
      resultsList.innerHTML = '';
      chrome.storage.local.set({ history: [] });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "toggle-recording") {
      (mediaRecorder && mediaRecorder.state === 'recording') ? stopRecording() : startRecording();
    }
  });

  openSettingsBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: `chrome://settings/content/siteDetails?site=chrome-extension%3A%2F%2F${chrome.runtime.id}` });
  });

  // --- Final Execution ---
  try {
    const debugResult = await new Promise(resolve => chrome.storage.local.get({ debugMode: false }, resolve));
    debugMode = !!debugResult.debugMode;
  } catch (err) {
    console.error('debugMode load failed:', err);
  }
  await loadHistory();
  restorePendingAudio().catch(err => console.error('restorePendingAudio failed:', err));
  requestMicPermission();
});
