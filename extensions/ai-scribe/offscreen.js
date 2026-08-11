// =====================================================================
// offscreen.js — 録音 + 解析エンジン（院内版、ヘッドレス）
// サイドパネルではなく offscreen ドキュメントで動くため、診察画面を開いた
// 瞬間に（サイドパネルを開かずに）録音を自動開始できる。
// UI（サイドパネル/デジカルのトースト）へは chrome.runtime.sendMessage で
// イベントを通知する。解析ロジックは既存 popup.js からの移植。
// =====================================================================

// ---------- 診察音声の一時保存（IndexedDB, fail-soft） ----------
const PENDING_AUDIO_DB_NAME = "ai-medical-scribe-inhouse-db";
const PENDING_AUDIO_DB_VERSION = 1;
const PENDING_AUDIO_STORE = "pendingAudio";
const PENDING_AUDIO_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PENDING_AUDIO_MAX_COUNT = 10;

const openPendingAudioDb = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(PENDING_AUDIO_DB_NAME, PENDING_AUDIO_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDING_AUDIO_STORE)) {
        db.createObjectStore(PENDING_AUDIO_STORE, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDBのオープンに失敗しました。"));
  });

const putPendingAudio = async ({ blob, timestamp, mimeType }) => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, "readwrite");
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const req = store.add({ blob, timestamp, mimeType, status: "pending" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("音声の一時保存に失敗しました。"));
    });
  } finally {
    db.close();
  }
};

const getAllPendingAudio = async () => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, "readonly");
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("一時保存音声の読み込みに失敗しました。"));
    });
  } finally {
    db.close();
  }
};

const deletePendingAudio = async (id) => {
  const db = await openPendingAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PENDING_AUDIO_STORE, "readwrite");
      const store = tx.objectStore(PENDING_AUDIO_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error("一時保存音声の削除に失敗しました。"));
    });
  } finally {
    db.close();
  }
};

const prunePendingAudio = async () => {
  try {
    const all = await getAllPendingAudio();
    const now = Date.now();
    const expired = all.filter((r) => now - (r.timestamp || 0) > PENDING_AUDIO_MAX_AGE_MS);
    for (const r of expired) await deletePendingAudio(r.id).catch(() => {});
    let remaining = all.filter((r) => !expired.includes(r));
    remaining.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    while (remaining.length > PENDING_AUDIO_MAX_COUNT) {
      const oldest = remaining.shift();
      await deletePendingAudio(oldest.id).catch(() => {});
    }
  } catch (err) {
    console.error("prunePendingAudio failed:", err);
  }
};

// ---------- 定数 ----------
const MODEL_CHAIN = ["gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];
const MAX_SEND_BUDGET = 5;
const AUDIO_CONSTRAINTS = {
  audio: {
    channelCount: 1,
    sampleRate: 16000,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
};
const RECORDER_OPTIONS = { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 24000 };
const RECORDER_TIMESLICE_MS = 1000;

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

// ---------- 状態 ----------
let mediaRecorder = null;
let activeStream = null;
let recordStartedAt = null;
let apiKeyLock = Promise.resolve();
let pendingRetry = null; // { base64Audio, mimeType, recordSeconds }
let debugMode = false;

// ---------- ユーティリティ ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const getErrorMessage = (err) => {
  if (!err) return "不明なエラーが発生しました。";
  if (typeof err === "string") return err;
  if (err instanceof Error && err.message) return err.message;
  return String(err);
};

const blobToBase64Fast = async (blob) => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, buf.subarray(i, i + CHUNK));
  }
  return btoa(binary);
};

// UI 通知（サイドパネル + SW 経由でデジカルのトースト）
const emit = (event, extra) => {
  chrome.runtime
    .sendMessage(Object.assign({ from: "offscreen", event }, extra || {}))
    .catch(() => {});
};
const status = (msg, type = "normal") => emit("status", { msg, type });
const toast = (msg, color) => emit("toast", { msg, color });
const setRecordingState = (recording) => emit("recording-state", { recording });

// ---------- クリップボード ----------
const writeClipboard = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const el = document.getElementById("copy-area");
      el.value = text;
      el.focus();
      el.select();
      document.execCommand("copy");
      return true;
    } catch (e2) {
      console.error("clipboard write failed:", e2);
      return false;
    }
  }
};

