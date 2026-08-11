// デジカル（電子カルテ）から患者情報を取得する共通モジュール。
// MAIN world でクッキー付きで内部 public_api を叩く前提。

export interface DigikarPatient {
  id: number;
  orca_patient_id?: string;
  name?: string;
  kana_name?: string;
  birthday?: string;
  gender?: { code?: number };
  zipcode?: string;
  prefecture?: { name?: string };
  city?: string;
  address1?: string;
  address2?: string;
  phone_number?: string;
  health_insurances?: Array<{
    insurer_number?: string;
    insured_card_symbol?: string;
    insured_card_number?: string;
  }>;
}

export interface DetectedPatient {
  digikarId: string;
  orcaPatientId: string;
  name: string;
  kana: string;
  gender: string;
  birthY: string;
  birthM: string;
  birthD: string;
  birthDate: string; // YYYY-MM-DD
  age: string;
  zip: string;
  address: string;
  tel: string;
  insurerNo: string;
  insuredNo: string;
}

export function isDigikarUrl(url: string | undefined): boolean {
  return !!url && /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//.test(url);
}

/**
 * デジカル画面上で実行する関数。MAIN world で動かして cookie 付きで内部API を叩く。
 */
export function fetchPatientFromDigikar(): Promise<{
  success: boolean;
  patient?: DigikarPatient;
  error?: string;
}> {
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
            resolve({ success: true, patient: patient as DigikarPatient });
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

export function digikarToDetected(p: DigikarPatient): DetectedPatient {
  const [familyName = '', givenName = ''] = (p.name || '').split(/[\s　]+/);
  const fullName = `${familyName} ${givenName}`.trim() || (p.name || '');
  const kana = (p.kana_name || '').trim();
  const gender = p.gender?.code === 1 ? '男' : p.gender?.code === 2 ? '女' : '';

  let birthY = '', birthM = '', birthD = '', age = '', birthDate = '';
  if (p.birthday && /^\d{4}-\d{2}-\d{2}$/.test(p.birthday)) {
    birthDate = p.birthday;
    const [y, m, d] = p.birthday.split('-');
    birthY = String(parseInt(y, 10));
    birthM = String(parseInt(m, 10));
    birthD = String(parseInt(d, 10));
    const today = new Date();
    const bd = new Date(`${y}-${m}-${d}`);
    let a = today.getFullYear() - bd.getFullYear();
    const beforeBirthday =
      today.getMonth() < bd.getMonth() ||
      (today.getMonth() === bd.getMonth() && today.getDate() < bd.getDate());
    if (beforeBirthday) a -= 1;
    age = String(a);
  }

  const addressParts = [p.prefecture?.name, p.city, p.address1, p.address2].filter(Boolean);
  const insurance = p.health_insurances && p.health_insurances[0];

  return {
    digikarId: String(p.id),
    orcaPatientId: p.orca_patient_id || '',
    name: fullName,
    kana,
    gender,
    birthY,
    birthM,
    birthD,
    birthDate,
    age,
    zip: p.zipcode || '',
    address: addressParts.join(''),
    tel: p.phone_number || '',
    insurerNo: insurance?.insurer_number || '',
    insuredNo: [insurance?.insured_card_symbol, insurance?.insured_card_number]
      .filter(Boolean)
      .join('-'),
  };
}

/**
 * アクティブタブがデジカルカルテなら、患者情報を取得して DetectedPatient を返す。
 * 失敗時は { ok: false, error } を返す。
 */
export async function detectFromActiveTab(): Promise<
  { ok: true; patient: DetectedPatient; rawName: string } | { ok: false; error: string }
> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: fetchPatientFromDigikar,
  });
  const res = results[0]?.result;
  if (!res || !res.success || !res.patient) {
    return { ok: false, error: res?.error || '患者情報の取得に失敗しました' };
  }
  return { ok: true, patient: digikarToDetected(res.patient), rawName: res.patient.name || '' };
}

// ===== 成人カード用：患者基本＋直近バイタル＋直近Cr を一括取得 =====

export interface AdultClinicalData {
  ageYears: string;
  sex: 'M' | 'F' | '';
  heightCm: string;
  weightKg: string;
  cr: string;
  sbp: string;
  dbp: string;
  rawName: string;
  warnings: string[]; // 取得できなかった/見つからなかった項目
  vitalsDate?: string;
  crDate?: string;
}

/**
 * MAIN world で実行。患者基本・バイタル・検査結果を順に取得し、成人カード用の数値を返す。
 * 各エンドポイントが空・404の場合はwarningに項目名を積む。
 */
