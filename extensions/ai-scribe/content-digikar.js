// =====================================================================
// content-digikar.js — デジカル画面上の表示 ＋ 別患者への移動で自動停止
//  録音の開始/停止は拡張のキーボードショートカット（既定 Ctrl+Shift+L）で
//  トグルする（background.js → offscreen.js）。自動での録音「開始」はしない。
//  この content script の役割は2つ:
//   1. offscreen/SW から届くトースト（録音開始・停止・解析結果）を画面に表示
//   2. 録音中に「別患者のカルテ」に移動したら録音を自動で停止（音声の混在防止）
//      ※ 停止のみ。別患者カルテを開いても録音は自動では始まらない。
// =====================================================================
(function () {
  "use strict";

  let recording = false; // SW からの recording-state で同期される録音状態
  let recordingPatient = null; // 録音開始時（または録音中に最初に開いた）の患者ID

  // 診察（カルテ）画面の患者ID。実機URL: /karte/patients/{患者ID}/{診察日}?visitId=...
  function patientId() {
    const m = location.pathname.match(/\/karte\/patients\/(\d+)/);
    return m ? m[1] : null;
  }

  function send(cmd, extra) {
    try {
      chrome.runtime
        .sendMessage(Object.assign({ channel: "scribe", cmd }, extra || {}))
        .catch(() => {});
    } catch (e) {
      /* 拡張リロード直後などは無視 */
    }
  }

  // --- トースト表示（受付拡張と同じ見た目） ---
  function toast(text, color) {
    color = color || "#1976d2";
    const prev = document.getElementById("scribe-ext-toast");
    if (prev) prev.remove();
    const el = document.createElement("div");
    el.id = "scribe-ext-toast";
    el.textContent = text;
    el.style.cssText = `
      position: fixed; top: 20px; right: 20px; z-index: 100000;
      background: ${color}; color: #fff;
      padding: 12px 20px; border-radius: 6px;
      font-family: sans-serif; font-size: 14px; font-weight: bold;
      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      max-width: 360px;
    `;
    document.body.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, 3500);
  }

  // --- ルート評価：別患者のカルテに移ったら停止（開始はしない） ---
  function onRoute() {
    if (!recording) return;
    const pid = patientId();
    if (!pid) return; // 非カルテ画面（受付など）では何もしない＝録音は継続
    if (!recordingPatient) {
      // 録音開始時に患者画面でなかった場合、最初に開いた患者を基準にする
      recordingPatient = pid;
      return;
    }
    if (pid !== recordingPatient) {
      // 別患者へ移動 → 前患者の録音を確定・解析（音声の混在を防ぐ）
      send("stop", { reason: "patient-switch" });
      // recording は SW からの recording-state=false で訂正される
    }
  }

  // --- SPA のルート変化検知 ---
  function hookHistory() {
    const wrap = (type) => {
      const orig = history[type];
      return function () {
        const ret = orig.apply(this, arguments);
        window.dispatchEvent(new Event("scribe:locationchange"));
        return ret;
      };
    };
    try {
      history.pushState = wrap("pushState");
      history.replaceState = wrap("replaceState");
    } catch (e) {
      /* no-op */
    }
    window.addEventListener("popstate", () =>
      window.dispatchEvent(new Event("scribe:locationchange"))
    );
  }
  window.addEventListener("scribe:locationchange", () => setTimeout(onRoute, 60));

  // pushState を使わない遷移のためのポーリング保険（クエリ変化も拾う）
  let lastPath = location.pathname + location.search;
  setInterval(() => {
    const cur = location.pathname + location.search;
    if (cur !== lastPath) {
      lastPath = cur;
      onRoute();
    }
  }, 800);

  // --- SW からの UI メッセージ（トースト / 録音状態） ---
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.channel !== "scribe-ui") return;
    if (msg.event === "toast") {
      toast(msg.msg, msg.color);
    } else if (msg.event === "recording-state") {
      recording = !!msg.recording;
      // 録音開始時点の患者を基準として記憶（別患者に移ったら自動停止）
      recordingPatient = recording ? patientId() : null;
    }
  });

  hookHistory();
  console.log(
    "[院内AIスクライブ] content script (録音は Ctrl+Shift+L / 別患者で自動停止) activated on",
    location.host
  );
})();
