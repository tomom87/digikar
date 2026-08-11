import { useMemo, useState } from 'react';
import { calcAllDoses, globalAlerts } from './drugs';

type Props = {
  birthDate: string;
  ageMonths: number | null;
  weight: string;
  setWeight: (v: string) => void;
};

export function DoseTab({ birthDate: _birthDate, ageMonths, weight, setWeight }: Props) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const weightNum = useMemo(() => {
    const w = parseFloat(weight);
    return isNaN(w) ? null : w;
  }, [weight]);

  const doses = useMemo(() => calcAllDoses(weightNum, ageMonths), [weightNum, ageMonths]);
  const alerts = useMemo(() => globalAlerts(weightNum, ageMonths), [weightNum, ageMonths]);

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const copyAll = () => {
    const lines = doses
      .filter((d) => !d.unsuitable || d.drugId === 'hokunalin') // ホクナリンは適応外文言も含めて出す
      .map((d) => d.text)
      .join('\n');
    copy(lines, 'all');
  };

  return (
    <div>
      <div style={{ marginBottom: 10 }}>
        <label style={S.label}>体重 (kg)</label>
        <input
          type="number"
          inputMode="decimal"
          step={0.1}
          min={0.5}
          max={80}
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
          placeholder="例: 12.0"
          style={S.input}
        />
      </div>

      {alerts.length > 0 && (
        <div style={S.warnBox}>
          {alerts.map((a, i) => (
            <div key={i}>⚠ {a}</div>
          ))}
        </div>
      )}

      <div style={{ marginBottom: 8 }}>
        {doses.map((d) => (
          <div
            key={d.drugId}
            style={{
              ...S.drugCard,
              borderColor: d.unsuitable ? '#ffcc80' : '#cfe7df',
              background: d.unsuitable ? '#fff3e0' : '#f7fbfa',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 'bold', color: '#1e6f5c' }}>{d.label}</div>
            <div style={{ fontSize: 12, fontFamily: 'monospace', margin: '4px 0', whiteSpace: 'pre-wrap' }}>
              {d.text}
            </div>
            {d.warnings.map((w, i) => (
              <div key={i} style={{ fontSize: 10, color: '#c62828' }}>※ {w}</div>
            ))}
            <button
              onClick={() => copy(d.text, d.drugId)}
              disabled={d.unsuitable && d.drugId !== 'hokunalin'}
              style={{
                ...S.btnSmall,
                opacity: d.unsuitable && d.drugId !== 'hokunalin' ? 0.45 : 1,
              }}
            >
              {copiedId === d.drugId ? 'コピー済' : 'この行をコピー'}
            </button>
          </div>
        ))}
      </div>

      <button onClick={copyAll} style={S.btnPrimary}>
        {copiedId === 'all' ? '全文コピー済' : '全行をコピー'}
      </button>

      <div style={S.note}>
        ※用量は最小値・切捨計算（0.05g単位）の参考値。医師の最終判断によること。
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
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
  warnBox: {
    padding: '6px 8px',
    fontSize: 11,
    background: '#fff3e0',
    border: '1px solid #ffcc80',
    color: '#c0570a',
    borderRadius: 4,
    marginBottom: 8,
  },
  drugCard: {
    padding: '8px 10px',
    border: '1px solid #cfe7df',
    borderRadius: 4,
    marginBottom: 6,
  },
  btnSmall: {
    padding: '4px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
    marginTop: 4,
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
  note: {
    fontSize: 10,
    color: '#888',
    marginTop: 8,
    lineHeight: 1.5,
  },
};
