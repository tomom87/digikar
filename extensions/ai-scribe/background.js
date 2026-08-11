// =====================================================================
// background.js — Service Worker（院内版）
// 役割:
//  1. サイドパネルの起動挙動
//  2. offscreen ドキュメント（録音+解析エンジン）のライフサイクル管理
//  3. content script / サイドパネル ⇔ offscreen のメッセージ中継
//  4. offscreen からの UI イベント（トースト/録音状態）をデジカルのタブへ転送
// =====================================================================

const DIGIKAR_MATCH = /^https:\/\/([a-z0-9-]+\.)?digikar\.(jp|co\.jp)\//i;

// アイコンクリックでサイドパネルを開く
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((e) => console.error("SidePanel setting error:", e));

// --- offscreen ライフサイクル ---
let creatingOffscreen = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }
  try {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: "offscreen.html",
      // USER_MEDIA: マイク録音 / CLIPBOARD: カルテ本文の自動コピー
      reasons: ["USER_MEDIA", "CLIPBOARD"],
      justification:
        "診察音声の録音と、生成したカルテ本文の自動クリップボードコピーを行うため。",
    });
    await creatingOffscreen;
  } catch (err) {
    console.error("Failed to create offscreen document:", err);
    throw err;
  } finally {
    creatingOffscreen = null;
  }
}

// offscreen へ op を送る。作成直後はリスナ未登録のことがあるためリトライする。
async function sendToOffscreen(op, extra) {
  await ensureOffscreen();
  let lastErr;
  for (let i = 0; i < 5; i++) {
    try {
      return await chrome.runtime.sendMessage(
        Object.assign({ target: "offscreen", op }, extra || {})
      );
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  console.warn("sendToOffscreen failed:", op, lastErr && lastErr.message);
}

// offscreen の UI イベントをデジカルの全タブへ転送（トースト表示・録音状態同期）
async function forwardToDigikarTabs(payload) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      if (t.id != null && t.url && DIGIKAR_MATCH.test(t.url)) {
        chrome.tabs
          .sendMessage(t.id, Object.assign({ channel: "scribe-ui" }, payload))
          .catch(() => {});
      }
    }
  } catch (e) {
    /* no-op */
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  // content script / サイドパネル → offscreen への操作要求
  if (msg.channel === "scribe") {
    if (msg.cmd === "start") sendToOffscreen("start", { patientKey: msg.patientKey });
    else if (msg.cmd === "stop") sendToOffscreen("stop", { reason: msg.reason });
    else if (msg.cmd === "toggle") sendToOffscreen("toggle");
    else if (msg.cmd === "retry") sendToOffscreen("retry");
    return; // 同期・応答不要
  }

  // offscreen → UI イベント。トースト/録音状態はデジカルのタブへ転送する。
  // （サイドパネルは同じ runtime ブロードキャストを直接受信して描画する）
  if (msg.from === "offscreen") {
    if (msg.event === "toast") {
      forwardToDigikarTabs({ event: "toast", msg: msg.msg, color: msg.color });
    } else if (msg.event === "recording-state") {
      forwardToDigikarTabs({ event: "recording-state", recording: msg.recording });
    }
    return;
  }

  // サイドパネルからの手動コピーのフォールバック（offscreen 経由でクリップボード書込）
  if (msg.action === "write-to-clipboard") {
    (async () => {
      try {
        await ensureOffscreen();
        const r = await chrome.runtime.sendMessage({
          target: "offscreen",
          op: "clipboard",
          data: msg.text,
        });
        sendResponse(
          r && r.success ? { success: true } : { success: false, error: r && r.error }
        );
      } catch (e) {
        sendResponse({ success: false, error: String(e) });
      }
    })();
    return true; // 非同期応答
  }
});

// キーボードショートカット（サイドパネル不要。offscreen が録音を持つ）
chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-recording") sendToOffscreen("toggle");
});
