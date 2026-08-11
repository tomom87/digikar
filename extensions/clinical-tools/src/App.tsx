import { useState } from 'react';
import { PediatricCard } from './pediatric/PediatricCard';
import { AdultCard } from './adult/AdultCard';
import { detectFromActiveTab, type DetectedPatient } from './digikar';
import { ByomeiSection } from './byomei/ByomeiSection';

type TopTab = 'docs' | 'pediatric' | 'adult';

// 統合書類作成アプリ（GAS Webアプリ）の固定URL。
// 変更時はここを書き換えてリビルドする。
const DOC_CREATOR_URL =
  'https://script.google.com/macros/s/REPLACE_ME/exec';

// 統合書類作成アプリの docType（GAS側 DOC_TYPES と一致させる）
type DocKind = 'shujii' | 'vnOrder' | 'lifestyleInit' | 'lifestyleCont';

const DOC_LABEL_BY_KIND: Record<DocKind, string> = {
  shujii: '主治医意見書',
  vnOrder: '訪問看護指示書',
  lifestyleInit: '生活習慣病療養計画書（初回）',
  lifestyleCont: '生活習慣病療養計画書（継続）',
};

function buildUrl(base: string, params: Record<string, string>): string {
  const qs = Object.keys(params)
    .filter((k) => params[k] !== '' && params[k] != null)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join('&');
  const sep = base.includes('?') ? '&' : '?';
  return qs ? `${base}${sep}${qs}` : base;
}

