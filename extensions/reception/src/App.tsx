import { useState, useEffect } from 'react';
import PatientLabel from './PatientLabel';
import { kanaToHiragana } from './labelLayout';
import { openBrowserPrintTab } from './browserPrint';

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
 * デジカル画面の MAIN world で実行され、内部 public_api を cookie 付きで叩く。
 * 取得系のみ実装（detect / search）。書き込み系は意図的に持たない。
 */
function runDigikarScript(request: DigikarScriptRequest): Promise<DigikarScriptResponse> {
  function digikarApi(method: string, path: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, path, true);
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
          if (xhr.status >= 200 && xhr.status < 300) resolve(json);
          else reject({ status: xhr.status, body: json });
        } catch {
          reject({ status: xhr.status });
        }
      };
      xhr.onerror = () => reject(new Error('Network error'));
      xhr.send();
    });
  }

  async function handle(): Promise<DigikarScriptResponse> {
    try {
      if (request.action === 'digikar_detectCurrentPatient') {
        const m = location.pathname.match(/\/patients\/(\d+)(?:[/?#]|$)/);
        if (!m) return { success: true, data: null };
        const data = await digikarApi('GET', `/public_api/patients/${m[1]}`);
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
      return { success: false, error: `Unknown action: ${request.action}` };
    } catch (err) {
      const e = err as { status?: number; message?: string };
      return {
        success: false,
        error: e.message || (e.status ? `HTTP ${e.status}` : String(err)),
      };
    }
  }
  return handle();
}

async function executeOnDigikarPage(
  message: DigikarScriptRequest,
): Promise<DigikarScriptResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('アクティブなタブが見つかりません');
  if (!isDigikarUrl(tab.url)) throw new Error('デジカルの画面を開いて実行してください');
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

function App() {
  const [labelKeyword, setLabelKeyword] = useState('');
  const [labelSearching, setLabelSearching] = useState(false);
  const [labelResults, setLabelResults] = useState<SearchPatient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<SearchPatient | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string>('');
  const [printing, setPrinting] = useState(false);
  const [printMessage, setPrintMessage] = useState<
    | { type: 'success' | 'warning' | 'error'; text: string }
    | null
  >(null);

  const detectCurrentPatient = async () => {
    setDetecting(true);
    setDetectMessage('');
    try {
      const res = await executeOnDigikarPage({ action: 'digikar_detectCurrentPatient' });
      if (!res.success) {
        setDetectMessage(res.error || '検出に失敗しました');
        return;
      }
      const data = res.data as {
        patient?: {
          id: number;
          name: string;
          kana_name: string;
          birthday: string;
          gender: { code: number };
          orca_patient_id: string;
        };
      } | null;
      if (!data?.patient) {
        setDetectMessage('患者ページを開いてください（現在は受付画面等）');
        return;
      }
      const p = data.patient;
      const [familyName = '', givenName = ''] = (p.name || '').split(/[\s　]+/);
      const [familyNameKana = '', givenNameKana = ''] = (p.kana_name || '').split(/[\s　]+/);
      const detected: SearchPatient = {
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
      };
      setSelectedPatient(detected);
      setDetectMessage(`デジカル画面から検出: ${detected.name}`);
    } catch (err) {
      setDetectMessage(err instanceof Error ? err.message : '検出に失敗しました');
    } finally {
      setDetecting(false);
    }
  };

  // 初回マウント時にデジカル画面から自動検出
  useEffect(() => {
    if (selectedPatient) return;
    detectCurrentPatient();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 患者切替時はメッセージをクリア
  useEffect(() => {
    setPrintMessage(null);
  }, [selectedPatient?.id]);

  const searchPatients = async () => {
    const keyword = labelKeyword.trim();
    if (!keyword) {
      setLabelResults([]);
      return;
    }
    setLabelSearching(true);
    try {
      const res = await executeOnDigikarPage({
        action: 'digikar_searchPatient',
        keyword,
      });
      if (!res.success) {
        setLabelResults([]);
        return;
      }
      const raw = Array.isArray(res.data) ? res.data : [];
      const patients: SearchPatient[] = (raw as Array<{
        id: number | string;
        orca_patient_id?: string | null;
        name?: string;
        kana_name?: string;
        birthday?: string;
        gender?: { code?: number };
      }>).map((p) => {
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
      const yomi = kanaToHiragana(
        `${selectedPatient.familyNameKana} ${selectedPatient.givenNameKana}`.trim(),
      );

      await openBrowserPrintTab({ patientId, name, yomi });
      setPrintMessage({
        type: 'success',
        text: '印刷タブを開きました。表示された印刷ダイアログで印刷してください。',
      });
    } catch (err) {
      setPrintMessage({
        type: 'error',
        text: `印刷準備に失敗: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>
          Digikar Reception
          <span style={{ fontSize: 10, color: '#999', marginLeft: 6, fontWeight: 'normal' }}>v1.0.0</span>
        </h2>
      </div>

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
        <span style={{ flex: 1 }}>
          {detecting ? '検出中...' : detectMessage || 'デジカル画面を自動検出します'}
        </span>
        <button onClick={detectCurrentPatient} disabled={detecting} style={S.btnOutline}>
          再検出
        </button>
      </div>

      <form onSubmit={handleSearchSubmit} style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        <input
          type="text"
          placeholder="氏名・カナ・患者番号"
          value={labelKeyword}
          onChange={(e) => setLabelKeyword(e.target.value)}
          style={{ ...S.input, flex: 1 }}
        />
        <button
          type="submit"
          style={{ ...S.btnPrimary, width: 'auto', padding: '8px 12px' }}
          disabled={labelSearching}
        >
          検索
        </button>
      </form>

      {labelSearching ? (
        <div style={{ fontSize: 13, color: '#666' }}>検索中...</div>
      ) : labelResults.length === 0 ? (
        <div style={S.emptyBox}>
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
                  padding: '8px 10px',
                  marginBottom: 4,
                  borderRadius: 4,
                  cursor: 'pointer',
                  background: isSelected ? '#e3f2fd' : '#fafafa',
                  border: isSelected ? '2px solid #1976d2' : '1px solid #e0e0e0',
                }}
              >
                <div style={{ fontWeight: 'bold', fontSize: 13 }}>
                  {p.name} ({p.familyNameKana} {p.givenNameKana})
                </div>
                <div style={{ fontSize: 11, color: '#666' }}>
                  {p.birthDate} / {p.gender === 1 ? '男' : '女'} / {p.orcaPatientId || p.patientNumber}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedPatient && (
        <div style={{ borderTop: '1px solid #e0e0e0', paddingTop: 12, marginTop: 12 }}>
          <div style={{ marginBottom: 8 }}>
            <PatientLabel
              yomi={kanaToHiragana(
                `${selectedPatient.familyNameKana} ${selectedPatient.givenNameKana}`.trim(),
              )}
              name={`${selectedPatient.familyName} ${selectedPatient.givenName}`.trim()}
              patientId={selectedPatient.orcaPatientId || selectedPatient.patientNumber}
            />
          </div>

          <button onClick={handlePrintLabel} disabled={printing} style={S.btnPrimary}>
            {printing ? '印刷準備中...' : '印刷'}
          </button>

          {printMessage && (
            <div
              style={{
                marginTop: 8,
                padding: '6px 10px',
                fontSize: 12,
                borderRadius: 4,
                background:
                  printMessage.type === 'success'
                    ? '#e8f5e9'
                    : printMessage.type === 'warning'
                    ? '#fff3e0'
                    : '#ffebee',
                color:
                  printMessage.type === 'success'
                    ? '#2e7d32'
                    : printMessage.type === 'warning'
                    ? '#e65100'
                    : '#c62828',
              }}
            >
              {printMessage.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  input: {
    padding: '8px 10px',
    fontSize: 13,
    border: '1px solid #ccc',
    borderRadius: 4,
  },
  btnPrimary: {
    width: '100%',
    padding: '8px 12px',
    fontSize: 13,
    background: '#1976d2',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
  },
  btnOutline: {
    padding: '4px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#1976d2',
    border: '1px solid #1976d2',
    borderRadius: 4,
    cursor: 'pointer',
  },
  emptyBox: {
    padding: 12,
    background: '#fafafa',
    border: '1px dashed #e0e0e0',
    borderRadius: 4,
    color: '#999',
    fontSize: 12,
  },
};

export default App;
