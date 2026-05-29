import { useEffect, useMemo, useState } from 'react';
import {
  ADULT_GL_VERIFIED,
  DEFAULT_ORDERS,
  EMPTY_COMMON,
  PRESET_LABEL,
  SECTION_LABEL,
  type CommonInput,
  type Preset,
  type SectionId,
  type Sex,
} from './types';
import { calcDerived, fmt, num } from './calc';
import { CirculatorySection } from './CirculatorySection';
import { ElderlySection } from './ElderlySection';
import { InfectiousSection } from './InfectiousSection';
import { CheckupMentalSection } from './CheckupMentalSection';
import { detectAdultFromActiveTab } from '../digikar';

const STORAGE_KEY = 'adult_card_settings';
const STORAGE_VERSION = 1;

type StoredSettings = {
  presets: Record<Preset, SectionId[]>;
  current_preset: Preset;
  version: number;
  last_modified?: string;
};

function migrate(orders: SectionId[]): SectionId[] {
  // 新規セクション追加時に末尾へ自動追加
  const all: SectionId[] = ['circulatory', 'elderly', 'infectious', 'checkup_mental'];
  const filtered = orders.filter((id) => all.includes(id));
  for (const id of all) if (!filtered.includes(id)) filtered.push(id);
  return filtered;
}

