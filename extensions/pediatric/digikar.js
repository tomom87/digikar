// デジカル（電子カルテ）から患者基本情報と直近バイタル（体重）を取得する。
// MAIN world でカルテ画面のcookie付きで内部 public_api を叩く。

export function isDigikarUrl(url) {
  return !!url && /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//.test(url);
}

// MAIN world で実行される関数。クロージャを使わない単独関数にする。
function fetchPatientAndVitalsFromDigikar() {
  return new Promise(async (resolve) => {
    try {
      const m = location.pathname.match(/\/patients\/(\d+)(?:[/?#]|$)/);
      if (!m) {
        resolve({ success: false, error: '患者カルテのページではありません' });
        return;
      }
      const pid = m[1];
      const cookies = document.cookie.split(';').map((c) => c.trim());
      const xsrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='));
      const xsrfHeader = xsrf ? decodeURIComponent(xsrf.split('=')[1] || '') : '';

      const apiGet = async (path) => {
        const headers = { 'Accept': 'application/json' };
        if (xsrfHeader) headers['X-XSRF-TOKEN'] = xsrfHeader;
        const r = await fetch(path, { credentials: 'include', headers });
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${path}`);
        return r.json();
      };

      // 1) 患者基本（生年月日・氏名）
      let patient = null;
      try {
        const pj = await apiGet(`/public_api/patients/${pid}`);
        patient = (pj && (pj.patient || pj)) || null;
      } catch (e) {
        resolve({ success: false, error: '患者情報の取得に失敗: ' + String(e) });
        return;
      }
      if (!patient || !patient.id) {
        resolve({ success: false, error: '患者データが空です' });
        return;
      }

      // 2) バイタル（直近の体重）— 失敗は許容（体重が無いだけ）
      let weightKg = null;
      let vitalsDate = '';
      try {
        const vj = await apiGet(`/public_api/patients/${pid}/vitals`);
        const list = (vj && vj.vitals) || [];
        if (Array.isArray(list) && list.length > 0) {
          const dateOf = (v) =>
            v?.measured_on || v?.examined_on || v?.measured_at || v?.recorded_on || v?.created_at || '';
          list.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));

          const valOf = (v, keys) => {
            for (const k of keys) {
              const x = v?.[k];
              if (x != null && x !== '') {
                const n = parseFloat(x);
                if (!isNaN(n) && n > 0) return n;
              }
            }
            return null;
          };

          // 最新から走査して最初に体重が記録されているレコードを採用
          for (const v of list) {
            const w = valOf(v, ['weight', 'weight_kg']);
            if (w != null) {
              weightKg = w;
              vitalsDate = String(dateOf(v) || '');
              break;
            }
          }
        }
      } catch (e) {
        // バイタル取得失敗は許容
      }

      resolve({
        success: true,
        patient: patient,
        weightKg: weightKg,
        vitalsDate: vitalsDate
      });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

export async function detectPatientFromActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: fetchPatientAndVitalsFromDigikar
  });
  const res = results[0] && results[0].result;
  if (!res || !res.success || !res.patient) {
    return { ok: false, error: (res && res.error) || '患者情報の取得に失敗しました' };
  }
  const p = res.patient;
  if (!p.birthday || !/^\d{4}-\d{2}-\d{2}$/.test(p.birthday)) {
    return { ok: false, error: 'カルテに生年月日が登録されていません' };
  }
  return {
    ok: true,
    birthDate: p.birthday,
    name: p.name || '',
    weightKg: res.weightKg,
    vitalsDate: res.vitalsDate || ''
  };
}
