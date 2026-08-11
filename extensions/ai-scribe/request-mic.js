// =====================================================================
// request-mic.js — マイク許可の取得（実タブ用）
// MV3 では offscreen ドキュメント／サイドパネル／ポップアップは
// マイク許可ダイアログを確実に出せない。このページは chrome.tabs で
// 「実タブ」として開かれ、そこで getUserMedia を呼ぶことで許可ダイアログを
// 確実に表示する。一度許可すれば拡張オリジンに永続化され、以後は
// offscreen ドキュメントが無音で録音できる。
// =====================================================================
const msg = document.getElementById("msg");
const grantBtn = document.getElementById("grant");
const hint = document.getElementById("hint");

const setMsg = (text, cls = "") => {
  msg.textContent = text;
  msg.className = cls;
};

const closeSelf = async () => {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab && tab.id != null) {
      chrome.tabs.remove(tab.id);
      return;
    }
  } catch (e) {
    /* fall through */
  }
  window.close();
};

const attempt = async () => {
  grantBtn.disabled = true;
  setMsg("マイクへのアクセスを求めています…（ダイアログが出たら「許可」を押してください）");
  hint.style.display = "none";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // 許可の確認だけが目的。トラックは即停止する。
    stream.getTracks().forEach((t) => t.stop());
    setMsg("✔ マイクを許可しました。数秒でこのタブは自動的に閉じます。", "ok");
    grantBtn.style.display = "none";
    setTimeout(closeSelf, 1800);
  } catch (err) {
    const name = (err && err.name) || String(err);
    console.warn("request-mic getUserMedia failed:", name);
    grantBtn.disabled = false;
    grantBtn.style.display = "";
    grantBtn.textContent = "もう一度許可する";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      setMsg("マイクの許可がブロックされています。下のボタンで再試行するか、下記のヒントを確認してください。", "err");
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      setMsg("マイクが見つかりません。マイクが正しく接続されているか確認してください。", "err");
    } else {
      setMsg("マイクの許可に失敗しました（" + name + "）。下のボタンで再試行してください。", "err");
    }
    hint.style.display = "block";
  }
};

grantBtn.addEventListener("click", attempt);
// タブとして開かれた直後に自動で試行（トップレベル文書なのでダイアログが確実に出る）。
attempt();
