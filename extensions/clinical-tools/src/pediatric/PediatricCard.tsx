import { useMemo, useState } from 'react';
import { calcAgeMonths, formatAgeShort } from './utils';
import { DoseTab } from './DoseTab';
import { VaccineTab } from './VaccineTab';
import { detectFromActiveTab } from '../digikar';

type SubTab = 'dose' | 'vaccine';

export function PediatricCard() {
  const [birthDate, setBirthDate] = useState<string>('');
  const [weight, setWeight] = useState<string>('');
  const [tab, setTab] = useState<SubTab>('dose');
  const [fetching, setFetching] = useState(false);
  const [fetchMsg, setFetchMsg] = useState<string>('');

  const ageMonths = useMemo(() => calcAgeMonths(birthDate), [birthDate]);
  const ageLabel = useMemo(() => formatAgeShort(birthDate), [birthDate]);

  const fetchFromKarte = async () => {
    setFetching(true);
    setFetchMsg('');
    try {
      const r = await detectFromActiveTab();
      if (!r.ok) {
        setFetchMsg(r.error);
        return;
      }
      if (!r.patient.birthDate) {
        setFetchMsg('カルテに生年月日が登録されていません');
        return;
      }
      setBirthDate(r.patient.birthDate);
      setFetchMsg(`取得: ${r.rawName}（${r.patient.birthDate}）`);
    } catch (err) {
      setFetchMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setFetching(false);
    }
  };

  return (
    <div>
      <div style={S.section}>
        <div style={S.sectionTitle}>👶 小児カード</div>
        <div style={{ marginBottom: 8 }}>
          <label style={S.label}>生年月日</label>
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              style={{ ...S.input, flex: 1 }}
            />
            <button
              onClick={fetchFromKarte}
              disabled={fetching}
              style={S.fetchBtn}
              title="デジカルのカルテ画面から生年月日を取得"
            >
              {fetching ? '...' : 'カルテから'}
            </button>
          </div>
          {fetchMsg && (
            <div
              style={{
                ...S.fetchMsg,
                background: birthDate ? '#e8f5e9' : '#fff3e0',
                color: birthDate ? '#2e7d32' : '#e65100',
                borderColor: birthDate ? '#a5d6a7' : '#ffcc80',
              }}
            >
              {fetchMsg}
            </div>
          )}
        </div>
        {ageLabel && (
          <div style={S.ageBox}>
            年齢: <strong>{ageLabel}</strong>
          </div>
        )}

        <div style={S.subTabs}>
          <button
            onClick={() => setTab('dose')}
            style={{ ...S.subTab, ...(tab === 'dose' ? S.subTabActive : {}) }}
          >
            薬用量
          </button>
          <button
            onClick={() => setTab('vaccine')}
            style={{ ...S.subTab, ...(tab === 'vaccine' ? S.subTabActive : {}) }}
          >
            予防接種
          </button>
        </div>

        {tab === 'dose' && (
          <DoseTab
            birthDate={birthDate}
            ageMonths={ageMonths}
            weight={weight}
            setWeight={setWeight}
          />
        )}
        {tab === 'vaccine' && <VaccineTab birthDate={birthDate} ageMonths={ageMonths} />}
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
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
  label: { fontSize: 12, color: '#333', display: 'block', marginBottom: 4 },
  input: {
    padding: '6px 8px',
    fontSize: 13,
    border: '1px solid #ccc',
    borderRadius: 4,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  },
  ageBox: {
    fontSize: 11,
    padding: '4px 8px',
    background: '#e3f2fd',
    border: '1px solid #90caf9',
    borderRadius: 3,
    marginBottom: 8,
    color: '#1565c0',
  },
  fetchBtn: {
    padding: '6px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 4,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  fetchMsg: {
    marginTop: 4,
    padding: '4px 8px',
    fontSize: 10,
    border: '1px solid',
    borderRadius: 3,
  },
  subTabs: {
    display: 'flex',
    borderBottom: '1px solid #cfe7df',
    marginBottom: 10,
  },
  subTab: {
    flex: 1,
    padding: '6px 0',
    fontSize: 12,
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    cursor: 'pointer',
    color: '#666',
  },
  subTabActive: {
    color: '#1e6f5c',
    fontWeight: 'bold',
    borderBottom: '2px solid #1e6f5c',
  },
};