// ---------- 履歴（chrome.storage が単一の永続先。offscreen が唯一の追記者） ----------
const saveResultToHistory = async (text, timestamp) => {
  try {
    const result = await new Promise((resolve) =>
      chrome.storage.local.get({ history: [] }, resolve)
    );
    const arr = Array.isArray(result.history) ? result.history : [];
    arr.push({ text, timestamp });
    const capped = arr.slice(-100);
    await new Promise((resolve) => chrome.storage.local.set({ history: capped }, resolve));
  } catch (err) {
    console.error("saveResultToHistory failed:", err);
  }
};

// ---------- APIキー管理 ----------
const withApiKeyLock = async (fn) => {
  const previous = apiKeyLock;
  let release;
  apiKeyLock = new Promise((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
};

const normalizeUsageLog = (keys, usageLog) => {
  const today = new Date().toISOString().split("T")[0];
  let normalized = usageLog || { date: today, counts: [] };
  if (normalized.date !== today) normalized = { date: today, counts: [] };
  const counts = Array.isArray(normalized.counts) ? normalized.counts.slice(0, keys.length) : [];
  while (counts.length < keys.length) counts.push(0);
  return { date: today, counts };
};

const selectApiKey = async (excludeIndices = []) => {
  return withApiKeyLock(
    () =>
      new Promise((resolve, reject) => {
        chrome.storage.local.get(["apiKeys", "usageLog"], (result) => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError.message || "APIキー設定の読み込みに失敗しました。");
            return;
          }
          const keys = result.apiKeys || [];
          if (!keys.some((k) => k && k.trim() !== ""))
            return reject("APIキーが設定されていません。サイドパネルの歯車アイコンから設定してください。");
          const usageLog = normalizeUsageLog(keys, result.usageLog);
          const activeIndex = keys.findIndex(
            (k, i) => k && k.trim() !== "" && usageLog.counts[i] < 20 && !excludeIndices.includes(i)
          );
          if (activeIndex === -1) return reject("全APIキーの使用回数上限に到達しました。");
          chrome.storage.local.set({ usageLog }, () => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError.message || "APIキー情報の保存に失敗しました。");
              return;
            }
            resolve({ key: keys[activeIndex], index: activeIndex });
          });
        });
      })
  );
};

const consumeApiKey = async (index) => {
  return withApiKeyLock(
    () =>
      new Promise((resolve, reject) => {
        chrome.storage.local.get(["apiKeys", "usageLog"], (result) => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError.message || "APIキー使用回数の保存に失敗しました。");
            return;
          }
          const keys = result.apiKeys || [];
          const usageLog = normalizeUsageLog(keys, result.usageLog);
          if (index >= 0 && index < usageLog.counts.length) usageLog.counts[index]++;
          chrome.storage.local.set({ usageLog }, () => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError.message || "APIキー使用回数の保存に失敗しました。");
              return;
            }
            resolve();
          });
        });
      })
  );
};

// ---------- エラー分類・出力検証 ----------
const classifyFailure = (statusCode, errStatus) => {
  if (statusCode === 429 || errStatus === "RESOURCE_EXHAUSTED") return "rate_limit";
  if (statusCode === 503 || errStatus === "UNAVAILABLE") return "overloaded";
  if (statusCode === 500 || statusCode === 502 || statusCode === 504 || errStatus === "INTERNAL")
    return "server";
  if (statusCode === 400 || statusCode === 401 || statusCode === 403 || statusCode === 404)
    return "permanent";
  return "server";
};

const extractRetryDelaySeconds = (errJson, headers) => {
  try {
    const details = errJson?.error?.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (typeof d?.retryDelay === "string") {
          const m = d.retryDelay.match(/([\d.]+)s/);
          if (m) return parseFloat(m[1]);
        }
      }
    }
  } catch {}
  if (headers && typeof headers.get === "function") {
    const ra = headers.get("Retry-After");
    if (ra) {
      const n = parseFloat(ra);
      if (!isNaN(n)) return n;
    }
  }
  return null;
};

const detectCyclic = (text) => {
  const win = text.slice(-300);
  for (let len = 6; len <= 60; len++) {
    if (win.length < len * 4) continue;
    for (let start = 0; start <= win.length - len * 4; start++) {
      const unit = win.slice(start, start + len);
      if (!unit.trim()) continue;
      let repeats = 1;
      let pos = start + len;
      while (win.slice(pos, pos + len) === unit) {
        repeats++;
        pos += len;
        if (repeats >= 4) return true;
      }
    }
  }
  return false;
};

