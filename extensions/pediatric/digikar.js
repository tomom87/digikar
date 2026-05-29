// デジカル（電子カルテ）から患者基本情報を取得する。
// MAIN world でカルテ画面のcookie付きで内部 public_api を叩く。

export function isDigikarUrl(url) {
  return !!url && /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//.test(url);
}

// MAIN world で実行される関数。クロージャを使わない単独関数にする。
function fetchPatientFromDigikar() {
  return new Promise((resolve) => {
    const m = location.pathname.match(/\/patients\/(\d+)(?:[/?#]|$)/);
    if (!m) {
      resolve({ success: false, error: '患者カルテのページではありません' });
      return;
    }
    const id = m[1];
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `/public_api/patients/${id}`, true);
    xhr.setRequestHeader('Accept', 'application/json');
    const cookies = document.cookie.split(';').map((c) => c.trim());
    const xsrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='));
    if (xsrf) {
      xhr.setRequestHeader('X-XSRF-TOKEN', decodeURIComponent(xsrf.split('=')[1] || ''));
    }
    xhr.withCredentials = true;
    xhr.onload = () => {
      try {
        const json = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        if (xhr.status >= 200 && xhr.status < 300) {
          const patient = json && (json.patient || json);
          if (patient && patient.id) {
            resolve({ success: true, patient: patient });
          } else {
            resolve({ success: false, error: '患者データが空です' });
          }
        } else {
          resolve({ success: false, error: `HTTP ${xhr.status}` });
        }
      } catch (e) {
        resolve({ success: false, error: String(e) });
      }
    };
    xhr.onerror = () => resolve({ success: false, error: 'Network error' });
    xhr.send();
  });
}

export async function detectBirthDateFromActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: fetchPatientFromDigikar
  });
  const res = results[0] && results[0].result;
  if (!res || !res.success || !res.patient) {
    return { ok: false, error: (res && res.error) || '患者情報の取得に失敗しました' };
  }
  const p = res.patient;
  if (!p.birthday || !/^\d{4}-\d{2}-\d{2}$/.test(p.birthday)) {
    return { ok: false, error: 'カルテに生年月日が登録されていません' };
  }
  return { ok: true, birthDate: p.birthday, name: p.name || '' };
}