export function AdultCard() {
  const [c, setC] = useState<CommonInput>(EMPTY_COMMON);
  const [preset, setPreset] = useState<Preset>('outpatient');
  const [orders, setOrders] = useState<Record<Preset, SectionId[]>>(DEFAULT_ORDERS);
  const [reorderMode, setReorderMode] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [fetchMsg, setFetchMsg] = useState<string>('');
  const [fetchOk, setFetchOk] = useState<boolean | null>(null);

  const fetchFromKarte = async () => {
    setFetching(true);
    setFetchMsg('');
    setFetchOk(null);
    try {
      const r = await detectAdultFromActiveTab();
      if (!r.ok) {
        setFetchMsg(r.error);
        setFetchOk(false);
        return;
      }
      const d = r.data;
      setC((s) => ({
        age: d.ageYears || s.age,
        sex: d.sex || s.sex,
        heightCm: d.heightCm || s.heightCm,
        weightKg: d.weightKg || s.weightKg,
        cr: d.cr || s.cr,
        sbp: d.sbp || s.sbp,
        dbp: d.dbp || s.dbp,
      }));
      const got: string[] = [];
      if (d.ageYears) got.push('年齢');
      if (d.sex) got.push('性別');
      if (d.heightCm) got.push('身長');
      if (d.weightKg) got.push('体重');
      if (d.sbp) got.push('SBP');
      if (d.dbp) got.push('DBP');
      if (d.cr) got.push('Cr');
      const parts: string[] = [];
      parts.push(`取得: ${d.rawName || '(不明)'} - ${got.length > 0 ? got.join('・') : '取得項目なし'}`);
      if (d.warnings.length > 0) parts.push(`未取得: ${d.warnings.join('・')}`);
      if (d.vitalsDate) parts.push(`バイタル日: ${d.vitalsDate}`);
      if (d.crDate) parts.push(`Cr測定日: ${d.crDate}`);
      setFetchMsg(parts.join(' / '));
      setFetchOk(got.length > 0);
    } catch (err) {
      setFetchMsg(err instanceof Error ? err.message : String(err));
      setFetchOk(false);
    } finally {
      setFetching(false);
    }
  };

  // chrome.storage.local からロード
  useEffect(() => {
    chrome.storage?.local.get(STORAGE_KEY).then((res) => {
      const s = res?.[STORAGE_KEY] as StoredSettings | undefined;
      if (!s) return;
      if (s.current_preset) setPreset(s.current_preset);
      if (s.presets) {
        setOrders({
          outpatient: migrate(s.presets.outpatient ?? DEFAULT_ORDERS.outpatient),
          home_visit: migrate(s.presets.home_visit ?? DEFAULT_ORDERS.home_visit),
        });
      }
    });
  }, []);

  const persist = (next: { preset?: Preset; orders?: Record<Preset, SectionId[]> }) => {
    const data: StoredSettings = {
      presets: next.orders ?? orders,
      current_preset: next.preset ?? preset,
      version: STORAGE_VERSION,
      last_modified: new Date().toISOString(),
    };
    chrome.storage?.local.set({ [STORAGE_KEY]: data });
  };

  const d = useMemo(() => calcDerived(c), [c]);

  const updateField = (k: keyof CommonInput, v: string) => setC((s) => ({ ...s, [k]: v }));

  const moveSection = (id: SectionId, dir: -1 | 1) => {
    const cur = orders[preset];
    const idx = cur.indexOf(id);
    if (idx < 0) return;
    const next = idx + dir;
    if (next < 0 || next >= cur.length) return;
    const arr = [...cur];
    [arr[idx], arr[next]] = [arr[next], arr[idx]];
    const newOrders = { ...orders, [preset]: arr };
    setOrders(newOrders);
    persist({ orders: newOrders });
  };

  const resetOrder = () => {
    const newOrders = { ...orders, [preset]: DEFAULT_ORDERS[preset] };
    setOrders(newOrders);
    persist({ orders: newOrders });
  };

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'circulatory':
        return <CirculatorySection c={c} d={d} />;
      case 'elderly':
        return <ElderlySection />;
      case 'infectious':
        return <InfectiousSection c={c} d={d} />;
      case 'checkup_mental':
        return <CheckupMentalSection c={c} />;
    }
  };

  const cur = orders[preset];

  return (
    <div>
      <div style={S.section}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ ...S.sectionTitle, flex: 1, marginBottom: 0 }}>👤 成人カード</div>
          <button
            onClick={fetchFromKarte}
            disabled={fetching}
            style={S.fetchBtn}
            title="デジカルのカルテ画面から年齢・性別・身長・体重・Cr・血圧を取得"
          >
            {fetching ? '取得中...' : 'カルテから取得'}
          </button>
        </div>
        {fetchMsg && (
          <div
            style={{
              ...S.fetchMsg,
              background: fetchOk ? '#e8f5e9' : '#fff3e0',
              color: fetchOk ? '#2e7d32' : '#c0570a',
              borderColor: fetchOk ? '#a5d6a7' : '#ffcc80',
            }}
          >
            {fetchMsg}
          </div>
        )}
        <CommonInputForm c={c} onChange={updateField} />
        <DerivedDisplay d={d} c={c} />
      </div>

      <div style={S.headerBar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
          <span>プリセット:</span>
          <select
            value={preset}
            onChange={(e) => {
              const p = e.target.value as Preset;
              setPreset(p);
              persist({ preset: p });
            }}
            style={{ fontSize: 11, padding: '2px 4px' }}
          >
            <option value="outpatient">{PRESET_LABEL.outpatient}</option>
            <option value="home_visit">{PRESET_LABEL.home_visit}</option>
          </select>
        </div>
        <button
          onClick={() => setReorderMode((r) => !r)}
          style={{
            fontSize: 10,
            padding: '4px 8px',
            border: '1px solid #1e6f5c',
            background: reorderMode ? '#1e6f5c' : '#fff',
            color: reorderMode ? '#fff' : '#1e6f5c',
            borderRadius: 3,
            cursor: 'pointer',
          }}
        >
          {reorderMode ? '完了' : '⚙ 並べ替え'}
        </button>
        {reorderMode && (
          <button
            onClick={resetOrder}
            style={{
              fontSize: 10,
              padding: '4px 8px',
              border: '1px solid #ccc',
              background: '#fff',
              color: '#666',
              borderRadius: 3,
              cursor: 'pointer',
            }}
          >
            リセット
          </button>
        )}
      </div>

      {cur.map((id) => (
        <div key={id} style={S.sectionWrap}>
          <div style={S.sectionHead}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#1e6f5c', flex: 1 }}>
              {SECTION_LABEL[id]}
            </span>
            {reorderMode && (
              <>
                <button onClick={() => moveSection(id, -1)} style={S.arrowBtn}>↑</button>
                <button onClick={() => moveSection(id, 1)} style={S.arrowBtn}>↓</button>
              </>
            )}
          </div>
          {!reorderMode && <div style={{ marginTop: 4 }}>{renderSection(id)}</div>}
        </div>
      ))}

      <div style={S.footer}>
        ※医師の最終判断によること<br />
        助成情報・GL最終確認日: {ADULT_GL_VERIFIED}
      </div>
    </div>
  );
}

