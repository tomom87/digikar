import { useState, useEffect, useRef } from 'react';
import type React from 'react';
import { callApi } from './api';
import {
  parseMonthlySummary,
  extractJobIdFromFilename,
  type ParsedMonthlySummary,
} from './parseMonthlySummary';

interface PendingPatient {
  id: string;
  patientNumber: string;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  birthDate: string;
  gender: number;
  phone: string;
  zipcode: string;
  prefectureId: number | null;
  city: string;
  address1: string;
  address2: string;
}

interface ImportResult {
  patientId: string;
  name: string;
  status: 'success' | 'error' | 'updated' | 'unchanged' | 'skip';
  orcaPatientId?: string;
  error?: string;
  message?: string;
}

interface RegisteredPatient {
  id: string;
  patientNumber: string;
  orcaPatientId: string;
  digikarPatientId: number | null;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  birthDate: string;
  gender: number;
  phone: string | null;
}

/** 日時フォーマット: 5/7（木）09:00 */
function fmtDateTimeJa(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  const wd = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd}（${wd}）${hh}:${mi}`;
}

interface DigikarScriptRequest extends Record<string, unknown> {
  action: string;
}

interface DigikarScriptResponse extends Record<string, unknown> {
  success: boolean;
  patientId?: string | null;
  data?: unknown;
  error?: string;
}

interface DigismaReservationResult {
  patientNumber: string;
  status: 'ok' | 'not_found' | 'no_future_reservation' | 'error';
  digismaVisitId?: string;
  state?: string;
  startAt?: string;
  endAt?: string | null;
  treatmentMenu?: string | null;
  error?: string;
}

interface DigismaScriptResponse {
  success: boolean;
  results?: DigismaReservationResult[];
  error?: string;
}

function isDigikarUrl(url: string | undefined): boolean {
  return !!url && /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//.test(url);
}

function isDigismaConsoleUrl(url: string | undefined): boolean {
  return !!url && /^https:\/\/(console\.)?digikar-smart\.jp\//.test(url);
}

function runDigikarScript(request: DigikarScriptRequest): Promise<DigikarScriptResponse> {
  function formatError(err: unknown): string {
    if (typeof err === 'object' && err !== null) {
      const errorObj = err as {
        body?: { patient?: { errors?: unknown } } | string;
        message?: string;
        status?: number;
      };
      const patientErrors = typeof errorObj.body === 'object' ? errorObj.body?.patient?.errors : undefined;
      if (patientErrors) return JSON.stringify(patientErrors);
      if (errorObj.message) return errorObj.message;
      if (errorObj.status) return `HTTP ${errorObj.status}`;
    }
    return String(err);
  }

  function digikarApi(method: string, path: string, body: unknown = null): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, path, true);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/json');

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
            resolve(json);
          } else {
            reject({ status: xhr.status, body: json });
          }
        } catch {
          reject({ status: xhr.status, body: xhr.responseText });
        }
      };
      xhr.onerror = () => reject(new Error('Network error'));
      xhr.send(body ? JSON.stringify(body) : null);
    });
  }

  async function handle(): Promise<DigikarScriptResponse> {
    try {
      if (request.action === 'digikar_getNewPatientNumber') {
        const data = await digikarApi('GET', '/public_api/patient_numbers/new');
        return { success: true, data };
      }

      // 現在のURLから患者IDを抽出し、患者詳細を取得
      if (request.action === 'digikar_detectCurrentPatient') {
        const url = location.href;
        const match = url.match(/\/patients\/(\d+)(?:[/?#]|$)/);
        if (!match) return { success: true, data: null };
        const patientId = match[1];
        const data = await digikarApi('GET', `/public_api/patients/${patientId}`);
        return { success: true, data };
      }

      if (request.action === 'digikar_searchPatient') {
        const keyword = request.keyword as string;
        const data = await digikarApi(
          'GET',
          `/public_api/current_medical_institution/patients?keyword=${encodeURIComponent(keyword)}&limit=10`,
        );
        return { success: true, data };
      }

      // デジカル全患者をカナ総当たりで列挙（offset/pageは無効なため）。
      // カナ1文字ずつkeyword検索 → 100件上限に達したら2文字で再検索 → ID重複排除。
      if (request.action === 'digikar_listAllPatients') {
        const KANA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポヴ';
        const seen = new Set<string>();
        const all: unknown[] = [];
        const asStr = (x: unknown): string | null => {
          if (x == null) return null;
          if (typeof x === 'object') {
            const o = x as Record<string, unknown>;
            return (o.name || o.label || o.full_name || o.label_name || null) as string | null;
          }
          return String(x);
        };
        const parseRow = (r: Record<string, unknown>) => {
          const p = (r.patient ? r.patient : r) as Record<string, unknown>;
          const pid = String(p.id || p.patient_id || '');
          if (!pid || seen.has(pid)) return;
          seen.add(pid);
          const gv = (p.gender && typeof p.gender === 'object')
            ? ((p.gender as Record<string, unknown>).label || (p.gender as Record<string, unknown>).short_label || (p.gender as Record<string, unknown>).code)
            : p.gender;
          all.push({
            id: pid,
            orca_patient_id: String(p.orca_patient_id || p.patient_number || ''),
            name: p.name || p.full_name || '',
            kana_name: p.kana_name || p.full_name_kana || '',
            birthday: p.birthday || '',
            age: p.age ?? null,
            gender: typeof p.gender === 'object' ? p.gender : (gv != null ? { code: gv } : undefined),
            phone_number: p.phone_number || p.phone_number2 || '',
            zip_code: asStr(p.zip_code) || asStr(p.zipcode) || '',
            address: [asStr(p.prefecture), asStr(p.city), asStr(p.address1), asStr(p.address2)].filter(Boolean).join(''),
            comment: p.comment || '',
            last_confirmed_on: p.last_confirmed_on || '',
          });
        };
        for (let i = 0; i < KANA.length; i++) {
          const ch = KANA[i];
          const res = await digikarApi('GET', `/public_api/current_medical_institution/patients?keyword=${encodeURIComponent(ch)}&limit=100`);
          const rows = Array.isArray(res) ? res : ((res as Record<string, unknown>)?.patients as unknown[] || []);
          for (const r of rows) parseRow(r as Record<string, unknown>);
          // 100件ちょうど＝上限張り付きなら2文字で再検索
          if (rows.length >= 100) {
            for (let j = 0; j < KANA.length; j++) {
              const res2 = await digikarApi('GET', `/public_api/current_medical_institution/patients?keyword=${encodeURIComponent(ch + KANA[j])}&limit=100`);
              const rows2 = Array.isArray(res2) ? res2 : ((res2 as Record<string, unknown>)?.patients as unknown[] || []);
              for (const r of rows2) parseRow(r as Record<string, unknown>);
            }
          }
        }
        return { success: true, data: all };
      }

      // 傷病名を一括取得（patient_idの配列を受け取り、各患者の傷病名を返す）
      if (request.action === 'digikar_fetchDiseases') {
        const pids = (request.pids as string[]) || [];
        const CHUNK = 15;
        const out: Array<{ patient_id: string; diseases: string }> = [];
        for (let di = 0; di < pids.length; di += CHUNK) {
          const slice = pids.slice(di, di + CHUNK);
          await Promise.all(slice.map(async (pid) => {
            for (let retry = 0; retry < 3; retry++) {
              try {
                const d = await digikarApi('GET', `/public_api/patients/${pid}/patient_disease_names`);
                const arr = Array.isArray(d) ? d : ((d as Record<string, unknown>)?.patient_disease_names as unknown[] || []);
                const labels = (arr as Array<Record<string, unknown>>)
                  .filter((x) => !x.resulted_on)
                  .map((x) => {
                    const dn = x.disease_name as Record<string, unknown> | undefined;
                    return (dn && (dn.label || dn.name)) || x.label || x.description || '';
                  })
                  .filter(Boolean);
                out.push({ patient_id: pid, diseases: [...new Set(labels)].slice(0, 8).join('|') });
                return;
              } catch {
                if (retry < 2) await new Promise((r) => setTimeout(r, 500));
              }
            }
            out.push({ patient_id: pid, diseases: '' });
          }));
        }
        return { success: true, data: out };
      }

      // 受付データ差分同期（指定日範囲のreception_listを全件取得）
      if (request.action === 'digikar_receptionSync') {
        const days = (request.days as string[]) || [];
        const doctorKeys = (request.doctorKeys as string[]) || [];
        const all: unknown[] = [];
        const rowsOf = (res: unknown): unknown[] => {
          if (Array.isArray(res)) return res;
          const obj = res as Record<string, unknown> | null;
          if (!obj) return [];
          for (const k of ['receptions', 'patient_visits', 'reception_list', 'list', 'items', 'data']) {
            if (Array.isArray(obj[k])) return obj[k] as unknown[];
          }
          for (const v of Object.values(obj)) { if (Array.isArray(v)) return v; }
          return [];
        };
        const getPid = (r: Record<string, unknown>) => {
          const p = r.patient as Record<string, unknown> | undefined;
          return (p && (p.id ?? p.patient_id)) ?? r.patient_id ?? null;
        };
        const getVid = (r: Record<string, unknown>) => r.id ?? r.patient_visit_id ?? r.visit_id ?? null;
        const resolveDoctor = (r: Record<string, unknown>): string => {
          const fromObj = (o: unknown): string | null => {
            if (o && typeof o === 'object') {
              const oo = o as Record<string, unknown>;
              return (oo.name || oo.full_name || oo.label || oo.display_name || oo.doctor_name || (oo.id != null ? ('#' + oo.id) : null)) as string | null;
            }
            return null;
          };
          for (const k of doctorKeys) {
            const v = r[k];
            if (typeof v === 'string' && v.trim()) return v.trim();
            if (typeof v === 'number') return '#' + v;
            const fo = fromObj(v); if (fo) return fo;
          }
          for (const o of [r.orca_doctor, r.doctor, r.physician, r.staff, r.attending_doctor]) {
            if (typeof o === 'string' && (o as string).trim()) return (o as string).trim();
            if (typeof o === 'number') return '#' + o;
            const fo = fromObj(o); if (fo) return fo;
          }
          return '';
        };
        const getFirst = (r: Record<string, unknown>): boolean => {
          if ('previously_visited_at' in r) return !r.previously_visited_at;
          const v = r.first_visit ?? r.is_first_visit ?? r.shoshin ?? r.first;
          return v === true || v === 1 || v === '初診' || v === 'first';
        };
        const getInsurance = (r: Record<string, unknown>): string => {
          const hi = r.health_insurance as Record<string, unknown> | undefined;
          return (r.insurance_display_label as string) || (hi && ((hi.label || hi.long_label) as string)) || '不明';
        };
        const getVisitType = (r: Record<string, unknown>): string => {
          const t = r.visit_type as string | undefined;
          if (!t) return '不明';
          const map: Record<string, string> = { outpatient: '外来', home: '在宅', home_visit: '在宅', house_call: '在宅', inpatient: '入院' };
          return map[t] || t;
        };
        const asStrLocal = (x: unknown): string | null => {
          if (x == null) return null;
          if (typeof x === 'object') {
            const o = x as Record<string, unknown>;
            return (o.name || o.label || o.full_name || o.label_name || null) as string | null;
          }
          return String(x);
        };
        const SENS = new Set(['patient', 'health_insurance', 'public_expenses']);

        for (const yyyymmdd of days) {
          const res = await digikarApi('GET', `/public_api/current_medical_institution/reception_list?yyyymmdd=${yyyymmdd}&show_reservations=true`);
          const rows = rowsOf(res);
          for (const rawRow of rows) {
            const r = rawRow as Record<string, unknown>;
            const pid = getPid(r);
            const vid = getVid(r);
            if (!vid) continue;
            const ts: Record<string, unknown> = {};
            for (const k of Object.keys(r)) {
              if (SENS.has(k)) continue;
              if (/_at$|_time$|_date$|timestamp/i.test(k) && r[k]) ts[k] = r[k];
            }
            const memo = asStrLocal(r.comment) || '';
            const vt = getVisitType(r);
            const home = /在宅|訪問|home|house|visit/i.test(vt) || /在宅|訪問|往診/.test(memo);
            all.push({
              date: yyyymmdd,
              visit_id: String(vid),
              patient_id: String(pid || ''),
              status: String(r.patient_visit_status ?? r.status ?? r.reception_status ?? r.state ?? ''),
              accepted_at: r.accepted_at || null,
              visit_type: vt,
              is_home: home,
              doctor: resolveDoctor(r),
              first: getFirst(r),
              insurance: getInsurance(r),
              memo,
              timestamps: ts,
              checkout_at: null,
            });
          }
        }
        // 会計終了時刻取得（受付データと同時に取得して効率化）
        const vidsForCheckout = all.filter((v) => (v as Record<string, unknown>).visit_id).map((v) => (v as Record<string, unknown>).visit_id as string);
        if (vidsForCheckout.length > 0 && vidsForCheckout.length <= 600) {
          const coMap: Record<string, string> = {};
          for (const vid of vidsForCheckout) {
            try {
              const accts = await digikarApi('GET', `/api/patient_visits/${vid}/rece_accounts`);
              const arr = Array.isArray(accts) ? accts : ((accts as Record<string, unknown>)?.accounts as unknown[] || (accts as Record<string, unknown>)?.data as unknown[] || []);
              let latest: string | null = null;
              for (const a of arr as Array<Record<string, unknown>>) {
                if (a.calculated_at && (!latest || (a.calculated_at as string) > latest)) latest = a.calculated_at as string;
              }
              if (latest) coMap[vid] = latest;
            } catch { /* skip */ }
          }
          for (const v of all) { (v as Record<string, unknown>).checkout_at = coMap[(v as Record<string, unknown>).visit_id as string] || null; }
        }
        return { success: true, data: all };
      }

      // 会計時刻バックフィル（visit_idリストから会計時刻を取得）
      if (request.action === 'digikar_fetchCheckoutTimes') {
        const vids = (request.visit_ids as string[]) || [];
        const results: Array<{ visit_id: string; checkout_at: string }> = [];
        for (const vid of vids) {
          try {
            const accts = await digikarApi('GET', `/api/patient_visits/${vid}/rece_accounts`);
            const arr = Array.isArray(accts) ? accts : ((accts as Record<string, unknown>)?.accounts as unknown[] || (accts as Record<string, unknown>)?.data as unknown[] || []);
            let latest: string | null = null;
            for (const a of arr as Array<Record<string, unknown>>) {
              if (a.calculated_at && (!latest || (a.calculated_at as string) > latest)) latest = a.calculated_at as string;
            }
            if (latest) results.push({ visit_id: vid, checkout_at: latest });
          } catch { /* skip */ }
        }
        return { success: true, data: results };
      }

      // 処方データ取得（patient_id + date で1患者分のカルテから処方を抽出）
      if (request.action === 'digikar_fetchKarteRx') {
        const pid = request.patient_id as string;
        const dt = request.date as string; // yyyymmdd
        const all: unknown[] = [];
        try {
          const res = await digikarApi('GET', `/public_api/patients/${pid}/kartes/daily/${dt}?include_reservations=true&renew_masters_for=${dt}&include_reference=true`);
          const kartes = ((res as Record<string, unknown>)?.kartes as unknown[]) || [];
          for (const karte of kartes as Array<Record<string, unknown>>) {
            const treatments = (karte.treatments as Array<Record<string, unknown>>) || [];
            for (const t of treatments) {
              const ttype = String(t.treatment_type || t.type || t.category || '');
              if (!/投薬|注射|injection|medication|処方|内服|外用|頓服/i.test(ttype)) continue;
              const isInj = /注射|injection/i.test(ttype);
              const items = (t.items as Array<Record<string, unknown>>) || [];
              for (const item of items) {
                const name = String(item.name || item.label || item.drug_name || '');
                if (!name) continue;
                all.push({
                  date: dt,
                  treatment_type: ttype,
                  drug_name: name,
                  dosage: String(item.amount || item.dose || item.quantity || ''),
                  unit: item.unit || item.unit_name || '',
                  usage_method: t.medication_usage || t.usage || item.usage || '',
                  days: Number(item.days || item.duration || t.days || 0),
                  is_injection: isInj,
                  comment: item.comment || item.memo || '',
                });
              }
            }
          }
        } catch { /* skip */ }
        return { success: true, data: all };
      }

      // デジカル内部ID（不変）で患者を直接取得（orca_patient_id が変わっても見失わない）
      if (request.action === 'digikar_getPatientById') {
        const id = request.digikarPatientId as number | string | undefined;
        if (!id) return { success: true, data: null };
        const data = await digikarApi('GET', `/public_api/patients/${id}`);
        return { success: true, data };
      }

      if (request.action === 'digikar_registerPatient') {
        const payload = {
          patient: {
            orca_patient_id: request.orcaPatientId,
            name: `${request.familyName}\u3000${request.givenName}`,
            kana_name: `${request.familyNameKana}\u3000${request.givenNameKana}`,
            birthday: request.birthDate,
            gender: { code: request.gender },
            zipcode: request.zipcode || undefined,
            prefecture: request.prefectureId ? { id: request.prefectureId } : undefined,
            city: request.city || undefined,
            address1: request.address1 || undefined,
            address2: request.address2 || undefined,
            phone_number: request.phone || undefined,
          },
        };

        const data = await digikarApi('POST', '/public_api/patients', payload);
        return { success: true, data };
      }

      return { success: false, error: `Unknown action: ${request.action}` };
    } catch (err) {
      return { success: false, error: formatError(err) };
    }
  }

  return handle();
}

async function getActiveDigikarTab(): Promise<chrome.tabs.Tab> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('アクティブなタブが見つかりません');
  if (!isDigikarUrl(tab.url)) throw new Error('デジカルの画面を開いて実行してください');
  return tab;
}

async function executeOnDigikarPage(message: DigikarScriptRequest): Promise<DigikarScriptResponse> {
  const tab = await getActiveDigikarTab();
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id as number },
    world: 'MAIN',
    func: runDigikarScript,
    args: [message],
  });

  const response = results[0]?.result;
  if (!response) throw new Error('デジカル画面上でスクリプトを実行できませんでした');
  return response;
}

/**
 * デジスマ管理画面 (console.digikar-smart.jp) のタブを全ウィンドウから探す。
 * アクティブである必要はない（バックグラウンドタブでも可）。
 */
async function findDigismaTab(): Promise<chrome.tabs.Tab> {
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find((t) => isDigismaConsoleUrl(t.url));
  if (!tab?.id) {
    throw new Error('デジスマ管理画面 (console.digikar-smart.jp) を別タブで開いてログインしてください');
  }
  return tab;
}

/**
 * デジスマSPAページのMAIN worldで動かす関数。
 * SPAが流し続けている XHR から Bearer トークンを横取りし、
 * 患者番号ごとに patients検索 → visits/search → 未来の予約を1件抽出する。
 */
function runDigismaScript(payload: { patientNumbers: string[] }): Promise<DigismaScriptResponse> {
  const apiBase = 'https://api.console.digikar-smart.jp/v1';

  return new Promise<DigismaScriptResponse>((resolve) => {
    // 「api.console.digikar-smart.jp にリクエストする際に付いていた Authorization: Bearer」
    // だけを正しいトークンとして採用する。ストレージ上の別JWT（リフレッシュ・id・無関係サービス）を
    // 誤って採用しないように、LIVEキャプチャを最優先にする。
    const API_HOST_RE = /^https?:\/\/api\.console\.digikar-smart\.jp\//i;
    const API_PATH_RE = /\/v1\/institution\//; // 相対URL対策: パス先頭だけでも照合
    let token: string | null = null;
    let tokenSource: string = '';
    // SPAが実際に送っていたヘッダ一式（Authorization以外の x-* などを含む）を丸ごと再送するため保持
    let liveHeaders: [string, string][] | null = null;
    let liveCapturedUrl: string = '';

    // 事前注入された content_script (digisma-token-listener) が拾ったトークンを最優先
    try {
      const preStash = (
        window as unknown as {
          __digismaLiveToken?: {
            token: string;
            source: string;
            capturedAt: number;
            headers?: [string, string][];
            url?: string;
          };
        }
      ).__digismaLiveToken;
      if (preStash && /^Bearer /.test(preStash.token)) {
        token = preStash.token;
        const ageSec = Math.floor((Date.now() - preStash.capturedAt) / 1000);
        tokenSource = `prestash-${preStash.source}-${ageSec}s`;
        if (Array.isArray(preStash.headers)) liveHeaders = preStash.headers;
        if (preStash.url) liveCapturedUrl = preStash.url;
      }
    } catch {
      /* noop */
    }

    // --- フック1: XMLHttpRequest（open で URL を記憶 → setRequestHeader でURL一致時のみ採用）
    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSet = XMLHttpRequest.prototype.setRequestHeader;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (XMLHttpRequest.prototype as any).open = function (this: any, _method: string, url: string) {
      try {
        this.__digismaUrl = String(url);
      } catch {
        /* noop */
      }
      // eslint-disable-next-line prefer-rest-params
      return (xhrOpen as unknown as (...a: unknown[]) => unknown).apply(this, arguments as unknown as unknown[]);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    XMLHttpRequest.prototype.setRequestHeader = function (this: any, name: string, value: string) {
      try {
        const u = this.__digismaUrl || '';
        if (
          !token &&
          name?.toLowerCase() === 'authorization' &&
          /^Bearer /.test(String(value)) &&
          (API_HOST_RE.test(u) || API_PATH_RE.test(u))
        ) {
          token = String(value);
          tokenSource = 'xhr-live';
        }
      } catch {
        /* noop */
      }
      return xhrSet.apply(this, [name, value] as never);
    };

    // --- フック2: window.fetch（URL一致時のみ採用）
    const origFetch = window.fetch;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      try {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
        if (urlStr && (API_HOST_RE.test(urlStr) || API_PATH_RE.test(urlStr))) {
          let auth: string | null = null;
          if (init?.headers) {
            const h = init.headers;
            if (h instanceof Headers) {
              auth = h.get('authorization') || h.get('Authorization');
            } else if (Array.isArray(h)) {
              const found = (h as [string, string][]).find(
                ([n]) => String(n).toLowerCase() === 'authorization',
              );
              auth = found ? found[1] : null;
            } else {
              const obj = h as Record<string, string>;
              auth = obj['authorization'] || obj['Authorization'] || null;
            }
          }
          if (!auth && input instanceof Request) {
            auth = input.headers.get('authorization') || input.headers.get('Authorization');
          }
          if (!token && auth && /^Bearer /.test(auth)) {
            token = auth;
            tokenSource = 'fetch-live';
          }
        }
      } catch {
        /* noop */
      }
      // eslint-disable-next-line prefer-rest-params
      return origFetch.apply(this, arguments as unknown as [RequestInfo | URL, RequestInit?]);
    };

    // --- ストレージ走査（フォールバック専用: LIVEが一定時間取れなかったときだけ使う）
    // JWTのpayloadをデコードして token_use="access" など「APIアクセス用」と判定できる
    // もののみ採用する。idToken/refreshToken は明示的に除外する。
    const JWT_RE = /eyJ[A-Za-z0-9_-]+?\.eyJ[A-Za-z0-9_-]+?\.[A-Za-z0-9_-]+/g;

    type JwtHit = {
      token: string;
      source: string;
      iat: number;
      isAccess: boolean;
    };

    function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
      try {
        const parts = jwt.split('.');
        if (parts.length !== 3) return null;
        let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4) b64 += '=';
        const json = atob(b64);
        return JSON.parse(json) as Record<string, unknown>;
      } catch {
        return null;
      }
    }

    function findAllJwts(text: string): string[] {
      const hits: string[] = [];
      const re = new RegExp(JWT_RE.source, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) hits.push(m[0]);
      return hits;
    }

    function collectFromStorage(storage: Storage, storageName: string): JwtHit[] {
      const hits: JwtHit[] = [];
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (!key) continue;
          const val = storage.getItem(key);
          if (!val) continue;
          // idToken / refreshToken を明示的にスキップ（同じ正規表現に引っかかって誤採用される事故を防ぐ）
          if (/(idToken|id_token|refreshToken|refresh_token)/i.test(key)) continue;

          // 値そのものと、値がJSONならその中身の両方からJWTを掻き出す
          const pools: string[] = [val];
          try {
            // 値がJSONなら文字列化して再走査（ネストされたJWTを拾う）
            JSON.parse(val);
            pools.push(val);
          } catch {
            /* not JSON */
          }

          for (const pool of pools) {
            for (const j of findAllJwts(pool)) {
              const payload = decodeJwtPayload(j);
              if (!payload) continue;
              // Cognito: token_use === 'access'、OAuth2汎用: scopeあり、またはキー名にaccessToken
              const tokenUse = typeof payload.token_use === 'string' ? (payload.token_use as string) : '';
              const isAccess =
                tokenUse === 'access' ||
                (typeof payload.scope === 'string' && (payload.scope as string).length > 0) ||
                /accessToken$/i.test(key);
              // id token / refresh token は除外
              if (tokenUse === 'id' || tokenUse === 'refresh') continue;
              // 有効期限切れは除外（exp はUNIX秒）
              if (typeof payload.exp === 'number' && (payload.exp as number) * 1000 < Date.now()) continue;
              const iat = typeof payload.iat === 'number' ? (payload.iat as number) : 0;
              hits.push({
                token: j,
                source: `storage:${storageName}:${key}${isAccess ? '(access)' : ''}`,
                iat,
                isAccess,
              });
            }
          }
        }
      } catch {
        /* storage access denied */
      }
      return hits;
    }

    function pickBestStorageToken(): { token: string; source: string } | null {
      const all = [
        ...collectFromStorage(localStorage, 'local'),
        ...collectFromStorage(sessionStorage, 'session'),
      ];
      if (all.length === 0) return null;
      // accessと判定されたもの優先 / その中で一番新しい(iat降順)
      all.sort((a, b) => {
        if (a.isAccess !== b.isAccess) return a.isAccess ? -1 : 1;
        return (b.iat || 0) - (a.iat || 0);
      });
      return { token: all[0].token, source: all[0].source };
    }

    const start = Date.now();
    const LIVE_WAIT_MS = 8000; // LIVE優先: 8秒までLIVEを待つ
    const TOTAL_TIMEOUT_MS = 15000;
    let storageTried = false;

    const waitForToken = (): Promise<string> =>
      new Promise((res, rej) => {
        const tick = () => {
          if (token) {
            res(token);
            return;
          }
          const elapsed = Date.now() - start;
          if (elapsed >= LIVE_WAIT_MS && !storageTried) {
            storageTried = true;
            const stored = pickBestStorageToken();
            if (stored) {
              token = `Bearer ${stored.token}`;
              tokenSource = stored.source;
              res(token);
              return;
            }
          }
          if (elapsed > TOTAL_TIMEOUT_MS) {
            rej(new Error('Bearer token timeout'));
          } else {
            setTimeout(tick, 200);
          }
        };
        tick();
      });

    (async () => {
      let bearer: string;
      try {
        bearer = await waitForToken();
      } catch {
        resolve({
          success: false,
          error:
            'デジスマAPIトークンを検出できませんでした。デジスマ管理画面を1度クリック（患者一覧を開き直すなど）してから再試行してください。',
        });
        return;
      }

      // SPA が送っていた全ヘッダをそのまま再利用（Authorization以外のx-*等も保持）。
      // liveHeaders が無ければ最小構成にフォールバック。
      const headers = (extra: Record<string, string> = {}): Record<string, string> => {
        const out: Record<string, string> = {};
        if (liveHeaders && liveHeaders.length > 0) {
          for (const [n, v] of liveHeaders) {
            out[n] = v;
          }
        }
        // 最低限の保証
        if (!Object.keys(out).some((k) => k.toLowerCase() === 'authorization')) {
          out['Authorization'] = bearer;
        }
        if (!Object.keys(out).some((k) => k.toLowerCase() === 'accept')) {
          out['Accept'] = 'application/json';
        }
        // extra で明示指定されたものは常に勝たせる（Content-Type 等）
        for (const k of Object.keys(extra)) out[k] = extra[k];
        return out;
      };

      // 捕捉URLの末尾8文字をデバッグ用に（長すぎるのでtrim）
      const capturedUrlHint = liveCapturedUrl
        ? liveCapturedUrl.replace(/^https?:\/\/[^/]+/, '').slice(0, 64)
        : '';

      const results: DigismaReservationResult[] = [];
      const now = Date.now();

      for (const number of payload.patientNumbers) {
        try {
          // 1. 患者番号 → デジスマ patient UUID
          const pRes = await fetch(
            `${apiBase}/institution/patients?query=${encodeURIComponent(number)}&limit=1`,
            { headers: headers(), credentials: 'include' },
          );
          if (!pRes.ok) {
            results.push({
              patientNumber: number,
              status: 'error',
              error: `patient lookup ${pRes.status} [tk=${tokenSource || 'unknown'}${capturedUrlHint ? ` url=${capturedUrlHint}` : ''}${liveHeaders ? ` hdr=${liveHeaders.length}` : ''}]`,
            });
            continue;
          }
          const pJson = await pRes.json();
          // レスポンス包み方は未確定なので候補を順番に試す
          // deno-lint-ignore no-explicit-any
          const candidates: any[] = pJson.patients || pJson.items || (Array.isArray(pJson) ? pJson : []);
          // 患者番号厳密一致（同番号で複数返らない想定だが念のため）
          // deno-lint-ignore no-explicit-any
          const patient = candidates.find((p: any) => String(p.number ?? p.patientNumber ?? '') === number) || candidates[0];
          if (!patient || !patient.id) {
            results.push({ patientNumber: number, status: 'not_found' });
            continue;
          }

          // 2. visits/search
          const vRes = await fetch(`${apiBase}/institution/visits/search`, {
            method: 'POST',
            headers: headers({ 'Content-Type': 'application/json' }),
            credentials: 'include',
            body: JSON.stringify({
              patientIds: [patient.id],
              sort: 'Date',
              order: 'Desc',
              limit: 20,
            }),
          });
          if (!vRes.ok) {
            results.push({
              patientNumber: number,
              status: 'error',
              error: `visits ${vRes.status} [tk=${tokenSource || 'unknown'}${capturedUrlHint ? ` url=${capturedUrlHint}` : ''}]`,
            });
            continue;
          }
          const vJson = await vRes.json();
          // deno-lint-ignore no-explicit-any
          const visits: any[] = vJson.visits || [];

          // 3. 未来の Reserved/CheckedIn のうち最も近い1件を抽出
          const future = visits
            // deno-lint-ignore no-explicit-any
            .map((v: any) => {
              const startStr: string | undefined = v?.reservation?.startAt;
              if (!startStr) return null;
              const ts = new Date(startStr).getTime();
              if (!Number.isFinite(ts)) return null;
              return { v, ts };
            })
            .filter((x): x is { v: Record<string, unknown>; ts: number } =>
              !!x && x.ts >= now && ['Reserved', 'CheckedIn'].includes(String((x.v as Record<string, unknown>).state)),
            )
            .sort((a, b) => a.ts - b.ts);

          if (future.length === 0) {
            results.push({ patientNumber: number, status: 'no_future_reservation' });
            continue;
          }

          const next = future[0].v as {
            id: string;
            state: string;
            reservation: { startAt: string; endAt?: string };
            treatmentMenu?: { name?: string };
            menu?: { name?: string };
          };

          results.push({
            patientNumber: number,
            status: 'ok',
            digismaVisitId: next.id,
            state: next.state,
            startAt: next.reservation.startAt,
            endAt: next.reservation.endAt || null,
            treatmentMenu: next.treatmentMenu?.name || next.menu?.name || null,
          });
        } catch (e) {
          results.push({
            patientNumber: number,
            status: 'error',
            error: e instanceof Error ? e.message : String(e),
          });
        }
        // 緩やかなレート制御
        await new Promise((r) => setTimeout(r, 100));
      }

      resolve({ success: true, results });
    })();
  });
}

async function executeOnDigismaPage(payload: { patientNumbers: string[] }): Promise<DigismaScriptResponse> {
  const tab = await findDigismaTab();
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id as number },
    world: 'MAIN',
    func: runDigismaScript,
    args: [payload],
  });
  const response = results[0]?.result as DigismaScriptResponse | undefined;
  if (!response) throw new Error('デジスマ画面上でスクリプトを実行できませんでした');
  return response;
}

function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [pendingPatients, setPendingPatients] = useState<PendingPatient[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<ImportResult[]>([]);

  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [syncResults, setSyncResults] = useState<DigismaReservationResult[]>([]);
  const [syncSummary, setSyncSummary] = useState<{
    received: number; upserted: number; unmatched: number; errors: number;
  } | null>(null);

  const [currentSyncing, setCurrentSyncing] = useState(false);
  const [currentSyncMessage, setCurrentSyncMessage] = useState<string>('');
  const [currentSyncResult, setCurrentSyncResult] = useState<
    | { name: string; patientNumber: string; result: DigismaReservationResult }
    | null
  >(null);

  // 月計表取込
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedMonthlySummary | null>(null);
  const [reportImporting, setReportImporting] = useState(false);
  const [reportMessage, setReportMessage] = useState<string>('');
  const [reportSummary, setReportSummary] = useState<{
    totalVisits: number; totalBilled: number; totalPaid: number; totalPoints: number;
  } | null>(null);

  useEffect(() => {
    const loggedIn = !!localStorage.getItem('dr_staff_token');
    setIsLoggedIn(loggedIn);
    setLoading(false);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setLoading(true);
    try {
      const data = await callApi('verifyStaffPassword', { staffPassword: password });
      if (data.success && data.token) {
        localStorage.setItem('dr_staff_token', data.token as string);
        setIsLoggedIn(true);
      } else {
        setAuthError('パスワードが間違っています');
      }
    } catch {
      setAuthError('通信エラーが発生しました');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('dr_staff_token');
    setIsLoggedIn(false);
  };

  // ── 月計表取込 ──

  const handlePdfChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setPdfFile(file);
    setParsed(null);
    setReportMessage('');
    setReportSummary(null);
    if (!file) return;

    setParsing(true);
    try {
      const result = await parseMonthlySummary(file);
      setParsed(result);
      setReportMessage(`${result.yearMonth} の月計表を解析しました（${result.rows.length}日分）`);
    } catch (err) {
      setReportMessage(`解析失敗: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setParsing(false);
    }
  };

  const importMonthlySummary = async () => {
    if (!parsed || !pdfFile || reportImporting) return;
    setReportImporting(true);
    setReportSummary(null);
    setReportMessage(`Supabase に取込中...（${parsed.yearMonth}, ${parsed.rows.length}日分）`);
    try {
      const res = await callApi('importMonthlySummary', {
        staffToken: localStorage.getItem('dr_staff_token'),
        yearMonth: parsed.yearMonth,
        digikarJobId: extractJobIdFromFilename(pdfFile.name),
        filename: pdfFile.name,
        rows: parsed.rows,
      });
      const summary = res.summary as
        | { totalVisits: number; totalBilled: number; totalPaid: number; totalPoints: number }
        | undefined;
      if (summary) {
        setReportSummary(summary);
        setReportMessage(`取込完了: ${parsed.yearMonth}`);
      } else {
        setReportMessage('取込完了（集計値なし）');
      }
    } catch (err) {
      setReportMessage(`取込失敗: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setReportImporting(false);
    }
  };

  const resetReport = () => {
    setPdfFile(null);
    setParsed(null);
    setReportMessage('');
    setReportSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const fetchPendingPatients = async () => {
    setImporting(true);
    setImportResults([]);
    try {
      const res = await callApi('getPendingPatients', { staffToken: localStorage.getItem('dr_staff_token') });
      setPendingPatients((res.patients as PendingPatient[]) || []);
    } catch {
      setPendingPatients([]);
    } finally {
      setImporting(false);
    }
  };

  /** 取り込み待ち1名をデジカルに登録してSupabaseを更新 */
  const registerPendingPatient = async (p: PendingPatient): Promise<ImportResult> => {
    const name = `${p.familyName} ${p.givenName}`;
    try {
      let orcaPatientId: string;
      let digikarPatientId: number;

      // デジカルで既存患者を検索（二重登録防止）
      const fullName = `${p.familyName}　${p.givenName}`;
      const searchRes = await executeOnDigikarPage({ action: 'digikar_searchPatient', keyword: fullName });
      const existingPatients =
        searchRes.success && Array.isArray(searchRes.data)
          ? (searchRes.data as { orca_patient_id?: string; orcaPatientId?: string; id: number; name?: string; birthday?: string }[])
          : [];
      const existing = existingPatients.find((ep) => (ep.birthday || '') === p.birthDate);

      if (existing) {
        orcaPatientId = existing.orca_patient_id || existing.orcaPatientId || '';
        digikarPatientId = existing.id;
      } else {
        const numRes = await executeOnDigikarPage({ action: 'digikar_getNewPatientNumber' });
        if (!numRes.success) throw new Error('患者番号取得失敗: ' + (numRes.error || ''));
        orcaPatientId = (numRes.data as { number: string }).number;

        const regRes = await executeOnDigikarPage({
          action: 'digikar_registerPatient',
          orcaPatientId,
          familyName: p.familyName,
          givenName: p.givenName,
          familyNameKana: p.familyNameKana,
          givenNameKana: p.givenNameKana,
          birthDate: p.birthDate,
          gender: p.gender,
          phone: p.phone,
          zipcode: p.zipcode,
          prefectureId: p.prefectureId,
          city: p.city,
          address1: p.address1,
          address2: p.address2,
        });

        if (!regRes.success) throw new Error('デジカル登録失敗: ' + (regRes.error || ''));
        digikarPatientId = (regRes.data as { patient: { id: number } }).patient.id;
      }

      await callApi('updatePatientDigikar', {
        staffToken: localStorage.getItem('dr_staff_token'),
        patientId: p.id,
        orcaPatientId,
        digikarPatientId,
        status: 'registered',
      });

      return { patientId: p.id, name, status: 'success', orcaPatientId };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      try {
        await callApi('updatePatientDigikar', {
          staffToken: localStorage.getItem('dr_staff_token'),
          patientId: p.id,
          status: 'error',
          error: errorMsg,
        });
      } catch {
        /* ignore */
      }
      return { patientId: p.id, name, status: 'error', error: errorMsg };
    }
  };

  /**
   * 登録済み1名をデジカルと突合して orca_patient_id（患者番号）を差分更新。
   *
   * 1段目: Supabaseに保存済みの digikar_patient_id（デジカル内部ID・不変）で直接取得
   *        → orca_patient_id が変わっていても見失わない。これで当たれば確実。
   * 2段目: 1段目が取れなかったとき（DB未登録など）、姓名(全角space)でテキスト検索→誕生日一致
   * 3段目: さらに当たらなければ、姓だけで検索→誕生日一致
   */
  const syncRegisteredPatient = async (p: RegisteredPatient): Promise<ImportResult> => {
    const name = `${p.familyName} ${p.givenName}`;
    try {
      type Found = { id: number; orca_patient_id?: string; orcaPatientId?: string };
      let found: Found | null = null;
      let via = '';

      // ── 1段目: digikar_patient_id で直接取得（最も信頼できる）
      if (p.digikarPatientId) {
        try {
          const byId = await executeOnDigikarPage({
            action: 'digikar_getPatientById',
            digikarPatientId: p.digikarPatientId,
          });
          if (byId.success) {
            const data = byId.data as { patient?: Found } | Found | null;
            const patient = (data && 'patient' in (data as object)
              ? (data as { patient?: Found }).patient
              : (data as Found | null));
            if (patient?.id) {
              found = patient;
              via = 'by-id';
            }
          }
        } catch {
          /* fall through to search */
        }
      }

      // ── 2段目: 姓＋全角space＋名 でテキスト検索
      if (!found) {
        const fullName = `${p.familyName}　${p.givenName}`;
        const searchRes = await executeOnDigikarPage({
          action: 'digikar_searchPatient',
          keyword: fullName,
        });
        const candidates =
          searchRes.success && Array.isArray(searchRes.data)
            ? (searchRes.data as (Found & { birthday?: string })[])
            : [];
        const hit = candidates.find((ep) => (ep.birthday || '') === p.birthDate);
        if (hit) {
          found = hit;
          via = 'by-fullname';
        }
      }

      // ── 3段目: 姓だけで検索（名前が変わった場合や分かち書き差異を吸収）
      if (!found) {
        const searchRes = await executeOnDigikarPage({
          action: 'digikar_searchPatient',
          keyword: p.familyName,
        });
        const candidates =
          searchRes.success && Array.isArray(searchRes.data)
            ? (searchRes.data as (Found & { birthday?: string })[])
            : [];
        const hit = candidates.find((ep) => (ep.birthday || '') === p.birthDate);
        if (hit) {
          found = hit;
          via = 'by-family-only';
        }
      }

      if (!found) {
        return { patientId: p.id, name, status: 'skip', message: 'デジカルに見つかりません' };
      }

      const newOrcaId = found.orca_patient_id || found.orcaPatientId || '';
      if (newOrcaId && (newOrcaId !== p.orcaPatientId || found.id !== p.digikarPatientId)) {
        await callApi('updatePatientDigikar', {
          staffToken: localStorage.getItem('dr_staff_token'),
          patientId: p.id,
          orcaPatientId: newOrcaId,
          digikarPatientId: found.id,
          status: 'registered',
        });
        return {
          patientId: p.id,
          name,
          status: 'updated',
          orcaPatientId: newOrcaId,
          message: `via ${via}`,
        };
      }
      return { patientId: p.id, name, status: 'unchanged', orcaPatientId: p.orcaPatientId };
    } catch (err) {
      return {
        patientId: p.id,
        name,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  /**
   * 統合同期ボタン: 以下を1アクションでまとめて実行
   * Phase 1) 取込待ち患者をデジカルに新規登録
   * Phase 2) デジカル全患者を取得（カナ総当たり）
   * Phase 3) Supabase にミラー upsert
   * Phase 4) ポータル（イントラ）に患者データ送信
   * Phase 5) 登録済み患者(LINE由来)をデジカルと突合
   * Phase 6) デジスマから次回予約取得 → Supabase + ポータル
   * Phase 7) 受付データ差分同期 → ポータル
   * Phase 8) 会計時刻バックフィル → ポータル
   * Phase 9) 処方同期（±4日） → ポータル
   */
  const syncAllPatients = async () => {
    setImporting(true);
    setImportResults([]);
    setSyncMessage('');
    setSyncResults([]);
    setSyncSummary(null);
    setSyncProgress(null);
    const results: ImportResult[] = [];
    let portalOk = true;

    // ── ポータル（イントラネット）同期ヘルパー ──
    const PORTAL_URL = 'http://portal'; // 院内ポータルのホスト名。自環境の値に置き換える
    const postToPortal = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
      const res = await fetch(PORTAL_URL + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`ポータル応答エラー: ${res.status}`);
      return res.json();
    };
    const fetchPortal = async (path: string): Promise<unknown> => {
      const res = await fetch(PORTAL_URL + path);
      if (!res.ok) throw new Error(`ポータルGETエラー: ${res.status}`);
      return res.json();
    };

    try {
      // ── Phase 1: 取込待ちをデジカル登録 ──
      setSyncMessage('[1/9] 取込待ち患者を処理中...');
      const pendingRes = await callApi('getPendingPatients', { staffToken: localStorage.getItem('dr_staff_token') });
      const pending = (pendingRes.patients as PendingPatient[]) || [];
      setPendingPatients(pending);
      for (const p of pending) {
        results.push(await registerPendingPatient(p));
      }

      // Step 2: デジカル全患者を取得して Supabase にミラー upsert
      //   - LINE由来(source='line')レコードは orca_patient_id だけ上書き（本人入力を温存）
      //   - デジカルしか知らない患者は source='digikar' で新規挿入
      //   - これにより「デジカルにはいるが Supabase に無い」患者が消滅し、
      //     予約UPSERT時の unmatched を原因から排除する
      setSyncMessage('[2/9] デジカル全患者を取得中（カナ総当たり・約2分）...');
      const listRes = await executeOnDigikarPage({ action: 'digikar_listAllPatients' });
      if (!listRes.success) {
        throw new Error('デジカル全患者取得失敗: ' + (listRes.error || ''));
      }
      const rawAll = Array.isArray(listRes.data) ? listRes.data : [];
      // カナ総当たりで取得した患者オブジェクト（住所・last_confirmed_on含む）
      type DigikarPatientRaw = {
        id: number | string;
        orca_patient_id?: string | null;
        name?: string;
        kana_name?: string;
        birthday?: string;
        age?: number | null;
        gender?: { code?: number } | number;
        phone_number?: string | null;
        zip_code?: string;
        address?: string;
        comment?: string;
        last_confirmed_on?: string;
      };
      const bulkPatients = (rawAll as DigikarPatientRaw[])
        .map((p) => {
          const [familyName = '', givenName = ''] = (p.name || '').split(/[\s\u3000]+/);
          const [familyNameKana = '', givenNameKana = ''] = (p.kana_name || '').split(/[\s\u3000]+/);
          const g = typeof p.gender === 'number' ? p.gender : (p.gender?.code ?? 0);
          if (!p.id || !familyName || !givenName || !p.birthday || (g !== 1 && g !== 2)) {
            return null;
          }
          return {
            digikarPatientId: p.id,
            orcaPatientId: p.orca_patient_id ? String(p.orca_patient_id) : '',
            familyName,
            givenName,
            familyNameKana: familyNameKana || null,
            givenNameKana: givenNameKana || null,
            birthDate: p.birthday,
            gender: g,
            phone: p.phone_number || null,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      // ── Phase 3: Supabase にミラー upsert ──
      if (bulkPatients.length > 0) {
        setSyncMessage(`[3/9] Supabase にデジカル全患者 ${bulkPatients.length} 件を反映中...`);
        const bulkRes = await callApi('bulkUpsertDigikarPatients', {
          staffToken: localStorage.getItem('dr_staff_token'),
          patients: bulkPatients,
        });
        const bulkSummary = (bulkRes.summary as {
          received?: number; inserted?: number; updatedLine?: number; updatedDigikar?: number; errors?: number;
        } | undefined);
        if (bulkSummary) {
          results.push({
            patientId: 'digikar-mirror',
            name: 'デジカル全患者ミラー',
            status: 'success',
            message:
              `received=${bulkSummary.received ?? 0} inserted=${bulkSummary.inserted ?? 0}` +
              ` updatedLine=${bulkSummary.updatedLine ?? 0} updatedDigikar=${bulkSummary.updatedDigikar ?? 0}` +
              ` errors=${bulkSummary.errors ?? 0}`,
          });
        }
      } else {
        results.push({
          patientId: 'digikar-mirror',
          name: 'デジカル全患者ミラー',
          status: 'skip',
          message: 'デジカルから同期対象が取得できませんでした',
        });
      }

      // ── Phase 4: ポータル（イントラ）に患者データ送信 ──
      setSyncMessage(`[4/9] ポータルに患者 ${rawAll.length} 名を送信中...`);
      const portalPatients = (rawAll as DigikarPatientRaw[]).map((p) => {
        const gv = typeof p.gender === 'number' ? p.gender : ((p.gender as { code?: number })?.code ?? null);
        return {
          patient_id: String(p.id),
          patient_number: String(p.orca_patient_id || ''),
          name: String(p.name || ''),
          kana_name: String(p.kana_name || ''),
          birthday: String(p.birthday || ''),
          age: p.age ?? null,
          gender: gv,
          phone: String(p.phone_number || ''),
          zip_code: String(p.zip_code || ''),
          address: String(p.address || ''),
          phone2: '',
          comment: String(p.comment || ''),
          last_confirmed_on: String(p.last_confirmed_on || ''),
          diseases: '',
        };
      });
      try {
        const portalRes = await postToPortal('/api/sync-patients', { patients: portalPatients });
        results.push({
          patientId: 'portal-sync',
          name: 'ポータル患者同期',
          status: 'success',
          message: `${(portalRes.count as number) ?? portalPatients.length}名送信`,
        });
      } catch (e) {
        portalOk = false;
        results.push({
          patientId: 'portal-sync',
          name: 'ポータル患者同期',
          status: 'error',
          error: `ポータル送信失敗: ${e instanceof Error ? e.message : String(e)}`,
        });
      }

      // ── Phase 5: 登録済み(LINE由来)をデジカルと突合 ──
      setSyncMessage('[5/9] LINE患者をデジカルと突合中...');
      const regRes = await callApi('listRegisteredPatients', { staffToken: localStorage.getItem('dr_staff_token') });
      let registered = (regRes.patients as RegisteredPatient[]) || [];
      for (const p of registered) {
        results.push(await syncRegisteredPatient(p));
      }
      setImportResults(results);

      // ── Phase 6: デジスマ予約取得 → Supabase + ポータル ──
      setSyncMessage('[6/9] デジスマ予約を取得中...');
      const regRes2 = await callApi('listRegisteredPatients', { staffToken: localStorage.getItem('dr_staff_token') });
      registered = (regRes2.patients as RegisteredPatient[]) || [];
      const patientNumbers = registered
        .map((p) => p.orcaPatientId)
        .filter((n): n is string => typeof n === 'string' && n.length > 0);

      let digismaOkResults: DigismaReservationResult[] = [];
      if (patientNumbers.length > 0) {
        setSyncing(true);
        setSyncProgress({ done: 0, total: patientNumbers.length });
        setSyncMessage(`[6/9] デジスマから予約取得中... (${patientNumbers.length}名)`);

        const digismaRes = await executeOnDigismaPage({ patientNumbers });
        if (digismaRes.success) {
          const drResults = digismaRes.results || [];
          setSyncResults(drResults);
          setSyncProgress({ done: patientNumbers.length, total: patientNumbers.length });
          digismaOkResults = drResults.filter((r) => r.status === 'ok' && r.digismaVisitId && r.startAt);

          if (digismaOkResults.length > 0) {
            setSyncMessage(`[6/9] Supabaseへ予約 ${digismaOkResults.length} 件を書き込み中...`);
            const upsertRes = await callApi('upsertReservations', {
              staffToken: localStorage.getItem('dr_staff_token'),
              reservations: digismaOkResults.map((r) => ({
                patientNumber: r.patientNumber,
                digismaVisitId: r.digismaVisitId,
                state: r.state,
                startAt: r.startAt,
                endAt: r.endAt,
                treatmentMenu: r.treatmentMenu,
              })),
            });
            setSyncSummary(upsertRes.summary as typeof syncSummary || null);

            // ポータルにもデジスマ予約データを送信（予約経路分析用）
            if (portalOk) {
              try {
                await postToPortal('/api/sync-reservations', {
                  reservations: digismaOkResults.map((r) => ({
                    patient_number: r.patientNumber,
                    digisma_visit_id: r.digismaVisitId,
                    state: r.state,
                    start_at: r.startAt,
                    end_at: r.endAt,
                    treatment_menu: r.treatmentMenu,
                    source: 'digisma',
                  })),
                });
              } catch {
                // ポータル予約同期失敗は致命的でないので続行
              }
            }
          }
        } else {
          setSyncMessage(`デジスマ取得失敗（続行）: ${digismaRes.error || ''}`);
        }
      }

      // ── Phase 7: 受付データ差分同期 → ポータル ──
      if (portalOk) {
        setSyncMessage('[7/9] 受付データの差分を取得中...');
        let fromDate = '2026-04-01';
        try {
          const lr = await fetchPortal('/api/consultations/latest-date') as { latest?: string };
          if (lr.latest) {
            const ld = lr.latest;
            fromDate = ld.length === 8 ? `${ld.slice(0, 4)}-${ld.slice(4, 6)}-${ld.slice(6, 8)}` : ld;
          }
        } catch { /* use default */ }

        const today = new Date();
        const futureEnd = new Date(today);
        futureEnd.setDate(futureEnd.getDate() + 7);
        const futureStr = futureEnd.toISOString().slice(0, 10);
        const days: string[] = [];
        const dd = new Date(fromDate);
        const endD = new Date(futureStr);
        while (dd <= endD) {
          days.push(dd.toISOString().slice(0, 10).replace(/-/g, ''));
          dd.setDate(dd.getDate() + 1);
        }

        let missingCheckout: string[] = [];
        if (days.length > 0) {
          setSyncMessage(`[7/9] 受付データ ${days.length}日分を取得中...`);
          const doctorKeys = ['orca_doctor', 'doctor_name', 'doctor', 'physician_name', 'staff_name'];
          const visits = await executeOnDigikarPage({
            action: 'digikar_receptionSync',
            days,
            doctorKeys,
          });
          if (visits.success) {
            const visitData = Array.isArray(visits.data) ? visits.data : [];
            setSyncMessage(`[7/9] 受付 ${visitData.length}件をポータルに送信中...`);
            try {
              const cr = await postToPortal('/api/sync-consultations', { consultations: visitData }) as {
                count?: number; added?: number; updated?: number; missingCheckout?: string[];
              };
              results.push({
                patientId: 'reception-sync',
                name: '受付差分同期',
                status: 'success',
                message: `${cr.added ?? 0}件追加 / ${cr.updated ?? 0}件更新`,
              });
              missingCheckout = cr.missingCheckout || [];
            } catch (e) {
              portalOk = false;
              results.push({
                patientId: 'reception-sync',
                name: '受付差分同期',
                status: 'error',
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
        } else {
          // 新規データなしでも missingCheckout を取得
          try {
            const cr = await postToPortal('/api/sync-consultations', { consultations: [] }) as { missingCheckout?: string[] };
            missingCheckout = cr.missingCheckout || [];
          } catch { /* skip */ }
        }

        // ── Phase 8: 会計時刻バックフィル ──
        if (portalOk && missingCheckout.length > 0 && missingCheckout.length <= 600) {
          setSyncMessage(`[8/9] 会計時刻を ${missingCheckout.length}件取得中...`);
          const BATCH = 50;
          let allUpdates: unknown[] = [];
          for (let b = 0; b < missingCheckout.length; b += BATCH) {
            const chunk = missingCheckout.slice(b, b + BATCH);
            try {
              const ctRes = await executeOnDigikarPage({
                action: 'digikar_fetchCheckoutTimes',
                visit_ids: chunk,
              });
              if (ctRes.success && Array.isArray(ctRes.data)) {
                allUpdates = allUpdates.concat(ctRes.data);
              }
            } catch { /* skip batch */ }
          }
          if (allUpdates.length > 0) {
            try {
              const ur = await postToPortal('/api/sync-consultations', { consultations: allUpdates }) as { updated?: number };
              results.push({
                patientId: 'checkout-backfill',
                name: '会計時刻バックフィル',
                status: 'success',
                message: `${ur.updated ?? 0}件更新`,
              });
            } catch { /* skip */ }
          }
        }

        // ── Phase 9: 処方同期（±4日） ──
        if (portalOk) {
          const nowP = new Date();
          const p4Ago = new Date(nowP); p4Ago.setDate(p4Ago.getDate() - 4);
          const p4Fwd = new Date(nowP); p4Fwd.setDate(p4Fwd.getDate() + 4);
          const p4Min = p4Ago.toISOString().slice(0, 10).replace(/-/g, '');
          const p4Max = p4Fwd.toISOString().slice(0, 10).replace(/-/g, '');
          setSyncMessage(`[9/9] 処方同期中（${p4Min}〜${p4Max}）...`);

          try {
            const rangeRes = await fetchPortal(`/api/consultations/range?date_from=${p4Min}&date_to=${p4Max}`) as Array<{
              patient_id?: string; date?: string;
            }>;
            const visitEntries = Array.isArray(rangeRes) ? rangeRes : [];

            if (visitEntries.length > 0) {
              const seen = new Set<string>();
              const unique = visitEntries.filter((v) => {
                if (!v.patient_id || !v.date) return false;
                const k = v.patient_id + '_' + v.date;
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
              });

              let allRx: unknown[] = [];
              for (let vi = 0; vi < unique.length; vi++) {
                const v = unique[vi];
                setSyncMessage(`[9/9] 処方API取得… ${vi + 1}/${unique.length}`);
                try {
                  const kr = await executeOnDigikarPage({
                    action: 'digikar_fetchKarteRx',
                    patient_id: v.patient_id,
                    date: v.date,
                  });
                  if (kr.success && Array.isArray(kr.data) && kr.data.length > 0) {
                    for (const r of kr.data as Array<Record<string, unknown>>) {
                      r.patient_id = v.patient_id;
                      r.date = v.date;
                    }
                    allRx = allRx.concat(kr.data);
                  }
                } catch { /* skip */ }
              }

              if (allRx.length > 0) {
                try {
                  const pr = await postToPortal('/api/sync-prescriptions-bulk', { prescriptions: allRx }) as {
                    count?: number; patients?: number;
                  };
                  results.push({
                    patientId: 'prescription-sync',
                    name: '処方同期',
                    status: 'success',
                    message: `${pr.patients ?? 0}名分 ${pr.count ?? 0}件`,
                  });
                } catch { /* skip */ }
              }
            }
          } catch { /* skip prescription sync */ }
        }
      }

      // ── 完了 ──
      setImportResults(results);
      const portalMsg = portalOk ? '' : '（ポータル未接続）';
      setSyncMessage(`同期完了: 患者${rawAll.length}名 / 予約${digismaOkResults.length}件${portalMsg}`);
    } catch (err) {
      setSyncMessage(`エラー: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
      setSyncing(false);
      fetchPendingPatients();
    }
  };

  /**
   * 「この患者のみ同期」: デジカルで現在開いている患者1名について、
   * デジスマから次回予約を取得して Supabase に UPSERT する。
   * デジカルタブをアクティブにした上で実行する必要がある。
   * デジスマ管理画面 (console.digikar-smart.jp) も別タブで開かれてログインされている必要がある。
   */
  const syncCurrentDigikarPatient = async () => {
    if (currentSyncing) return;
    setCurrentSyncing(true);
    setCurrentSyncMessage('デジカル画面から患者を検出中...');
    setCurrentSyncResult(null);

    try {
      // 1. デジカル画面で開かれている患者を検出
      const det = await executeOnDigikarPage({ action: 'digikar_detectCurrentPatient' });
      if (!det.success) throw new Error(det.error || 'デジカル検出に失敗しました');
      const data = det.data as
        | { patient?: { orca_patient_id?: string; name?: string } }
        | null;
      const patient = data?.patient;
      if (!patient?.orca_patient_id) {
        throw new Error(
          'デジカル画面で患者ページを開いてから実行してください（患者番号を取得できません）',
        );
      }
      const number = patient.orca_patient_id;
      const displayName = patient.name || '(氏名取得不可)';
      setCurrentSyncMessage(`${displayName}（${number}）のデジスマ予約を取得中...`);

      // 2. デジスマから当該患者のみを取得
      const dres = await executeOnDigismaPage({ patientNumbers: [number] });
      if (!dres.success) throw new Error(dres.error || 'デジスマ取得に失敗しました');
      const r = dres.results?.[0];
      if (!r) throw new Error('デジスマレスポンスが空でした');
      setCurrentSyncResult({ name: displayName, patientNumber: number, result: r });

      // 3. 予約ありのときだけ Supabase に反映
      if (r.status === 'ok' && r.digismaVisitId && r.startAt) {
        setCurrentSyncMessage('Supabase に予約を反映中...');
        const up = await callApi('upsertReservations', {
          staffToken: localStorage.getItem('dr_staff_token'),
          reservations: [
            {
              patientNumber: r.patientNumber,
              digismaVisitId: r.digismaVisitId,
              state: r.state,
              startAt: r.startAt,
              endAt: r.endAt,
              treatmentMenu: r.treatmentMenu,
            },
          ],
        });
        const summary = up.summary as
          | { upserted?: number; unmatched?: number; errors?: number }
          | undefined;
        if (summary?.unmatched) {
          setCurrentSyncMessage(
            `デジスマ予約は取れましたが Supabase の patients に該当レコードがありません (orca_patient_id=${number})`,
          );
        } else if (summary?.errors) {
          setCurrentSyncMessage(`Supabase 反映でエラーが発生しました`);
        } else {
          setCurrentSyncMessage(
            `同期完了: ${fmtDateTimeJa(r.startAt)}${r.treatmentMenu ? ` / ${r.treatmentMenu}` : ''}`,
          );
        }
      } else if (r.status === 'not_found') {
        setCurrentSyncMessage('デジスマにこの患者は見つかりませんでした');
      } else if (r.status === 'no_future_reservation') {
        setCurrentSyncMessage('将来の予約はありません（Supabaseには書き込みません）');
      } else if (r.status === 'error') {
        setCurrentSyncMessage(`デジスマ取得エラー: ${r.error || '不明なエラー'}`);
      }
    } catch (err) {
      setCurrentSyncMessage(
        `エラー: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setCurrentSyncing(false);
    }
  };

  if (loading) return <div style={{ padding: 16 }}>読み込み中...</div>;

  if (!isLoggedIn) {
    return (
      <div style={{ padding: 16 }}>
        <h2 style={S.title}>デジスマ/デジカル同期 ログイン</h2>
        {authError && <div style={{ color: 'red', fontSize: 13, marginBottom: 12 }}>{authError}</div>}
        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
          <label style={{ fontSize: 13 }}>アクセスパスワード</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={S.input} />
          <button type="submit" style={S.btnPrimary}>ログイン</button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>デジスマ/デジカル同期</h2>
        <button onClick={handleLogout} style={S.btnSmall}>ログアウト</button>
      </div>

      <div style={S.section}>
        <div style={S.sectionTitle}>この患者のみ同期</div>
        <div style={{ fontSize: 11, color: '#666', marginBottom: 8, lineHeight: 1.5 }}>
          デジカル画面で開いている患者について、デジスマから次回予約を取得して Supabase に反映します。
          <br />
          ※ デジカル画面で患者ページを開いた状態で、かつデジスマ管理画面
          <code style={S.code}>console.digikar-smart.jp</code>
          を別タブでログイン済みにしておいてください。
        </div>
        <button
          onClick={syncCurrentDigikarPatient}
          disabled={currentSyncing || syncing || importing}
          style={{ ...S.btnPrimary, opacity: currentSyncing || syncing || importing ? 0.6 : 1 }}
        >
          {currentSyncing ? '同期中...' : 'この患者のみ同期'}
        </button>
        {currentSyncMessage && (
          <div style={{ marginTop: 10, padding: '8px 10px', fontSize: 12, background: '#f5f5f5', borderRadius: 4 }}>
            {currentSyncMessage}
          </div>
        )}
        {currentSyncResult && currentSyncResult.result.status === 'ok' && (
          <div style={{ marginTop: 8, padding: '8px 10px', fontSize: 12, background: '#e8f5e9', borderRadius: 4, border: '1px solid #a5d6a7' }}>
            <div><strong>{currentSyncResult.name}</strong>（{currentSyncResult.patientNumber}）</div>
            <div>
              次回予約:{' '}
              {currentSyncResult.result.startAt ? fmtDateTimeJa(currentSyncResult.result.startAt) : '-'}
              {currentSyncResult.result.treatmentMenu ? ` / ${currentSyncResult.result.treatmentMenu}` : ''}
            </div>
            <div style={{ color: '#666' }}>state: {currentSyncResult.result.state}</div>
          </div>
        )}
      </div>

      <div style={{ ...S.section, marginTop: 16 }}>
        <div style={S.sectionTitle}>全患者同期（日次バッチ）</div>
        <div style={{ fontSize: 11, color: '#666', marginBottom: 8, lineHeight: 1.5 }}>
          取込待ちをデジカル登録 → 登録済み患者のIDをデジカルと突合 → 登録済み全員の次回予約をデジスマから取得して Supabase に反映します。
          <br />
          ※ デジカルとデジスマ管理画面の両方が別タブで開いている必要があります。
        </div>
        {pendingPatients.length > 0 && (
          <div style={{ fontSize: 12, marginBottom: 8 }}>
            取込待ち: <strong>{pendingPatients.length}名</strong>
          </div>
        )}
        <button
          onClick={syncAllPatients}
          disabled={importing || syncing || currentSyncing}
          style={{ ...S.btnPrimary, opacity: importing || syncing || currentSyncing ? 0.6 : 1 }}
        >
          {importing || syncing ? '同期中...' : '全患者同期'}
        </button>

        {syncMessage && (
          <div style={{ marginTop: 10, padding: '8px 10px', fontSize: 12, background: '#f5f5f5', borderRadius: 4 }}>
            {syncMessage}
            {syncProgress && (
              <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                進捗: {syncProgress.done}/{syncProgress.total}
              </div>
            )}
          </div>
        )}

        {syncSummary && (
          <div style={{ marginTop: 8, padding: '8px 10px', fontSize: 12, background: '#e3f2fd', borderRadius: 4, border: '1px solid #90caf9' }}>
            Supabase 反映結果: 受信 {syncSummary.received} / 反映 {syncSummary.upserted} /
            未マッチ {syncSummary.unmatched} / エラー {syncSummary.errors}
          </div>
        )}

        {importResults.length > 0 && (
          <details style={{ marginTop: 10, fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', color: '#666' }}>
              患者ID同期の明細 ({importResults.length}件)
            </summary>
            <div style={{ marginTop: 6, maxHeight: 160, overflowY: 'auto' }}>
              {importResults.map((r, i) => (
                <div
                  key={`${r.patientId}_${i}`}
                  style={{
                    padding: '4px 6px',
                    borderBottom: '1px solid #eee',
                    color: r.status === 'error' ? '#c62828' : r.status === 'updated' ? '#1565c0' : r.status === 'success' ? '#2e7d32' : '#666',
                  }}
                >
                  [{r.status}] {r.name}
                  {r.orcaPatientId ? ` / ${r.orcaPatientId}` : ''}
                  {r.error ? ` / ${r.error}` : ''}
                  {r.message ? ` / ${r.message}` : ''}
                </div>
              ))}
            </div>
          </details>
        )}

        {syncResults.length > 0 && (
          <details style={{ marginTop: 10, fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', color: '#666' }}>
              デジスマ予約取得の明細 ({syncResults.length}件)
            </summary>
            <div style={{ marginTop: 6, maxHeight: 160, overflowY: 'auto' }}>
              {syncResults.map((r, i) => (
                <div
                  key={`${r.patientNumber}_${i}`}
                  style={{
                    padding: '4px 6px',
                    borderBottom: '1px solid #eee',
                    color: r.status === 'error' ? '#c62828' : r.status === 'ok' ? '#2e7d32' : '#666',
                  }}
                >
                  [{r.status}] {r.patientNumber}
                  {r.startAt ? ` / ${fmtDateTimeJa(r.startAt)}` : ''}
                  {r.treatmentMenu ? ` / ${r.treatmentMenu}` : ''}
                  {r.error ? ` / ${r.error}` : ''}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      {/* ── C. 月計表 PDF 取込 ── */}
      <div style={{ ...S.section, marginTop: 16 }}>
        <div style={S.sectionTitle}>月計表PDF取込</div>
        <div style={{ fontSize: 11, color: '#666', marginBottom: 8, lineHeight: 1.5 }}>
          デジカル「帳票 → 月計表」からダウンロードしたPDFをアップロードして、日別の件数・収益・入金額を Supabase に取り込みます。
          <br />
          ※ 同じ月を複数回アップロードすると最新ファイルで上書きされます（行は再投入）。
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          onChange={handlePdfChange}
          disabled={parsing || reportImporting}
          style={{ fontSize: 12, marginBottom: 8 }}
        />

        {parsing && (
          <div style={{ fontSize: 12, color: '#666' }}>PDFを解析中...</div>
        )}

        {parsed && (
          <div style={{ marginTop: 8, padding: '8px 10px', fontSize: 12, background: '#f5f5f5', borderRadius: 4 }}>
            <div>
              対象月: <strong>{parsed.yearMonth}</strong> / 行数: <strong>{parsed.rows.length}日分</strong>
            </div>
            <div style={{ color: '#666', marginTop: 2 }}>
              ファイル: {pdfFile?.name}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button
            onClick={importMonthlySummary}
            disabled={!parsed || reportImporting || parsing}
            style={{
              ...S.btnPrimary,
              flex: 1,
              opacity: !parsed || reportImporting ? 0.6 : 1,
            }}
          >
            {reportImporting ? '取込中...' : 'Supabase に取込'}
          </button>
          {(parsed || pdfFile) && (
            <button
              onClick={resetReport}
              disabled={reportImporting}
              style={{ ...S.btnOutline, padding: '8px 12px' }}
            >
              クリア
            </button>
          )}
        </div>

        {reportMessage && (
          <div style={{ marginTop: 10, padding: '8px 10px', fontSize: 12, background: '#f5f5f5', borderRadius: 4 }}>
            {reportMessage}
          </div>
        )}

        {reportSummary && (
          <div style={{ marginTop: 8, padding: '8px 10px', fontSize: 12, background: '#e8f5e9', borderRadius: 4, border: '1px solid #a5d6a7', lineHeight: 1.7 }}>
            <div>件数合計: <strong>{reportSummary.totalVisits.toLocaleString()}</strong></div>
            <div>請求額合計: <strong>¥{reportSummary.totalBilled.toLocaleString()}</strong></div>
            <div>入金額合計: <strong>¥{reportSummary.totalPaid.toLocaleString()}</strong></div>
            <div>点数合計: <strong>{reportSummary.totalPoints.toLocaleString()}</strong></div>
          </div>
        )}

        {parsed && parsed.rows.length > 0 && (
          <details style={{ marginTop: 10, fontSize: 11 }}>
            <summary style={{ cursor: 'pointer', color: '#666' }}>
              取込予定の日別明細 ({parsed.rows.length}件)
            </summary>
            <div style={{ marginTop: 6, maxHeight: 200, overflowY: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 10 }}>
                <thead>
                  <tr style={{ background: '#f0f0f0' }}>
                    <th style={S.th}>日付</th>
                    <th style={S.th}>曜</th>
                    <th style={S.thR}>初診</th>
                    <th style={S.thR}>再診</th>
                    <th style={S.thR}>件数</th>
                    <th style={S.thR}>請求額</th>
                    <th style={S.thR}>入金額</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map((r) => (
                    <tr key={r.visitDate}>
                      <td style={S.td}>{r.visitDate.slice(8)}</td>
                      <td style={S.td}>{r.weekday ?? ''}</td>
                      <td style={S.tdR}>{r.firstVisitCount}</td>
                      <td style={S.tdR}>{r.revisitCount}</td>
                      <td style={S.tdR}>{r.totalVisits}</td>
                      <td style={S.tdR}>{r.patientChargedAmount.toLocaleString()}</td>
                      <td style={S.tdR}>{r.paidAmount.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

// ── スタイル定義 ──

const S: Record<string, React.CSSProperties> = {
  title: {
    fontSize: 16,
    margin: 0,
    marginBottom: 12,
  },
  input: {
    padding: '8px 10px',
    fontSize: 13,
    border: '1px solid #ccc',
    borderRadius: 4,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  },
  btnPrimary: {
    padding: '8px 12px',
    fontSize: 13,
    background: '#1976d2',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    width: '100%',
  },
  btnSmall: {
    padding: '4px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#555',
    border: '1px solid #ccc',
    borderRadius: 4,
    cursor: 'pointer',
  },
  btnOutline: {
    padding: '4px 10px',
    fontSize: 11,
    background: '#fff',
    color: '#1976d2',
    border: '1px solid #1976d2',
    borderRadius: 4,
    cursor: 'pointer',
  },
  tab: {
    flex: 1,
    padding: '8px 0',
    fontSize: 13,
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    cursor: 'pointer',
    color: '#666',
  },
  tabActive: {
    color: '#1976d2',
    fontWeight: 'bold',
    borderBottom: '2px solid #1976d2',
  },
  pendingCard: {
    padding: '8px 10px',
    background: '#fafafa',
    border: '1px solid #e0e0e0',
    borderRadius: 4,
    marginBottom: 6,
  },
  labelPreview: {
    padding: 8,
    background: '#fff',
    border: '1px dashed #bbb',
    borderRadius: 4,
    display: 'flex',
    justifyContent: 'center',
  },
  emptyBox: {
    padding: '12px 10px',
    background: '#fafafa',
    border: '1px dashed #ccc',
    borderRadius: 4,
    color: '#666',
    lineHeight: 1.6,
  },
  section: {
    padding: 10,
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    marginBottom: 6,
    color: '#333',
  },
  code: {
    padding: '0 4px',
    fontSize: 10,
    background: '#f0f0f0',
    borderRadius: 2,
  },
  th: {
    padding: '4px 6px',
    border: '1px solid #ddd',
    textAlign: 'left',
    fontWeight: 'bold',
  },
  thR: {
    padding: '4px 6px',
    border: '1px solid #ddd',
    textAlign: 'right',
    fontWeight: 'bold',
  },
  td: {
    padding: '3px 6px',
    border: '1px solid #eee',
  },
  tdR: {
    padding: '3px 6px',
    border: '1px solid #eee',
    textAlign: 'right',
  },
};

export default App;