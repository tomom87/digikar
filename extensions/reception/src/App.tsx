import { useState, useEffect } from 'react';
import { callApi } from './api';
import PatientLabel from './PatientLabel';
import { kanaToHiragana } from './labelLayout';
import { openBrowserPrintTab } from './browserPrint';

// ── 設定 ──
// 「FAX済」ラベルのマスタID（デジカル受付メモラベル。施設管理で発番済み）
const FAX_LABEL_ID = 0; // ★施設ごとに発番。デジカルの受付ラベル設定から自院の値に置き換える
// 未送信アラートを「太字＆赤」にエスカレートするしきい時刻（時。これ未満はオレンジ表示）
const CUTOFF_HOUR = 17;

interface SearchPatient {
  id: string;
  patientNumber: string;
  orcaPatientId: string | null;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  name: string;
  birthDate: string;
  gender: number;
  digikarStatus: string;
}

/** 未送信FAX対象（受付一覧から抽出） */
interface UnsentFax {
  visitId: string;
  name: string;
  /** この受付の現在のラベルID群（FAX済をPUTで合算するため。既存ラベルを消さない） */
  labelIds: number[];
  /** 検出根拠（緑FAX希望 / 患者メモ薬局） */
  green: boolean;
  yakkyoku: boolean;
  /** '本日' or 'M/D'（前営業日） */
  dayLabel: string;
  isToday: boolean;
}

interface DigikarScriptRequest extends Record<string, unknown> {
  action: string;
}

interface DigikarScriptResponse extends Record<string, unknown> {
  success: boolean;
  data?: unknown;
  error?: string;
}

function isDigikarUrl(url: string | undefined): boolean {
  return !!url && /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//.test(url);
}

/**
 * デジカル画面（MAIN world）で実行されるスクリプト本体。
 * chrome.scripting.executeScript で source ごと注入されるため、
 * **外部スコープの変数を参照してはいけない**（self-contained に保つ）。
 */