function CommonInputForm({
  c,
  onChange,
}: {
  c: CommonInput;
  onChange: (k: keyof CommonInput, v: string) => void;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto 1fr', gap: 4, fontSize: 11 }}>
      <span>年齢</span>
      <input
        type="number"
        value={c.age}
        onChange={(e) => onChange('age', e.target.value)}
        style={inp}
      />
      <span>性別</span>
      <select value={c.sex} onChange={(e) => onChange('sex', e.target.value as Sex)} style={inp}>
        <option value="">—</option>
        <option value="M">男</option>
        <option value="F">女</option>
      </select>
      <span>身長</span>
      <input
        type="number"
        step="0.1"
        value={c.heightCm}
        onChange={(e) => onChange('heightCm', e.target.value)}
        placeholder="cm"
        style={inp}
      />
      <span>体重</span>
      <input
        type="number"
        step="0.1"
        value={c.weightKg}
        onChange={(e) => onChange('weightKg', e.target.value)}
        placeholder="kg"
        style={inp}
      />
      <span>Cr</span>
      <input
        type="number"
        step="0.01"
        value={c.cr}
        onChange={(e) => onChange('cr', e.target.value)}
        placeholder="mg/dL"
        style={inp}
      />
      <span>SBP</span>
      <input
        type="number"
        value={c.sbp}
        onChange={(e) => onChange('sbp', e.target.value)}
        placeholder="mmHg"
        style={inp}
      />
      <span>DBP</span>
      <input
        type="number"
        value={c.dbp}
        onChange={(e) => onChange('dbp', e.target.value)}
        placeholder="mmHg"
        style={inp}
      />
    </div>
  );
}

function DerivedDisplay({ d, c }: { d: ReturnType<typeof calcDerived>; c: CommonInput }) {
  const lacksHeightWeight = !c.heightCm || !c.weightKg;
  const lacksCr = !c.cr;
  const lacksAgeSex = !c.age || !c.sex;
  return (
    <div style={S.derived}>
      <div>
        <strong>BMI:</strong>{' '}
        {d.bmi != null ? (
          <>
            {fmt(d.bmi, 1)}（{d.bmiCategory}）
          </>
        ) : (
          <span style={{ color: '#888' }}>{lacksHeightWeight ? '身長・体重を入力' : '—'}</span>
        )}
      </div>
      <div>
        <strong>eGFR:</strong>{' '}
        {d.egfr != null ? (
          <>
            {fmt(d.egfr, 0)}（{d.egfrStage}）
          </>
        ) : (
          <span style={{ color: '#888' }}>
            {lacksCr ? '要血液検査（Cr未入力）' : lacksAgeSex ? '年齢・性別要' : '—'}
          </span>
        )}
      </div>
      <div>
        <strong>CrCl:</strong>{' '}
        {d.crcl != null ? (
          fmt(d.crcl, 0) + ' mL/min'
        ) : (
          <span style={{ color: '#888' }}>
            {lacksCr ? '要血液検査（Cr未入力）' : lacksAgeSex ? '年齢・性別要' : '体重未入力'}
          </span>
        )}
      </div>
      <div>
        <strong>BSA:</strong>{' '}
        {d.bsa != null ? fmt(d.bsa, 2) + ' m²' : <span style={{ color: '#888' }}>—</span>}
      </div>
    </div>
  );
}

const inp: React.CSSProperties = {
  padding: '3px 5px',
  fontSize: 11,
  border: '1px solid #ccc',
  borderRadius: 3,
  width: '100%',
  boxSizing: 'border-box',
};

const S: Record<string, React.CSSProperties> = {
  section: {
    padding: 10,
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 6,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    marginBottom: 6,
    color: '#1e6f5c',
  },
  derived: {
    marginTop: 8,
    padding: 8,
    background: '#e3f2fd',
    border: '1px solid #90caf9',
    borderRadius: 3,
    fontSize: 11,
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '2px 8px',
    color: '#0d47a1',
  },
  headerBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '6px 10px',
    background: '#fafafa',
    border: '1px solid #e0e0e0',
    borderRadius: 4,
    marginBottom: 8,
  },
  sectionWrap: {
    marginBottom: 10,
    padding: 8,
    background: '#fff',
    border: '1px solid #e0e0e0',
    borderRadius: 4,
  },
  sectionHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
  },
  arrowBtn: {
    padding: '2px 8px',
    fontSize: 11,
    background: '#fff',
    border: '1px solid #1e6f5c',
    color: '#1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
  },
  footer: {
    fontSize: 10,
    color: '#888',
    marginTop: 8,
    lineHeight: 1.5,
  },
  fetchBtn: {
    padding: '4px 10px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 4,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  fetchMsg: {
    marginBottom: 6,
    padding: '4px 8px',
    fontSize: 10,
    border: '1px solid',
    borderRadius: 3,
    lineHeight: 1.4,
  },
};

// 不要警告抑制
void num;