const detectRepeatedLines = (text) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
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

const validateOutput = (text, finishReason) => {
  if (!text || !text.trim()) return { ok: false, reason: "empty", warn: "生成テキストが空です。" };
  const isRepetitive = detectCyclic(text) || detectRepeatedLines(text);
  if (!finishReason) return { ok: false, reason: "incomplete", warn: "ストリームが途中で切断された可能性があります。" };
  if (finishReason === "MAX_TOKENS") {
    return isRepetitive
      ? { ok: false, reason: "cyclic", warn: "繰り返し出力を検知し、上限トークンで打ち切られました。" }
      : { ok: false, reason: "truncated", warn: "出力が長すぎて途中で打ち切られた可能性があります。" };
  }
  if (isRepetitive) return { ok: false, reason: "cyclic", warn: "同じ内容の繰り返しを検知しました。" };
  if (finishReason !== "STOP")
    return { ok: false, reason: "incomplete", warn: `生成が正常終了しませんでした (finishReason: ${finishReason})` };
  return { ok: true, reason: "ok", warn: null };
};

const mapErrorToUserMessage = (classification) => {
  if (classification === "permanent") return "APIキーが無効か権限がありません。設定を確認してください。";
  if (classification === "rate_limit")
    return "本日の利用上限に達しました。時間をおいて再試行してください。音声は保全済みです。";
  return "Gemini側の障害で解析できませんでした。音声は保全済みです。時間をおいて再試行してください。";
};

// ---------- Gemini ストリームパーサ ----------
const consumeGeminiStream = async (response, onDelta) => {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const isSSE = contentType.includes("event-stream");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = "";
  let rawAll = "";
  let accumulated = "";
  let blockedReason = null;
  let finishReason = null;

  const handleJson = (obj) => {
    if (!obj) return;
    if (obj.promptFeedback?.blockReason) blockedReason = obj.promptFeedback.blockReason;
    const cand = obj.candidates?.[0];
    if (cand?.finishReason) finishReason = cand.finishReason;
    const parts = cand?.content?.parts;
    if (Array.isArray(parts)) {
      const delta = parts.map((p) => p.text || "").join("");
      if (delta) {
        accumulated += delta;
        onDelta(accumulated, delta);
      }
    }
  };

  const drainSSE = (flush = false) => {
    sseBuffer = sseBuffer.replace(/\r\n/g, "\n");
    let sep;
    while ((sep = sseBuffer.indexOf("\n\n")) >= 0) {
      const rawEvent = sseBuffer.slice(0, sep);
      sseBuffer = sseBuffer.slice(sep + 2);
      const payload = rawEvent
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^\s/, ""))
        .join("\n")
        .trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        handleJson(JSON.parse(payload));
      } catch (e) {
        if (debugMode) console.warn("SSE parse skipped:", e.message, payload.slice(0, 200));
        else console.warn("SSE parse skipped:", { name: e.name, message: e.message, bytes: payload.length });
      }
    }
    if (flush && sseBuffer.trim()) {
      const payload = sseBuffer
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^\s/, ""))
        .join("\n")
        .trim();
      if (payload && payload !== "[DONE]") {
        try {
          handleJson(JSON.parse(payload));
        } catch {}
      }
      sseBuffer = "";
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
      if (isSSE) sseBuffer += tail;
    }
    if (isSSE) drainSSE(true);
  } catch (err) {
    if (err && err.name === "AbortError") {
      return { text: accumulated, blockedReason, finishReason, contentType, raw: rawAll, aborted: true };
    }
    throw err;
  }

  if (!accumulated) {
    const trimmed = rawAll.trim();
    try {
      if (trimmed.startsWith("[")) {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) arr.forEach(handleJson);
      } else if (trimmed.startsWith("{")) {
        handleJson(JSON.parse(trimmed));
      } else {
        const lines = trimmed.split(/\r?\n/).filter((l) => l.startsWith("data:"));
        for (const l of lines) {
          const p = l.slice(5).trim();
          if (!p || p === "[DONE]") continue;
          try {
            handleJson(JSON.parse(p));
          } catch {}
        }
      }
    } catch (e) {
      console.warn("Fallback JSON parse failed:", e.message);
    }
  }

  if (!accumulated) {
    if (debugMode)
      console.warn("[院内AIスクライブ] stream produced no text.", {
        contentType,
        bytes: rawAll.length,
        finishReason,
        head: rawAll.slice(0, 500),
      });
    else
      console.warn("[院内AIスクライブ] stream produced no text.", {
        contentType,
        bytes: rawAll.length,
        finishReason,
      });
  }

  return { text: accumulated, blockedReason, finishReason, contentType, raw: rawAll, aborted: false };
};

