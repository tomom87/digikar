// =====================================================================
// popup.js — サイドパネル（ビューア/設定入口/マイク許可）
// 録音・解析の実体は offscreen エンジンが持つ。ここはその状態表示と
// 履歴閲覧・手動コピー、そして初回のマイク許可を担う。
// =====================================================================
document.addEventListener("DOMContentLoaded", async () => {
  const startBtn = document.getElementById("start-btn");
  const stopBtn = document.getElementById("stop-btn");
  const statusMsg = document.getElementById("status-msg");
  const openOptionsBtn = document.getElementById("open-options");
  const clearHistoryBtn = document.getElementById("clear-history");
  const resultsList = document.getElementById("results-list");
  const cardTemplate = document.getElementById("result-card-template");
  const micErrorContainer = document.getElementById("mic-error-container");
  const grantMicBtn = document.getElementById("grant-mic-btn");
  const openSettingsBtn = document.getElementById("open-settings-btn");

  const liveCards = new Map(); // offscreen card id -> DOM card

  const updateStatus = (msg, type = "normal") => {
    statusMsg.textContent = msg;
    statusMsg.style.color =
      type === "error" ? "#e74c3c" : type === "processing" ? "#3498db" : "#7f8c8d";
  };

  const sendScribe = (cmd, extra) =>
    chrome.runtime.sendMessage(Object.assign({ channel: "scribe", cmd }, extra || {})).catch(() => {});

  // --- カード生成 ---
  const makeCard = (timestamp, { past = false, text = "" } = {}) => {
    const clone = cardTemplate.content.cloneNode(true);
    const card = clone.querySelector(".result-card");
    const timeSpan = clone.querySelector(".card-time");
    const textArea = clone.querySelector(".result-text");
    const copyBtn = clone.querySelector(".copy-btn");
    const deleteBtn = clone.querySelector(".delete-btn");
    const regenBtn = clone.querySelector(".regen-btn");

    const ts = timestamp || Date.now();
    card.dataset.timestamp = ts;
    const date = new Date(ts);
    timeSpan.textContent =
      date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
      " " +
      date.toLocaleDateString();

    if (past) {
      card.classList.add("complete");
      textArea.value = text;
    }

    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(textArea.value);
      } catch (err) {
        try {
          const res = await chrome.runtime.sendMessage({
            action: "write-to-clipboard",
            text: textArea.value,
          });
          if (!res || !res.success) throw new Error(res?.error || "コピーに失敗しました");
        } catch (e2) {
          updateStatus("コピーに失敗しました", "error");
          return;
        }
      }
      const icon = copyBtn.querySelector("i");
      icon.className = "fas fa-check";
      setTimeout(() => (icon.className = "fas fa-copy"), 1500);
    });

    deleteBtn.addEventListener("click", async () => {
      const t = parseInt(card.dataset.timestamp);
      const val = textArea.value;
      card.remove();
      try {
        const { history = [] } = await new Promise((r) =>
          chrome.storage.local.get({ history: [] }, r)
        );
        const filtered = history.filter((h) => !(h.timestamp === t && h.text === val));
        chrome.storage.local.set({ history: filtered });
      } catch (e) {
        /* no-op */
      }
    });

    regenBtn.addEventListener("click", () => {
      hideWarning(card);
      sendScribe("retry");
    });

    resultsList.prepend(card);
    return card;
  };

  const showWarning = (card, message) => {
    const w = card.querySelector(".card-warning");
    const t = card.querySelector(".card-warning-text");
    if (!w || !t) return;
    t.textContent = message;
    w.style.display = "flex";
  };
  const hideWarning = (card) => {
    const w = card.querySelector(".card-warning");
    if (w) w.style.display = "none";
  };

  const setRecordingUI = (recording) => {
    startBtn.disabled = recording;
    stopBtn.disabled = !recording;
    startBtn.classList.toggle("recording", recording);
  };

  // --- offscreen からのイベント受信 ---
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.from !== "offscreen") return;
    if (msg.event === "status") {
      updateStatus(msg.msg, msg.type);
    } else if (msg.event === "recording-state") {
      setRecordingUI(!!msg.recording);
      if (msg.recording) micErrorContainer.style.display = "none";
    } else if (msg.event === "card-new") {
      const card = makeCard(msg.timestamp);
      liveCards.set(msg.id, card);
    } else if (msg.event === "stream") {
      const card = liveCards.get(msg.id);
      if (card) {
        card.classList.add("complete");
        card.querySelector(".result-text").value = msg.text;
      }
    } else if (msg.event === "result") {
      let card = liveCards.get(msg.id);
      if (!card) card = makeCard(msg.timestamp);
      card.dataset.timestamp = msg.timestamp || card.dataset.timestamp;
      card.classList.add("complete");
      card.querySelector(".result-text").value = msg.text;
      if (msg.warn) showWarning(card, msg.warn);
      else hideWarning(card);
      liveCards.delete(msg.id);
    } else if (msg.event === "fail") {
      const card = liveCards.get(msg.id);
      if (card) {
        const spinner = card.querySelector(".loading-spinner");
        if (spinner) {
          spinner.style.color = "#e74c3c";
          spinner.innerHTML = "";
          const line = document.createElement("div");
          line.innerHTML = '<i class="fas fa-circle-exclamation"></i> ';
          line.appendChild(document.createTextNode(msg.msg || "解析に失敗しました。"));
          spinner.appendChild(line);
        }
        showWarning(card, "解析に失敗しました。音声は保全されています。再生成を押すと再試行します。");
      }
    } else if (msg.event === "toast") {
      // トーストはデジカル画面側に出るため、ここでは状態行に反映するのみ
      if (msg.msg) updateStatus(msg.msg, /失敗|エラー|未許可/.test(msg.msg) ? "error" : "normal");
    }
  });

  // --- マイク許可 ---
  // MV3: 実際に録音するのは offscreen ドキュメント（headless）。ここ（サイドパネル）や
  // ポップアップからの getUserMedia では、許可が offscreen 側に確実に引き継がれない。
  // そのため許可は request-mic.html を「実タブ」で開いて取得する。実タブなら許可ダイアログが
  // 確実に表示され、拡張オリジンに永続化されるため、以後は offscreen が無音で録音できる。
  // ここではプロンプトを出さず、現在の許可状態を読み取って導線の表示だけを制御する。
  const applyMicState = (state) => {
    micErrorContainer.style.display = state === "granted" ? "none" : "block";
  };

  const refreshMicStatus = async () => {
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const st = await navigator.permissions.query({ name: "microphone" });
        applyMicState(st.state);
        st.onchange = () => {
          applyMicState(st.state);
          if (st.state === "granted") updateStatus("マイクを許可しました。準備完了です。");
        };
        return;
      }
    } catch (e) {
      console.warn("permissions.query unsupported:", e && e.name);
    }
    // 判定できない環境では許可導線を出しておく（害はない）。
    micErrorContainer.style.display = "block";
  };

  const openMicGrantTab = () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("request-mic.html") });
    updateStatus("別タブでマイクの許可を行ってください。許可後、このパネルに戻ると反映されます。");
  };

  // --- イベント ---
  startBtn.addEventListener("click", () => sendScribe("start", { reason: "manual" }));
  stopBtn.addEventListener("click", () => sendScribe("stop", { reason: "manual" }));
  grantMicBtn.addEventListener("click", openMicGrantTab);
  // 別タブで許可 → このパネルに戻ってきたときに許可状態を反映する
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshMicStatus();
  });
  window.addEventListener("focus", refreshMicStatus);
  openOptionsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());
  openSettingsBtn.addEventListener("click", () => {
    chrome.tabs.create({
      url: `chrome://settings/content/siteDetails?site=chrome-extension%3A%2F%2F${chrome.runtime.id}`,
    });
  });
  clearHistoryBtn.addEventListener("click", () => {
    if (confirm("すべての履歴を削除しますか？")) {
      resultsList.innerHTML = "";
      liveCards.clear();
      chrome.storage.local.set({ history: [] });
    }
  });

  // --- 履歴読み込み（保持期間で間引き） ---
  const loadHistory = async () => {
    const result = await new Promise((resolve) =>
      chrome.storage.local.get({ history: [], historyRetentionDays: 30 }, resolve)
    );
    const retentionDays =
      Number(result.historyRetentionDays) > 0 ? Number(result.historyRetentionDays) : 30;
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const history = Array.isArray(result.history) ? result.history : [];
    const survivors = history.filter((item) => (item.timestamp || 0) >= cutoff);
    survivors.forEach((item) => makeCard(item.timestamp, { past: true, text: item.text }));
    if (survivors.length !== history.length) {
      try {
        chrome.storage.local.set({ history: survivors });
      } catch (e) {
        /* no-op */
      }
    }
  };

  await loadHistory();
  refreshMicStatus();
});
