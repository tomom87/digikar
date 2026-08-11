// デジカル内部APIを MAIN world で叩いて病名コンテキスト取得／病名登録を行う。
// digikar.ts と同じ「executeScript(world:'MAIN') + Cookie + X-XSRF-TOKEN」方式。
import { isDigikarUrl } from '../digikar';
import type { ByomeiContext } from './logic';

export type RegisterItem = {
  disease_name_id: number | null;
  code: string;
  name: string;
  started_on: string;
  suspected: boolean;
  primary: boolean;
  acute: boolean;
};

export type RegisterResult = { ok: boolean; name: string; id?: number; error?: string };

/**
 * MAIN world 実行。既存病名＋当日処方＋頻用病名リストを一括取得（GETのみ・無変更）。
 */
export function fetchByomeiContextInDigikar(): Promise<{
  success: boolean;
  data?: ByomeiContext;
  error?: string;
}> {
  return new Promise(async (resolve) => {
    try {
      const m = location.pathname.match(/\/patients\/(\d+)(?:[/?#]|$)/);
      if (!m) {
        resolve({ success: false, error: '患者カルテのページ（/patients/数字）を開いてから実行してください' });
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
        if (!r.ok) throw new Error(`HTTP ${r.status} ${path}`);
        return r.json();
      };

      // 患者名
      let patientName = '';
      try {
        const pj = await apiGet(`/public_api/patients/${pid}`);
        patientName = pj?.patient?.name || pj?.name || '';
      } catch {
        /* noop */
      }

      // 既存病名（未転帰＝active、転帰済み含めて all も保持）
      const existingActiveCodes: string[] = [];
      const existingAll: { code: string; name: string; resulted_on: string | null }[] = [];
      const dj = await apiGet(`/public_api/patients/${pid}/patient_disease_names`);
      const dn: any[] = dj?.patient_disease_names || [];
      for (const d of dn) {
        const code: string = d?.disease_name?.code || '';
        if (!code) continue;
        const name: string = d?.label || d?.disease_name?.label || '';
        const resulted_on: string | null = d?.resulted_on ?? null;
        existingAll.push({ code, name, resulted_on });
        if (!resulted_on) existingActiveCodes.push(code);
      }

      // 当日処方（保存済みカルテのみ。未保存ドラフトはAPIに無い）
      const now = new Date();
      const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const drugs: { yj7: string; yj12: string; name: string; recept: string }[] = [];
      const tests: { recept: string; name: string; full: string }[] = [];
      const seen = new Set<string>();
      const seenT = new Set<string>();
      try {
        const kj = await apiGet(
          `/public_api/patients/${pid}/kartes/daily/${ymd}?include_reference=true&renew_masters_for=${ymd}`,
        );
        for (const ka of kj?.kartes || []) {
          for (const t of ka?.treatments || []) {
            const tc = t?.treatment_type?.code;
            if (tc === 'medication') {
              for (const it of t?.items || []) {
                if (it?.item_type !== 'drug') continue;
                const drug = it?.drug;
                if (!drug) continue;
                const yj12 = String(drug?.national_standard_code_12 || '');
                const yj7 = yj12.slice(0, 7);
                const key = `${yj7}|${drug?.name || ''}`;
                if (!yj7 || seen.has(key)) continue;
                seen.add(key);
                drugs.push({
                  yj7,
                  yj12,
                  name: drug?.name || '',
                  recept: String(drug?.recept_code || drug?.identical_key || ''),
                });
              }
            } else if (tc === 'examination') {
              // 検体検査オーダーのみ（採血料・判断料=treatment_master、算定外=dont_calculate は除外）
              for (const it of t?.items || []) {
                if (it?.item_type !== 'lab_examination') continue;
                if (it?.dont_calculate === true) continue;
                const m = it?.lab_examination_master;
                if (!m) continue;
                const recept = String(m?.recept_code || '');
                const name = String(m?.treatment_master_name || '');
                const full = String(m?.full_name || '');
                const key = recept || name || full;
                if (!key || seenT.has(key)) continue;
                seenT.add(key);
                tests.push({ recept, name, full });
              }
            }
          }
        }
      } catch {
        /* 当日カルテ未保存などはここに来る。drugs/tests空のまま返す */
      }

      // 頻用病名リスト（空キーワード＝頻用順、上限200）
      let freq: { id: number; code: string; label: string }[] = [];
      try {
        const fj = await apiGet(`/public_api/disease_names/search?keyword=`);
        freq = (fj?.disease_names || []).map((x: any) => ({ id: x.id, code: x.code, label: x.label }));
      } catch {
        /* noop */
      }

      resolve({
        success: true,
        data: { pid, today, patientName, existingActiveCodes, existingAll, drugs, tests, freq },
      });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

/**
 * MAIN world 実行。病名を複数POST登録。disease_name_id が無い項目は keyword 検索で code 一致解決。
 */
export function registerByomeiInDigikar(args: { items: RegisterItem[] }): Promise<{
  success: boolean;
  results?: RegisterResult[];
  error?: string;
}> {
  return new Promise(async (resolve) => {
    try {
      const m = location.pathname.match(/\/patients\/(\d+)(?:[/?#]|$)/);
      if (!m) {
        resolve({ success: false, error: '患者カルテのページを開いてから実行してください' });
        return;
      }
      const pid = m[1];
      const cookies = document.cookie.split(';').map((c) => c.trim());
      const xsrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='));
      const xsrfHeader = xsrf ? decodeURIComponent(xsrf.split('=')[1] || '') : '';
      const baseHeaders: Record<string, string> = { Accept: 'application/json' };
      if (xsrfHeader) baseHeaders['X-XSRF-TOKEN'] = xsrfHeader;

      const results: RegisterResult[] = [];
      for (const it of args.items || []) {
        try {
          let id = it.disease_name_id;
          if (!id) {
            const r = await fetch(
              `/public_api/disease_names/search?keyword=${encodeURIComponent(it.name)}`,
              { credentials: 'include', headers: baseHeaders },
            );
            const sj = r.ok ? await r.json() : null;
            const list: any[] = sj?.disease_names || [];
            const exact =
              list.find((x) => x.code === it.code) ||
              list.find((x) => x.label === it.name) ||
              list[0];
            id = exact?.id ?? null;
          }
          if (!id) {
            results.push({ ok: false, name: it.name, error: 'マスタID解決失敗' });
            continue;
          }
          const body = JSON.stringify({
            patient_disease_name: {
              disease_name_id: id,
              started_on: it.started_on,
              suspected: !!it.suspected,
              primary: !!it.primary,
              acute: !!it.acute,
              in_out_type: 'outpatient',
            },
          });
          const pr = await fetch(`/public_api/patients/${pid}/patient_disease_names`, {
            method: 'POST',
            credentials: 'include',
            headers: { ...baseHeaders, 'Content-Type': 'application/json' },
            body,
          });
          if (pr.status >= 200 && pr.status < 300) {
            const j = await pr.json().catch(() => null);
            results.push({ ok: true, name: it.name, id: j?.patient_disease_name?.id });
          } else {
            const txt = await pr.text().catch(() => '');
            results.push({ ok: false, name: it.name, error: `HTTP ${pr.status} ${txt.slice(0, 120)}` });
          }
        } catch (e) {
          results.push({ ok: false, name: it.name, error: String(e) });
        }
      }
      resolve({ success: true, results });
    } catch (e) {
      resolve({ success: false, error: String(e) });
    }
  });
}

// ===== active-tab ラッパ =====

async function activeDigikarTab(): Promise<{ id: number } | { error: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return { error: 'アクティブなタブが見つかりません' };
  if (!isDigikarUrl(tab.url)) return { error: 'デジカルのカルテ画面を開いてから実行してください' };
  return { id: tab.id };
}

export async function fetchByomeiContextFromActiveTab(): Promise<
  { ok: true; data: ByomeiContext } | { ok: false; error: string }
> {
  const t = await activeDigikarTab();
  if ('error' in t) return { ok: false, error: t.error };
  const results = await chrome.scripting.executeScript({
    target: { tabId: t.id },
    world: 'MAIN',
    func: fetchByomeiContextInDigikar,
  });
  const res = results[0]?.result;
  if (!res || !res.success || !res.data) {
    return { ok: false, error: res?.error || '取得に失敗しました' };
  }
  return { ok: true, data: res.data };
}

export async function registerByomeiFromActiveTab(
  items: RegisterItem[],
): Promise<{ ok: true; results: RegisterResult[] } | { ok: false; error: string }> {
  const t = await activeDigikarTab();
  if ('error' in t) return { ok: false, error: t.error };
  const results = await chrome.scripting.executeScript({
    target: { tabId: t.id },
    world: 'MAIN',
    func: registerByomeiInDigikar,
    args: [{ items }],
  });
  const res = results[0]?.result;
  if (!res || !res.success) {
    return { ok: false, error: res?.error || '登録に失敗しました' };
  }
  return { ok: true, results: res.results || [] };
}
