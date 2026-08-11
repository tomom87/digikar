import { useState } from 'react';

type ScoreCardProps = {
  title: string;
  defaultOpen?: boolean;
  result?: React.ReactNode;
  copyText?: string;
  children?: React.ReactNode;
  note?: string;
  interpretation?: string; // 臨床解釈・推奨アクション
};

export function ScoreCard({ title, defaultOpen = false, result, copyText, children, note, interpretation }: ScoreCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };
  return (
    <div style={S.card}>
      <div onClick={() => setOpen((o) => !o)} style={S.cardHead}>
        <span style={{ flex: 1, fontSize: 12, fontWeight: 600 }}>{title}</span>
        {result && (
          <span style={{ fontSize: 11, color: '#1565c0', marginRight: 6 }}>{result}</span>
        )}
        <span style={{ fontSize: 10, color: '#999' }}>{open ? '▼' : '▶'}</span>
      </div>
      {open && (
        <div style={S.cardBody}>
          {children}
          {interpretation && <div style={S.interpretation}>📋 {interpretation}</div>}
          {note && <div style={S.note}>{note}</div>}
          {copyText && (
            <button onClick={onCopy} style={S.copyBtn}>
              {copied ? 'コピー済' : 'この結果をコピー'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type CheckRowProps = {
  label: string;
  points: number;
  checked: boolean;
  onChange: (v: boolean) => void;
  auto?: boolean; // 自動加算項目（ラベル右に表示）
};

export function CheckRow({ label, points, checked, onChange, auto }: CheckRowProps) {
  return (
    <label style={S.checkRow}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={auto} />
      <span style={{ flex: 1, fontSize: 11 }}>
        {label}
        {auto && <span style={{ fontSize: 9, color: '#999', marginLeft: 4 }}>(自動)</span>}
      </span>
      <span style={{ fontSize: 11, color: '#666', minWidth: 28, textAlign: 'right' }}>+{points}</span>
    </label>
  );
}

type RadioGroupProps<T extends string> = {
  options: { value: T; label: string }[];
  value: T | '';
  onChange: (v: T) => void;
  vertical?: boolean;
};

export function RadioGroup<T extends string>({ options, value, onChange, vertical }: RadioGroupProps<T>) {
  return (
    <div style={{ display: 'flex', flexDirection: vertical ? 'column' : 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((opt) => (
        <label key={opt.value} style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
          <input
            type="radio"
            checked={value === opt.value}
            onChange={() => onChange(opt.value)}
          />
          {opt.label}
        </label>
      ))}
    </div>
  );
}

type LikertProps = {
  question: string;
  options: { value: number; label: string }[];
  value: number | null;
  onChange: (v: number) => void;
};

export function LikertRow({ question, options, value, onChange }: LikertProps) {
  return (
    <div style={S.likert}>
      <div style={{ fontSize: 11, marginBottom: 2 }}>{question}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {options.map((o) => (
          <label key={o.value} style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 2 }}>
            <input
              type="radio"
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  card: {
    border: '1px solid #e0e0e0',
    borderRadius: 4,
    marginBottom: 4,
    background: '#fff',
  },
  cardHead: {
    display: 'flex',
    alignItems: 'center',
    padding: '6px 8px',
    cursor: 'pointer',
    background: '#f7fbfa',
    borderRadius: 4,
  },
  cardBody: {
    padding: '6px 10px 8px 10px',
    borderTop: '1px solid #e0e0e0',
  },
  checkRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '2px 0',
    cursor: 'pointer',
  },
  likert: {
    padding: '4px 0',
    borderBottom: '1px dashed #eee',
  },
  copyBtn: {
    marginTop: 6,
    padding: '4px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
  },
  note: {
    fontSize: 10,
    color: '#888',
    marginTop: 4,
    lineHeight: 1.4,
  },
  interpretation: {
    fontSize: 11,
    color: '#0d47a1',
    background: '#e3f2fd',
    border: '1px solid #90caf9',
    borderRadius: 3,
    padding: '6px 8px',
    marginTop: 6,
    lineHeight: 1.5,
    whiteSpace: 'pre-wrap' as const,
  },
};

export const adultStyles = S;