const callGenerateContentOnce = async (model, key, body) => {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(
      data?.error?.message ? `API Error: ${data.error.message}` : `API Error: ${res.status}`
    );
    err.status = res.status;
    err.errStatus = data?.error?.status;
    err.errJson = data;
    throw err;
  }
  const parts = data?.candidates?.[0]?.content?.parts;
  const finishReason = data?.candidates?.[0]?.finishReason;
  const blockedReason = data?.promptFeedback?.blockReason;
  const text = Array.isArray(parts) ? parts.map((p) => p.text || "").join("").trim() : "";
  return { text, blockedReason, finishReason };
};

// ---------- 解析本体（ヘッドレス版） ----------
const runAnalysis = async (base64Audio, cardId, mimeType = "audio/webm", recordSeconds = 0) => {
  pendingRetry = { base64Audio, mimeType, recordSeconds };
  const timeoutMs = 60000 + Math.round((recordSeconds || 0) * 500);
  console.log("[院内AIスクライブ][解析] start", { model: MODEL_CHAIN[0], timeoutMs });

  const storage = await new Promise((resolve) =>
    chrome.storage.local.get({ customPrompt: null }, resolve)
  );
  const prompt = storage.customPrompt || DEFAULT_PROMPT;

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: base64Audio } }] }],
    generationConfig: { maxOutputTokens: 2048 },
  });

  let modelIndex = 0;
  let sendCount = 0;
  let consecutiveOverloadedSameModel = 0;
  let regenAttemptsOnCurrentModel = 0;
  let usedFallbackModel = false;
  let excludeKeyIndices = [];
  let backoffMs = 1000;
  let lastClassification = null;

  const finalizeOk = async (text, keyIndex, model) => {
    await consumeApiKey(keyIndex).catch((e) => console.error("consumeApiKey failed:", e));
    const ts = Date.now();
    const ok = await writeClipboard(text);
    await saveResultToHistory(text, ts);
    const warn = usedFallbackModel
      ? `※バックアップモデル（${model}）で生成しました。内容を特に慎重にご確認ください。`
      : null;
    emit("result", { id: cardId, text, verified: true, warn, timestamp: ts });
    if (ok) {
      status("カルテ本文をクリップボードにコピーしました。");
      toast("✔ カルテをコピーしました。貼り付けできます", "#4caf50");
    } else {
      status("解析は完了しましたが自動コピーに失敗しました。サイドパネルからコピーしてください。", "error");
      toast("解析完了（自動コピー失敗）。サイドパネルからコピーを", "#e53935");
    }
    pendingRetry = null;
  };

  const finalizeUnverified = async (text, warnMsg, statusText) => {
    const ts = Date.now();
    await saveResultToHistory(text, ts);
    emit("result", { id: cardId, text, verified: false, warn: warnMsg, timestamp: ts });
    status(statusText, "error");
    toast("解析結果に注意が必要です。内容をご確認ください", "#ff9800");
    pendingRetry = { base64Audio, mimeType, recordSeconds };
  };

  const giveUp = (finalMessage) => {
    emit("fail", { id: cardId, msg: finalMessage });
    status(finalMessage, "error");
    toast("解析に失敗しました（音声は保全済み）", "#e53935");
    pendingRetry = { base64Audio, mimeType, recordSeconds };
  };

  while (sendCount < MAX_SEND_BUDGET) {
    sendCount++;
    const model = MODEL_CHAIN[modelIndex];
    let keyInfo;
    try {
      keyInfo = await selectApiKey(excludeKeyIndices);
    } catch (err) {
      console.error("selectApiKey failed:", err);
      const msg = getErrorMessage(err);
      giveUp(
        msg.includes("上限")
          ? "本日の利用上限に達しました。時間をおいて再試行してください。音声は保全済みです。"
          : msg
      );
      return;
    }
    const { key, index: keyIndex } = keyInfo;

    const controller = new AbortController();
    let abortReason = null;
    let watchdogTimer = null;
    const resetWatchdog = () => {
      if (watchdogTimer) clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(() => {
        abortReason = "watchdog";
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
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
            body,
            signal: controller.signal,
          }
        );
      } catch (networkErr) {
        if (networkErr && networkErr.name === "AbortError")
          throw Object.assign(new Error("通信がタイムアウトしました。"), { transient: "network" });
        if (networkErr instanceof TypeError)
          throw Object.assign(
            new Error("通信に失敗しました。host_permissions / ネットワーク / APIキーを確認してください。"),
            { transient: "network" }
          );
        throw networkErr;
      }

      if (!response.ok) {
        let errJson = null;
        try {
          errJson = await response.json();
        } catch {}
        const errStatus = errJson?.error?.status;
        const classification = classifyFailure(response.status, errStatus);
        const err = new Error(
          errJson?.error?.message ? `API Error: ${errJson.error.message}` : `API Error: ${response.status}`
        );
        err.classification = classification;
        err.status = response.status;
        err.errJson = errJson;
        err.headers = response.headers;
        throw err;
      }

      status("解析中（ストリーミング受信）", "processing");
      console.log("[院内AIスクライブ][解析] response OK, streaming...", model);

      const onDelta = (accumulated) => {
        resetWatchdog();
        emit("stream", { id: cardId, text: accumulated });
        if (accumulated.length >= 60 && (detectCyclic(accumulated) || detectRepeatedLines(accumulated))) {
          abortReason = "repetition";
          controller.abort();
        }
      };

      let { text, blockedReason, finishReason, aborted } = await consumeGeminiStream(response, onDelta);
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
      console.log("[院内AIスクライブ][解析] stream done", {
        textLen: (text || "").length,
        finishReason,
        aborted,
        blockedReason,
      });

      if (aborted) {
        if (abortReason === "repetition") {
          const err = new Error("繰り返し出力を検知しました。");
          err.qualityIssue = "cyclic";
          throw err;
        }
        const err = new Error("応答がタイムアウトしました。");
        err.transient = "network";
        throw err;
      }

      if ((!text || !text.trim()) && !blockedReason) {
        console.warn("[院内AIスクライブ] streaming empty; retrying non-streaming");
        status("ストリームが空、通常リクエストで再試行中", "processing");
        const fb = await callGenerateContentOnce(model, key, body);
        text = fb.text;
        blockedReason = fb.blockedReason || blockedReason;
        finishReason = fb.finishReason || finishReason;
        if (text) emit("stream", { id: cardId, text });
      }

      if (blockedReason) {
        const err = new Error(`生成がブロックされました: ${blockedReason}`);
        err.blocked = true;
        throw err;
      }

      const validation = validateOutput(text, finishReason);

      if (validation.ok) {
        await finalizeOk(text.trim(), keyIndex, model);
        return;
      }

      if (validation.reason === "truncated") {
        await finalizeUnverified(
          text.trim(),
          validation.warn,
          "出力が長すぎて途中で打ち切られました。内容を確認してください。"
        );
        return;
      }

      if (sendCount >= MAX_SEND_BUDGET) {
        await finalizeUnverified(
          text.trim(),
          validation.warn || "出力の検証に失敗しました。内容を確認のうえ手動でコピーしてください。",
          "自動再生成の上限に達しました。内容を確認してください。"
        );
        return;
      }

      if (regenAttemptsOnCurrentModel === 0) {
        regenAttemptsOnCurrentModel++;
        status("出力品質に問題を検知、再生成中（2回目）…", "processing");
        continue;
      } else if (!usedFallbackModel && modelIndex < MODEL_CHAIN.length - 1) {
        modelIndex++;
        usedFallbackModel = true;
        regenAttemptsOnCurrentModel = 0;
        consecutiveOverloadedSameModel = 0;
        status("出力品質に問題を検知、バックアップモデルで再生成中…", "processing");
        continue;
      } else {
        await finalizeUnverified(
          text.trim(),
          validation.warn || "出力の検証に失敗しました。内容を確認のうえ手動でコピーしてください。",
          "出力品質の自動修復に失敗しました。内容を確認してください。"
        );
        return;
      }
    } catch (err) {
      if (watchdogTimer) clearTimeout(watchdogTimer);

      if (err.blocked) {
        console.error("Blocked:", err);
        giveUp("安全フィルタにより生成がブロックされました。");
        return;
      }
      if (err.qualityIssue) {
        if (sendCount >= MAX_SEND_BUDGET) {
          await finalizeUnverified(
            "",
            "繰り返し出力を検知しました。内容を確認のうえ手動でコピーしてください。",
            "自動再生成の上限に達しました。内容を確認してください。"
          );
          return;
        }
        if (regenAttemptsOnCurrentModel === 0) {
          regenAttemptsOnCurrentModel++;
          status("出力品質に問題を検知、再生成中（2回目）…", "processing");
          continue;
        } else if (!usedFallbackModel && modelIndex < MODEL_CHAIN.length - 1) {
          modelIndex++;
          usedFallbackModel = true;
          regenAttemptsOnCurrentModel = 0;
          consecutiveOverloadedSameModel = 0;
          status("出力品質に問題を検知、バックアップモデルで再生成中…", "processing");
          continue;
        } else {
          await finalizeUnverified(
            "",
            "繰り返し出力を検知しました。内容を確認のうえ手動でコピーしてください。",
            "出力品質の自動修復に失敗しました。内容を確認してください。"
          );
          return;
        }
      }

      const classification =
        err.transient === "network"
          ? "network"
          : err.classification || classifyFailure(err.status, err.errJson?.error?.status);
      lastClassification = classification;
      console.error("Process error:", err, { classification, sendCount });

      if (classification === "permanent") {
        giveUp(mapErrorToUserMessage("permanent"));
        return;
      }
      if (sendCount >= MAX_SEND_BUDGET) {
        giveUp(mapErrorToUserMessage(classification === "rate_limit" ? "rate_limit" : "server"));
        return;
      }

      if (classification === "rate_limit") {
        excludeKeyIndices = [...excludeKeyIndices, keyIndex];
        consecutiveOverloadedSameModel = 0;
        status("利用上限のためキーを切替えて再試行中…", "processing");
      } else if (classification === "overloaded") {
        consecutiveOverloadedSameModel++;
        if (consecutiveOverloadedSameModel >= 2 && modelIndex < MODEL_CHAIN.length - 1) {
          modelIndex++;
          usedFallbackModel = true;
          consecutiveOverloadedSameModel = 0;
          status("Gemini側の障害です。バックアップモデルに切替えて再試行中…", "processing");
        } else {
          status(`Gemini側の障害です。自動再試行中（${sendCount}/${MAX_SEND_BUDGET}）…`, "processing");
        }
      } else {
        consecutiveOverloadedSameModel = 0;
        status(`Gemini側の障害です。自動再試行中（${sendCount}/${MAX_SEND_BUDGET}）…`, "processing");
      }

      const retryAfterSec = extractRetryDelaySeconds(err.errJson, err.headers);
      const jitter = Math.random() * 0.4 + 0.8;
      let waitMs = Math.min(backoffMs, 30000) * jitter;
      if (retryAfterSec) waitMs = Math.max(waitMs, retryAfterSec * 1000);
      backoffMs = Math.min(backoffMs * 2, 30000);
      await sleep(waitMs);
      continue;
    }
  }

  giveUp(mapErrorToUserMessage(lastClassification || "server"));
};

