import { useState } from 'react';
import { PediatricCard } from './pediatric/PediatricCard';
import { AdultCard } from './adult/AdultCard';

type TopTab = 'pediatric' | 'adult' | 'tools';

function App() {
  const [topTab, setTopTab] = useState<TopTab>('pediatric');

  const openExternal = (url: string) => {
    chrome.tabs.create({ url, active: true });
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <h2 style={{ fontSize: 16, margin: 0, color: '#1e6f5c' }}>Digikar Clinical Tools</h2>
        <span style={{ fontSize: 10, color: '#999' }}>v0.9.0</span>
      </div>

      <div style={S.topTabs}>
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
        <button
          onClick={() => setTopTab('tools')}
          style={{ ...S.topTab, ...(topTab === 'tools' ? S.topTabActive : {}) }}
        >
          外部ツール
        </button>
      </div>

      {topTab === 'pediatric' && <PediatricCard />}
      {topTab === 'adult' && <AdultCard />}

      {topTab === 'tools' && (
        <div style={S.section}>
          <div style={S.sectionTitle}>🔬 OpenEvidence</div>
          <div style={{ fontSize: 11, color: '#666', lineHeight: 1.5, marginBottom: 8 }}>
            医学論文ベースの臨床質問応答エンジン（外部サービス）
          </div>
          <button onClick={() => openExternal('https://www.openevidence.com/')} style={S.btnPrimary}>
            OpenEvidence を開く
          </button>
        </div>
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
};

export default App;