export function fetchAdultDataFromDigikar(): Promise<{
  success: boolean;
  data?: {
    age: number | null;
    sex: 'M' | 'F' | '';
    name: string;
    heightCm: number | null;
    weightKg: number | null;
    sbp: number | null;
    dbp: number | null;
    cr: number | null;
    vitalsDate: string;
    crDate: string;
    warnings: string[];
  };
  error?: string;
}> {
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

      const apiGet = async (path: string): Promise<any> => {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (xsrfHeader) headers['X-XSRF-TOKEN'] = xsrfHeader;
        const r = await fetch(path, { credentials: 'include', headers });
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${path}`);
        return r.json();
      };

      const warnings: string[] = [];

      // 1) 患者基本
      let age: number | null = null;
      let sex: 'M' | 'F' | '' = '';
      let name = '';
      try {
        const pj = await apiGet(`/public_api/patients/${pid}`);
        const p = pj?.patient ?? pj;
        name = p?.name || '';
        if (p?.age != null) age = Number(p.age);
        else if (p?.birthday && /^\d{4}-\d{2}-\d{2}$/.test(p.birthday)) {
          const b = new Date(p.birthday);
          const t = new Date();
          let a = t.getFullYear() - b.getFullYear();
          const before =
            t.getMonth() < b.getMonth() ||
            (t.getMonth() === b.getMonth() && t.getDate() < b.getDate());
          if (before) a -= 1;
          age = a;
        }
        const gc = p?.gender?.code;
        if (gc === 1) sex = 'M';
        else if (gc === 2) sex = 'F';
      } catch (e) {
        warnings.push('患者基本情報');
      }

      // 2) バイタル
      let heightCm: number | null = null;
      let weightKg: number | null = null;
      let sbp: number | null = null;
      let dbp: number | null = null;
      let vitalsDate = '';
      try {
        const vj = await apiGet(`/public_api/patients/${pid}/vitals`);
        const list: any[] = vj?.vitals ?? [];
        if (Array.isArray(list) && list.length > 0) {
          // 日付フィールド候補で降順ソート
          const dateOf = (v: any) =>
            v?.measured_on || v?.examined_on || v?.measured_at || v?.recorded_on || v?.created_at || '';
          list.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));

          const valOf = (v: any, keys: string[]): number | null => {
            for (const k of keys) {
              const x = v?.[k];
              if (x != null && x !== '') {
                const n = parseFloat(x);
                if (!isNaN(n)) return n;
              }
            }
            return null;
          };

          // 最新の各項目を順に走査して埋める（最新でnullなら次のレコードを見る）
          for (const v of list) {
            if (heightCm == null) heightCm = valOf(v, ['height', 'height_cm']);
            if (weightKg == null) weightKg = valOf(v, ['weight', 'weight_kg']);
            if (sbp == null) sbp = valOf(v, ['blood_pressure_s', 'bp_s', 'sbp', 'systolic_blood_pressure']);
            if (dbp == null) dbp = valOf(v, ['blood_pressure_d', 'bp_d', 'dbp', 'diastolic_blood_pressure']);
            if (heightCm != null && weightKg != null && sbp != null && dbp != null) break;
          }
          vitalsDate = String(dateOf(list[0]) || '');
        }
        if (heightCm == null) warnings.push('身長');
        if (weightKg == null) warnings.push('体重');
        if (sbp == null) warnings.push('SBP');
        if (dbp == null) warnings.push('DBP');
      } catch (e) {
        warnings.push('バイタル取得失敗');
      }

      // 3) 検査結果（クレアチニン）
      let cr: number | null = null;
      let crDate = '';
      try {
        const ej = await apiGet(`/public_api/patients/${pid}/examination_results`);
        const results: any[] = ej?.examination_results ?? [];
        if (Array.isArray(results) && results.length > 0) {
          // examined_on で降順
          const dateOf = (r: any) => r?.examined_on || r?.examined_on_label || '';
          results.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));

          const isCr = (item: any): boolean => {
            const m = item?.examination_result_master;
            if (!m) return false;
            if (m.id === 572) return true;
            const n = String(m.name || '').replace(/\s/g, '');
            // 全角・半角クレアチニン両対応
            return /クレアチニン|ｸﾚｱﾁﾆﾝ|Creatinine/i.test(n);
          };

          for (const er of results) {
            const items: any[] = er?.examination_result_items ?? [];
            const hit = items.find(isCr);
            if (hit && hit.value != null && hit.value !== '') {
              const n = parseFloat(hit.value);
              if (!isNaN(n)) {
                cr = n;
                crDate = String(dateOf(er) || '');
                break;
              }
            }
          }
        }
        if (cr == null) warnings.push('Cr');
      } catch (e) {
        warnings.push('検査結果取得失敗');
      }

      resolve({
        success: true,
        data: { age, sex, name, heightCm, weightKg, sbp, dbp, cr, vitalsDate, crDate, warnings },
      });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

// ===== 患者サマリー（自由記述）の読み書き =====

export type SummaryResult = {
  summary: string;
  lockVersion: number;
  patientName: string;
};

/**
 * MAIN world で /public_api/patients/{pid}/summary を取得。
 */
export function fetchSummaryFromDigikar(): Promise<{
  success: boolean;
  data?: { summary: string; lockVersion: number; patientName: string };
  error?: string;
}> {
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
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (xsrfHeader) headers['X-XSRF-TOKEN'] = xsrfHeader;

      // 患者名
      let patientName = '';
      try {
        const pr = await fetch(`/public_api/patients/${pid}`, { credentials: 'include', headers });
        if (pr.ok) {
          const pj = await pr.json();
          patientName = pj?.patient?.name || pj?.name || '';
        }
      } catch {
        // ignore
      }

      const r = await fetch(`/public_api/patients/${pid}/summary`, { credentials: 'include', headers });
      if (!r.ok) {
        resolve({ success: false, error: `summary HTTP ${r.status}` });
        return;
      }
      const j = await r.json();
      const ps = j?.patient_summary ?? j;
      resolve({
        success: true,
        data: {
          summary: String(ps?.summary ?? ''),
          lockVersion: Number(ps?.lock_version ?? 0),
          patientName,
        },
      });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

/**
 * MAIN world で /public_api/patients/{pid}/summary を PUT 更新。
 * lock_version 必須（楽観ロック）。
 */
export function updateSummaryInDigikar(payload: {
  newSummary: string;
  lockVersion: number;
}): Promise<{
  success: boolean;
  data?: { lockVersion: number };
  error?: string;
}> {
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
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      if (xsrfHeader) headers['X-XSRF-TOKEN'] = xsrfHeader;

      const body = JSON.stringify({
        patient_summary: { summary: payload.newSummary, lock_version: payload.lockVersion },
      });
      const r = await fetch(`/public_api/patients/${pid}/summary`, {
        method: 'PUT',
        credentials: 'include',
        headers,
        body,
      });
      if (!r.ok) {
        resolve({ success: false, error: `summary update HTTP ${r.status}` });
        return;
      }
      const j = await r.json();
      const ps = j?.patient_summary ?? j;
      resolve({ success: true, data: { lockVersion: Number(ps?.lock_version ?? 0) } });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

export async function fetchSummaryFromActiveTab(): Promise<
  { ok: true; data: SummaryResult } | { ok: false; error: string }
> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: fetchSummaryFromDigikar,
  });
  const res = results[0]?.result;
  if (!res || !res.success || !res.data) {
    return { ok: false, error: res?.error || 'サマリー取得失敗' };
  }
  return { ok: true, data: res.data };
}

export async function updateSummaryInActiveTab(
  newSummary: string,
  lockVersion: number,
): Promise<{ ok: true; lockVersion: number } | { ok: false; error: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: updateSummaryInDigikar,
    args: [{ newSummary, lockVersion }],
  });
  const res = results[0]?.result;
  if (!res || !res.success || !res.data) {
    return { ok: false, error: res?.error || 'サマリー更新失敗' };
  }
  return { ok: true, lockVersion: res.data.lockVersion };
}

export async function detectAdultFromActiveTab(): Promise<
  { ok: true; data: AdultClinicalData } | { ok: false; error: string }
> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { ok: false, error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) {
    return { ok: false, error: 'デジカルのカルテ画面を開いてから実行してください' };
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: fetchAdultDataFromDigikar,
  });
  const res = results[0]?.result;
  if (!res || !res.success || !res.data) {
    return { ok: false, error: res?.error || 'カルテ情報の取得に失敗しました' };
  }
  const d = res.data;
  return {
    ok: true,
    data: {
      ageYears: d.age != null ? String(d.age) : '',
      sex: d.sex,
      heightCm: d.heightCm != null ? String(d.heightCm) : '',
      weightKg: d.weightKg != null ? String(d.weightKg) : '',
      sbp: d.sbp != null ? String(d.sbp) : '',
      dbp: d.dbp != null ? String(d.dbp) : '',
      cr: d.cr != null ? String(d.cr) : '',
      rawName: d.name,
      warnings: d.warnings,
      vitalsDate: d.vitalsDate,
      crDate: d.crDate,
    },
  };
}