// ---------- 録音 ----------
const isRecording = () => !!(mediaRecorder && mediaRecorder.state === "recording");

const startRecording = async () => {
  if (isRecording()) return; // 二重開始防止
  let stream;
  let recorder;
  try {
    stream = await navigator.mediaDevices.getUserMedia(AUDIO_CONSTRAINTS);
    let recorderOpts = RECORDER_OPTIONS;
    if (
      typeof MediaRecorder.isTypeSupported === "function" &&
      !MediaRecorder.isTypeSupported(RECORDER_OPTIONS.mimeType)
    ) {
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
        const mimeType = recorder.mimeType || "audio/webm";
        const audioBlob = new Blob(chunks, { type: mimeType });
        let recordSeconds = recordStartedAt ? (Date.now() - recordStartedAt) / 1000 : 0;
        if (!recordSeconds || recordSeconds <= 0)
          recordSeconds = audioBlob.size > 0 ? audioBlob.size / 3000 : 0;

        if (audioBlob.size === 0) {
          status("録音が空でした。解析をスキップします。", "error");
          toast("録音が空でした（無音？）。解析なし", "#ff9800");
          return;
        }

        const cardId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        emit("card-new", { id: cardId, timestamp: Date.now() });

        const pureMime = mimeType.split(";")[0];
        try {
          await putPendingAudio({ blob: audioBlob, timestamp: Date.now(), mimeType: pureMime });
        } catch (idbErr) {
          console.error("putPendingAudio failed:", idbErr);
        }
        const base64Audio = await blobToBase64Fast(audioBlob);
        console.log("[院内AIスクライブ][解析] onstop → runAnalysis", {
          bytesBase64: base64Audio.length,
          mimeType: pureMime,
          recordSeconds,
        });
        // 想定外の例外で「解析中」のまま無言で止まらないよう、必ず結果か失敗を UI に返す
        runAnalysis(base64Audio, cardId, pureMime, recordSeconds).catch((e) => {
          console.error("[院内AIスクライブ][解析] runAnalysis crashed:", e);
          emit("fail", { id: cardId, msg: "解析処理でエラーが発生しました: " + getErrorMessage(e) });
          status("解析でエラーが発生しました。offscreen のコンソールを確認してください。", "error");
          toast("解析でエラー（詳細はコンソール）", "#e53935");
        });
      } catch (err) {
        console.error("Post-stop processing error:", err);
        status("音声変換に失敗: " + getErrorMessage(err), "error");
        toast("音声変換に失敗しました", "#e53935");
      } finally {
        stream.getTracks().forEach((t) => t.stop());
        if (activeStream === stream) activeStream = null;
        if (mediaRecorder === recorder) mediaRecorder = null;
      }
    };

    recordStartedAt = Date.now();
    mediaRecorder.start(RECORDER_TIMESLICE_MS);
    setRecordingState(true);
    status("録音中...", "processing");
    toast("● 録音を開始しました", "#4caf50");
  } catch (err) {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (activeStream === stream) activeStream = null;
    if (mediaRecorder === recorder) mediaRecorder = null;
    setRecordingState(false);
    console.warn("Mic error:", err && err.name, err && err.message);
    if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
      status("マイクの許可が必要です。サイドパネルを開いて許可してください。", "error");
      toast("マイク未許可。拡張アイコンからサイドパネルを開き許可を", "#e53935");
    } else {
      status("マイクエラー: " + getErrorMessage(err), "error");
      toast("マイクエラー: " + getErrorMessage(err), "#e53935");
    }
  }
};