function App() {
  const [topTab, setTopTab] = useState<TopTab>('docs');
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<DetectedPatient | null>(null);
  const [detectMsg, setDetectMsg] = useState<string>('');

  const detectCurrentPatient = async () => {
    setDetecting(true);
    setDetectMsg('');
    setDetected(null);
    try {
      const r = await detectFromActiveTab();
      if (!r.ok) {
        setDetectMsg(r.error);
        return;
      }
      setDetected(r.patient);
      setDetectMsg(`検出: ${r.rawName}`);
    } catch (err) {
      setDetectMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDetecting(false);
    }
  };

  const openDoc = (kind: DocKind) => {
    if (!detected) {
      setDetectMsg('先に「カルテから患者情報を取得」をクリックしてください');
      return;
    }
    const params = { ...(detected as unknown as Record<string, string>), docType: kind };
    const fullUrl = buildUrl(DOC_CREATOR_URL, params);
    chrome.tabs.create({ url: fullUrl, active: true });
  };

  const openExternal = (url: string) => {
    chrome.tabs.create({ url, active: true });
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <h2 style={{ fontSize: 16, margin: 0, color: '#1e6f5c' }}>診療補助</h2>
        <span style={{ fontSize: 10, color: '#999' }}>v0.12.0</span>
      </div>

      <div style={S.topTabs}>
        <button
          onClick={() => setTopTab('docs')}
          style={{ ...S.topTab, ...(topTab === 'docs' ? S.topTabActive : {}) }}
        >
          書類作成
        </button>
        <button
          onClick={() => setTopTab('pediatric')}
          style={{ ...S.topTab, ...(topTab === 'pediatric' ? S.topTabActive : {}) }}
        >
          小児カード
        </button>
        <button
          onClick={() => setTopTab('adult')}
          style={{ ...S.topTab, ...(topTab === 'adult' ? S.topTabActive : {}) }}
        >
          成人カード
        </button>
      </div>

      {topTab === 'pediatric' && <PediatricCard />}
      {topTab === 'adult' && <AdultCard />}

      {topTab === 'docs' && (
      <>
      <div style={S.section}>
        <div style={S.sectionTitle}>📋 病名登録・書類作成</div>

        {/* 病名自動登録（カード最上部） */}
        <ByomeiSection />

        <div style={{ borderTop: '1px solid #e0e0e0', margin: '14px 0 10px' }} />

        {/* 書類作成（従来機能） */}
        <div style={{ ...S.sectionTitle, fontSize: 12 }}>📄 書類作成</div>
        <div style={{ fontSize: 11, color: '#666', lineHeight: 1.5, marginBottom: 8 }}>
          デジカルのカルテ画面（<code style={S.code}>/patients/数字</code>）を開いた状態で
          「カルテから患者情報を取得」をクリック。
        </div>

        <button
          onClick={detectCurrentPatient}
          disabled={detecting}
          style={{ ...S.btnPrimary, marginBottom: 8 }}
        >
          {detecting ? '取得中...' : 'カルテから患者情報を取得'}
        </button>

        {detectMsg && (
          <div
            style={{
              ...S.statusBox,
              background: detected ? '#e8f5e9' : '#fff3e0',
              color: detected ? '#2e7d32' : '#e65100',
              borderColor: detected ? '#a5d6a7' : '#ffcc80',
            }}
          >
            {detectMsg}
          </div>
        )}

        {detected && (
          <>
            <div style={S.detectedCard}>
              <div style={{ fontWeight: 'bold', fontSize: 13 }}>{detected.name}</div>
              <div style={{ fontSize: 11, color: '#666' }}>
                {detected.kana && <>{detected.kana} / </>}
                {detected.gender && <>{detected.gender} / </>}
                {detected.birthY && <>{detected.birthY}-{detected.birthM}-{detected.birthD}</>}
                {detected.age && <> ({detected.age}歳)</>}
              </div>
              <div style={{ fontSize: 10, color: '#999', marginTop: 2 }}>
                デジカルID: {detected.digikarId}
                {detected.orcaPatientId && <> / 患者番号: {detected.orcaPatientId}</>}
              </div>
            </div>

            <div style={{ fontSize: 11, color: '#666', marginBottom: 6 }}>
              作成する書類を選択：
            </div>
            {(['shujii', 'vnOrder', 'lifestyleInit', 'lifestyleCont'] as DocKind[]).map((kind) => (
              <button
                key={kind}
                onClick={() => openDoc(kind)}
                style={S.btnDoc}
              >
                {DOC_LABEL_BY_KIND[kind]}
              </button>
            ))}
          </>
        )}
      </div>

      <div style={S.section}>
        <div style={S.sectionTitle}>🔬 OpenEvidence</div>
        <div style={{ fontSize: 11, color: '#666', lineHeight: 1.5, marginBottom: 8 }}>
          医学論文ベースの臨床質問応答エンジン
        </div>
        <button onClick={() => openExternal('https://www.openevidence.com/')} style={S.btnPrimary}>
          OpenEvidence を開く
        </button>
      </div>

      </>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  topTabs: {
    display: 'flex',
    borderBottom: '2px solid #e0e0e0',
    marginBottom: 12,
  },
  topTab: {
    flex: 1,
    padding: '8px 0',
    fontSize: 13,
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    cursor: 'pointer',
    color: '#666',
  },
  topTabActive: {
    color: '#1e6f5c',
    fontWeight: 'bold',
    borderBottom: '2px solid #1e6f5c',
  },
  section: {
    padding: 12,
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 6,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#1e6f5c',
  },
  btnPrimary: {
    padding: '8px 12px',
    fontSize: 13,
    background: '#1e6f5c',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    width: '100%',
  },
  btnDoc: {
    padding: '8px 12px',
    fontSize: 13,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 4,
    width: '100%',
    marginBottom: 6,
    textAlign: 'left' as const,
    cursor: 'pointer',
  },
  statusBox: {
    padding: '6px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid',
    marginBottom: 8,
  },
  detectedCard: {
    padding: '8px 10px',
    background: '#e3f2fd',
    border: '1px solid #90caf9',
    borderRadius: 4,
    marginBottom: 10,
  },
  code: {
    padding: '0 4px',
    fontSize: 10,
    background: '#f0f0f0',
    borderRadius: 2,
  },
};

export default App;