function runDigikarScript(request: DigikarScriptRequest): Promise<DigikarScriptResponse> {
  function formatError(err: unknown): string {
    if (typeof err === 'object' && err !== null) {
      const errorObj = err as { body?: { patient?: { errors?: unknown } } | string; message?: string; status?: number };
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
          if (xhr.status >= 200 && xhr.status < 300) resolve(json);
          else reject({ status: xhr.status, body: json });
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
      // 現在のURLから患者IDを抽出し、患者詳細を取得（ラベル印刷の自動検出）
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

      // 「FAX未送信」対象を 本日＋前営業日 の受付一覧から抽出する。
      //   対象 = 緑のFAX希望(処方箋列 data-variant="primary") ∨ 患者メモに「薬局」
      //   済   = patient_visit_labels に name:"FAX済"
      //   未送信 = 対象 ∧ ¬済
      // 前営業日も見るのは、前夜のオンライン診療の処方箋を取りこぼさないため。
      // 緑判定はAPIに無くDOM依存なので「表示中の日」しか拾えない（前営業日は薬局メモ判定が中心）。
      if (request.action === 'digikar_getUnsentFax') {
        const fmt = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const mdLabel = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
        const fetchDay = async (d: Date): Promise<Array<Record<string, unknown>>> => {
          const data = (await digikarApi(
            'GET',
            `/public_api/current_medical_institution/reception_list?yyyymmdd=${fmt(d)}&show_reservations=true`,
          )) as { patient_visits?: Array<Record<string, unknown>> };
          return (data && data.patient_visits) || [];
        };

        const today = new Date();
        const days: Array<{ date: Date; isToday: boolean; visits: Array<Record<string, unknown>> }> = [];
        days.push({ date: today, isToday: true, visits: await fetchDay(today) });
        // 前営業日 = 直近で受付のあった過去日（休診日=0件はスキップ）。最大14日遡る。
        for (let i = 1; i <= 14; i++) {
          const d = new Date(today);
          d.setDate(d.getDate() - i);
          const vs = await fetchDay(d);
          if (vs.length > 0) {
            days.push({ date: d, isToday: false, visits: vs });
            break;
          }
        }

        // DOM: 処方箋列の緑「FAX希望」を持つ行の visit_id（表示中の日のぶんだけ拾える）
        const heads = [...document.querySelectorAll('th')].map((t) => (t.textContent || '').trim());
        const presIdx = heads.indexOf('処方箋');
        const nameIdx = heads.indexOf('患者氏名');
        const domAvailable = presIdx >= 0 && nameIdx >= 0;
        const greenVisitIds = new Set<string>();
        if (domAvailable) {
          const trs = [...document.querySelectorAll('table tbody tr')].filter((tr) => tr.querySelector('td'));
          for (const tr of trs) {
            const nameCell = tr.children[nameIdx];
            const a = nameCell && nameCell.querySelector('a');
            const m = a && ((a.getAttribute('href') || '').match(/visitId=(\d+)/));
            if (!m) continue;
            const presCell = tr.children[presIdx];
            const btn = presCell && presCell.querySelector('button, a');
            const green = !!btn && (btn.textContent || '').trim() === 'FAX希望' && btn.getAttribute('data-variant') === 'primary';
            if (green) greenVisitIds.add(m[1]);
          }
        }

        const unsent: Array<{ visitId: string; name: string; labelIds: number[]; green: boolean; yakkyoku: boolean; dayLabel: string; isToday: boolean; order: number }> = [];
        for (const day of days) {
          day.visits.forEach((v, i) => {
            const patient = (v.patient as Record<string, unknown>) || {};
            const labels = ((v.patient_visit_labels as Array<Record<string, unknown>>) || []).filter((l) => !l.disabled);
            if (labels.some((l) => l.name === 'FAX済')) return;
            const vid = String(v.id);
            const green = greenVisitIds.has(vid);
            const yakkyoku = /薬局/.test((patient.comment as string) || '');
            if (green || yakkyoku) {
              unsent.push({
                visitId: vid,
                name: (patient.name as string) || '',
                labelIds: labels.map((l) => Number(l.id)).filter((n) => !Number.isNaN(n)),
                green,
                yakkyoku,
                dayLabel: day.isToday ? '本日' : mdLabel(day.date),
                isToday: day.isToday,
                order: i,
              });
            }
          });
        }
        unsent.sort((a, b) => (a.isToday === b.isToday ? a.order - b.order : a.isToday ? -1 : 1));
        return { success: true, data: { unsent: unsent.map(({ order, ...u }) => { void order; return u; }), domAvailable } };
      }

      // 受付のラベル集合を全置換でPUT（FAX済の付与/取消に使用）
      if (request.action === 'digikar_putVisitLabels') {
        const visitId = request.visitId as string;
        const ids = (request.ids as number[]) || [];
        const data = await digikarApi('PUT', `/api/v2/patient_visits/${visitId}/labels/`, { ids });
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

/** 1〜20を丸数字①②…に。21以上は (n) */
function circledNum(n: number): string {
  return n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`;
}

function App() {
  // 認証
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // ラベル印刷
  const [labelKeyword, setLabelKeyword] = useState('');
  const [labelSearching, setLabelSearching] = useState(false);
  const [labelResults, setLabelResults] = useState<SearchPatient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<SearchPatient | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string>('');
  const [printing, setPrinting] = useState(false);
  const [printMessage, setPrintMessage] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // 未送信FAX
  const [unsent, setUnsent] = useState<UnsentFax[]>([]);
  const [unsentLoading, setUnsentLoading] = useState(false);
  const [unsentMessage, setUnsentMessage] = useState<string>('');
  const [domAvailable, setDomAvailable] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  // 時刻ゲート（17:00以降は太字＆赤）
  const [now, setNow] = useState<Date>(() => new Date());
  const isAfterCutoff = now.getHours() >= CUTOFF_HOUR;

  useEffect(() => {
    const loggedIn = !!localStorage.getItem('dr_staff_token');
    setIsLoggedIn(loggedIn);
    setLoading(false);
  }, []);

  // 患者切替時はメッセージをクリア
  useEffect(() => {
    setPrintMessage(null);
  }, [selectedPatient?.id]);

  // しきい時刻ちょうどに表示を切り替えるため、次のしきい時刻に1本だけタイマーを張る
  useEffect(() => {
    const t = new Date();
    const cutoff = new Date(t);
    cutoff.setHours(CUTOFF_HOUR, 0, 0, 0);
    if (cutoff.getTime() <= t.getTime()) return; // 既に過ぎていれば張らない
    const id = setTimeout(() => setNow(new Date()), cutoff.getTime() - t.getTime() + 500);
    return () => clearTimeout(id);
  }, [now]);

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
    setSelectedPatient(null);
    setLabelResults([]);
    setUnsent([]);
  };

  // ── ラベル印刷 ──

  const detectCurrentPatient = async () => {
    setDetecting(true);
    setDetectMessage('');
    try {
      const res = await executeOnDigikarPage({ action: 'digikar_detectCurrentPatient' });
      if (!res.success) {
        setDetectMessage(res.error || '検出に失敗しました');
        return;
      }
      const data = res.data as { patient?: { id: number; name: string; kana_name: string; birthday: string; gender: { code: number }; orca_patient_id: string } } | null;
      if (!data?.patient) {
        setDetectMessage('患者ページを開いてください（現在は受付画面等）');
        return;
      }
      const p = data.patient;
      const [familyName = '', givenName = ''] = (p.name || '').split(/[\s　]+/);
      const [familyNameKana = '', givenNameKana = ''] = (p.kana_name || '').split(/[\s　]+/);
      setSelectedPatient({
        id: String(p.id),
        patientNumber: p.orca_patient_id,
        orcaPatientId: p.orca_patient_id,
        familyName,
        givenName,
        name: `${familyName} ${givenName}`.trim() || p.name,
        familyNameKana,
        givenNameKana,
        birthDate: p.birthday,
        gender: p.gender?.code ?? 0,
        digikarStatus: 'registered',
      });
      setDetectMessage(`デジカル画面から検出: ${`${familyName} ${givenName}`.trim() || p.name}`);
    } catch (err) {
      setDetectMessage(err instanceof Error ? err.message : '検出に失敗しました');
    } finally {
      setDetecting(false);
    }
  };

  // ログイン直後にデジカル画面の患者を自動検出 ＋ 未送信FAXを取得
  useEffect(() => {
    if (!isLoggedIn) return;
    if (!selectedPatient) detectCurrentPatient();
    loadUnsent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn]);

  const searchPatients = async () => {
    const keyword = labelKeyword.trim();
    if (!keyword) {
      setLabelResults([]);
      return;
    }
    setLabelSearching(true);
    try {
      const res = await executeOnDigikarPage({ action: 'digikar_searchPatient', keyword });
      if (!res.success) {
        setLabelResults([]);
        return;
      }
      const raw = Array.isArray(res.data) ? res.data : [];
      const patients: SearchPatient[] = (raw as Array<{ id: number | string; orca_patient_id?: string | null; name?: string; kana_name?: string; birthday?: string; gender?: { code?: number } }>).map((p) => {
        const [familyName = '', givenName = ''] = (p.name || '').split(/[\s　]+/);
        const [familyNameKana = '', givenNameKana = ''] = (p.kana_name || '').split(/[\s　]+/);
        const orcaPatientId = p.orca_patient_id ?? null;
        return {
          id: String(p.id),
          patientNumber: orcaPatientId ?? '',
          orcaPatientId,
          familyName,
          givenName,
          familyNameKana,
          givenNameKana,
          name: `${familyName} ${givenName}`.trim() || (p.name || ''),
          birthDate: p.birthday || '',
          gender: p.gender?.code ?? 0,
          digikarStatus: 'registered',
        };
      });
      setLabelResults(patients);
    } catch {
      setLabelResults([]);
    } finally {
      setLabelSearching(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    searchPatients();
  };

  const handlePrintLabel = async () => {
    if (!selectedPatient || printing) return;
    setPrinting(true);
    setPrintMessage(null);
    try {
      const patientId = selectedPatient.orcaPatientId || selectedPatient.patientNumber;
      const name = `${selectedPatient.familyName} ${selectedPatient.givenName}`.trim();
      const yomi = kanaToHiragana(`${selectedPatient.familyNameKana} ${selectedPatient.givenNameKana}`.trim());
      await openBrowserPrintTab({ patientId, name, yomi });
      setPrintMessage({ type: 'success', text: '印刷タブを開きました。表示された印刷ダイアログで印刷してください。' });
    } catch (err) {
      setPrintMessage({ type: 'error', text: `印刷準備に失敗: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setPrinting(false);
    }
  };

  // ── 未送信FAX ──

  const loadUnsent = async () => {
    setUnsentLoading(true);
    try {
      const res = await executeOnDigikarPage({ action: 'digikar_getUnsentFax' });
      if (!res.success) {
        setUnsent([]);
        setUnsentMessage(res.error || '取得に失敗しました');
        return;
      }
      const data = res.data as { unsent: UnsentFax[]; domAvailable: boolean };
      setUnsent(data.unsent || []);
      setDomAvailable(data.domAvailable);
      setChecked(new Set());
      setUnsentMessage('');
    } catch (err) {
      setUnsent([]);
      setUnsentMessage(err instanceof Error ? err.message : '取得に失敗しました');
    } finally {
      setUnsentLoading(false);
    }
  };

  const toggleCheck = (visitId: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(visitId)) next.delete(visitId);
      else next.add(visitId);
      return next;
    });
  };

  const saveChecked = async () => {
    if (checked.size === 0 || saving) return;
    setSaving(true);
    setUnsentMessage('');
    try {
      const targets = unsent.filter((u) => checked.has(u.visitId));
      let ok = 0;
      let fail = 0;
      for (const u of targets) {
        const ids = Array.from(new Set([...(u.labelIds || []), FAX_LABEL_ID]));
        const res = await executeOnDigikarPage({ action: 'digikar_putVisitLabels', visitId: u.visitId, ids });
        if (res.success) ok += 1;
        else fail += 1;
      }
      await loadUnsent();
      setUnsentMessage(`${ok}件にFAX済を付与しました${fail ? `（${fail}件失敗）` : ''}`);
    } catch (err) {
      setUnsentMessage(`保存に失敗: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  // ── レンダリング ──

  if (loading) return <div style={{ padding: 16 }}>読み込み中...</div>;

  if (!isLoggedIn) {
    return (
      <div style={{ padding: 16 }}>
        <h2 style={S.title}>デジカル受付 ログイン</h2>
        {authError && <div style={{ color: 'red', fontSize: 13, marginBottom: 12 }}>{authError}</div>}
        <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
          <label style={{ fontSize: 13 }}>アクセスパスワード</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={S.input} />
          <button type="submit" style={S.btnPrimary}>ログイン</button>
        </form>
      </div>
    );
  }

  const accent = isAfterCutoff ? '#c62828' : '#e65100';

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>
          デジカル受付
          <span style={{ fontSize: 10, color: '#999', marginLeft: 6, fontWeight: 'normal' }}>v1.14.0</span>
        </h2>
        <button onClick={handleLogout} style={S.btnSmall}>ログアウト</button>
      </div>

      {/* 未送信アラート帯 */}
      {unsent.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            marginBottom: 12,
            borderRadius: 6,
            fontSize: 14,
            background: isAfterCutoff ? '#ffebee' : '#fff3e0',
            color: accent,
            border: `1px solid ${isAfterCutoff ? '#ef9a9a' : '#ffcc80'}`,
            fontWeight: isAfterCutoff ? 'bold' : 'normal',
          }}
        >
          <span style={{ fontSize: 16 }}>⚠</span>
          <span>FAX未送信 {unsent.length}件{isAfterCutoff ? '（要対応）' : ''}</span>
        </div>
      )}

      {/* カード: ラベル印刷 */}
      <div style={S.card}>
        <div style={S.cardTitle}>ラベル印刷</div>

        <div
          style={{
            fontSize: 12,
            padding: '6px 10px',
            background: detecting ? '#fff3e0' : selectedPatient ? '#e8f5e9' : '#f5f5f5',
            border: '1px solid #e0e0e0',
            borderRadius: 4,
            marginBottom: 10,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span style={{ flex: 1 }}>{detecting ? '検出中...' : detectMessage || 'デジカル画面を自動検出します'}</span>
          <button onClick={detectCurrentPatient} disabled={detecting} style={S.btnOutline}>再検出</button>
        </div>

        <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          <input
            type="text"
            placeholder="氏名・カナ・患者番号"
            value={labelKeyword}
            onChange={(e) => setLabelKeyword(e.target.value)}
            style={{ ...S.input, flex: 1 }}
          />
          <button type="submit" style={{ ...S.btnPrimary, width: 'auto', padding: '8px 12px' }} disabled={labelSearching}>検索</button>
        </form>

        {labelSearching ? (
          <div style={{ fontSize: 13, color: '#666' }}>検索中...</div>
        ) : labelResults.length === 0 ? (
          <div style={{ ...S.emptyBox, fontSize: 12 }}>
            デジカルから患者を検索します。氏名・カナ・患者番号を入力してください。
            <br />※ デジカルのタブを開いた状態で検索してください。
          </div>
        ) : (
          <div style={{ maxHeight: 200, overflowY: 'auto', marginBottom: 12 }}>
            {labelResults.map((p) => {
              const isSelected = selectedPatient?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPatient(p)}
                  style={{
                    ...S.pendingCard,
                    cursor: 'pointer',
                    background: isSelected ? '#e3f2fd' : '#fafafa',
                    border: isSelected ? '2px solid #1976d2' : '1px solid #e0e0e0',
                  }}
                >
                  <div style={{ fontWeight: 'bold', fontSize: 13 }}>{p.name} ({p.familyNameKana} {p.givenNameKana})</div>
                  <div style={{ fontSize: 11, color: '#666' }}>
                    {p.birthDate} / {p.gender === 1 ? '男' : '女'} / {p.orcaPatientId || p.patientNumber}
                    {p.digikarStatus !== 'registered' && <span style={{ color: '#e65100', marginLeft: 6 }}>(仮番号)</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {selectedPatient && (
          <div>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 6 }}>プレビュー（18mm × 70mm ラベル）</div>
            <div style={S.labelPreview}>
              <PatientLabel
                yomi={kanaToHiragana(`${selectedPatient.familyNameKana} ${selectedPatient.givenNameKana}`.trim())}
                name={`${selectedPatient.familyName} ${selectedPatient.givenName}`.trim()}
                patientId={selectedPatient.orcaPatientId || selectedPatient.patientNumber}
              />
            </div>
            <button
              onClick={handlePrintLabel}
              disabled={printing}
              style={{ ...S.btnPrimary, marginTop: 10, opacity: printing ? 0.6 : 1, cursor: printing ? 'wait' : 'pointer' }}
            >
              {printing ? '印刷中...' : '印刷'}
            </button>
            {printMessage && (
              <div
                style={{
                  marginTop: 8,
                  padding: '6px 10px',
                  fontSize: 12,
                  borderRadius: 4,
                  background: printMessage.type === 'success' ? '#e8f5e9' : printMessage.type === 'warning' ? '#fff3e0' : '#ffebee',
                  color: printMessage.type === 'success' ? '#2e7d32' : printMessage.type === 'warning' ? '#e65100' : '#c62828',
                  border: `1px solid ${printMessage.type === 'success' ? '#a5d6a7' : printMessage.type === 'warning' ? '#ffcc80' : '#ef9a9a'}`,
                }}
              >
                {printMessage.text}
              </div>
            )}
          </div>
        )}
      </div>

      {/* カード: 未送信FAX */}
      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={S.cardTitleInline}>未送信FAX</div>
          <button onClick={loadUnsent} disabled={unsentLoading} style={S.btnSmall}>{unsentLoading ? '更新中...' : '更新'}</button>
        </div>

        {!domAvailable && (
          <div style={{ ...S.emptyBox, fontSize: 11, marginBottom: 8 }}>
            ※ 受付一覧を開いた状態だと「FAX希望(緑)」も検出します。今は患者メモ「薬局」のみ判定中。
          </div>
        )}

        {unsentLoading ? (
          <div style={{ fontSize: 13, color: '#666' }}>読み込み中...</div>
        ) : unsent.length === 0 ? (
          <div style={{ ...S.emptyBox, fontSize: 12 }}>未送信のFAX希望はありません。</div>
        ) : (
          <div>
            <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 10 }}>
              {unsent.map((u, i) => {
                const isChecked = checked.has(u.visitId);
                return (
                  <label
                    key={u.visitId}
                    style={{
                      ...S.pendingCard,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      background: isChecked ? '#e3f2fd' : '#fafafa',
                    }}
                  >
                    <input type="checkbox" checked={isChecked} onChange={() => toggleCheck(u.visitId)} />
                    <span style={{ fontSize: 16, fontWeight: 'bold', color: accent }}>{circledNum(i + 1)}</span>
                    <span style={{ flex: 1, fontSize: 13, fontWeight: 'bold' }}>{u.name}</span>
                    {!u.isToday && (
                      <span style={{ fontSize: 10, color: '#e65100', background: '#fff3e0', border: '1px solid #ffcc80', borderRadius: 3, padding: '1px 5px' }}>
                        {u.dayLabel}
                      </span>
                    )}
                    <span style={{ fontSize: 10, color: '#fff', background: u.green ? '#2e7d32' : '#6a1b9a', borderRadius: 3, padding: '1px 5px' }}>
                      {u.green ? 'FAX希望' : '薬局メモ'}
                    </span>
                  </label>
                );
              })}
            </div>
            <button
              onClick={saveChecked}
              disabled={saving || checked.size === 0}
              style={{ ...S.btnPrimary, opacity: saving || checked.size === 0 ? 0.5 : 1, cursor: saving || checked.size === 0 ? 'default' : 'pointer' }}
            >
              {saving ? '保存中...' : `保存（${checked.size}件にFAX済を付与）`}
            </button>
          </div>
        )}

        {unsentMessage && (
          <div style={{ marginTop: 8, fontSize: 12, color: '#555' }}>{unsentMessage}</div>
        )}
      </div>
    </div>
  );
}

// ── スタイル定義 ──

const S: Record<string, React.CSSProperties> = {
  title: { fontSize: 16, margin: 0, marginBottom: 12 },
  input: { padding: '8px 10px', fontSize: 13, border: '1px solid #ccc', borderRadius: 4, outline: 'none', width: '100%', boxSizing: 'border-box' },
  btnPrimary: { padding: '8px 12px', fontSize: 13, background: '#1976d2', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', width: '100%' },
  btnSmall: { padding: '4px 8px', fontSize: 11, background: '#fff', color: '#555', border: '1px solid #ccc', borderRadius: 4, cursor: 'pointer' },
  btnOutline: { padding: '4px 10px', fontSize: 11, background: '#fff', color: '#1976d2', border: '1px solid #1976d2', borderRadius: 4, cursor: 'pointer' },
  card: { padding: 12, background: '#fff', border: '1px solid #e0e0e0', borderRadius: 6, marginBottom: 12 },
  cardTitle: { fontSize: 14, fontWeight: 'bold', marginBottom: 10, color: '#333' },
  cardTitleInline: { fontSize: 14, fontWeight: 'bold', color: '#333' },
  pendingCard: { padding: '8px 10px', background: '#fafafa', border: '1px solid #e0e0e0', borderRadius: 4, marginBottom: 6 },
  labelPreview: { padding: 8, background: '#fff', border: '1px dashed #bbb', borderRadius: 4, display: 'flex', justifyContent: 'center' },
  emptyBox: { padding: '12px 10px', background: '#fafafa', border: '1px dashed #ccc', borderRadius: 4, color: '#666', lineHeight: 1.6 },
};

export default App;