const stopRecording = () => {
  if (isRecording()) {
    mediaRecorder.stop();
    setRecordingState(false);
    status("解析リクエストを送信しました", "processing");
    toast("■ 録音停止・解析中…", "#ff9800");
  }
};

const retryLast = () => {
  if (!pendingRetry) {
    toast("再試行できる録音がありません", "#ff9800");
    return;
  }
  const { base64Audio, mimeType, recordSeconds } = pendingRetry;
  const cardId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  emit("card-new", { id: cardId, timestamp: Date.now() });
  runAnalysis(base64Audio, cardId, mimeType, recordSeconds);
};

// ---------- メッセージ受信 ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== "offscreen") return;
  if (msg.op === "start") {
    startRecording();
  } else if (msg.op === "stop") {
    stopRecording();
  } else if (msg.op === "toggle") {
    isRecording() ? stopRecording() : startRecording();
  } else if (msg.op === "retry") {
    retryLast();
  } else if (msg.op === "clipboard") {
    writeClipboard(msg.data)
      .then((ok) => sendResponse({ success: ok }))
      .catch((e) => sendResponse({ success: false, error: String(e) }));
    return true; // 非同期応答
  }
});

// ---------- 初期化 ----------
(async () => {
  try {
    const r = await new Promise((resolve) => chrome.storage.local.get({ debugMode: false }, resolve));
    debugMode = !!r.debugMode;
  } catch (e) {
    console.error("debugMode load failed:", e);
  }
  prunePendingAudio().catch((e) => console.error("prunePendingAudio failed:", e));
  console.log("[院内AIスクライブ] offscreen engine ready");
})();
