import { useMemo, useState } from 'react';
import {
  SUBSIDY_VERIFIED_DATE,
  VACCINES_ROUTINE,
  VACCINES_VOLUNTARY,
  isHpvCatchup,
  judgeVaccineStatus,
  parseVaxState,
  serializeVaxState,
  spliceVaxBlock,
  statusPriority,
  type Vaccine,
  type VaccineStatusKind,
} from './vaccines';
import { todayJstYmd } from './utils';
import { buildNextRecommendText } from './recommendations';
import { fetchSummaryFromActiveTab, updateSummaryInActiveTab } from '../digikar';

type DosesByVaccine = Record<string, string[]>;

type Props = {
  birthDate: string;
  ageMonths: number | null;
};

const STATUS_STYLE: Record<VaccineStatusKind, { color: string; bg: string; emoji: string }> = {
  overdue: { color: '#b71c1c', bg: '#ffebee', emoji: '⚠' },
  recommended: { color: '#e65100', bg: '#fff3e0', emoji: '○' },
  in_progress: { color: '#1565c0', bg: '#e3f2fd', emoji: '△' },
  not_started: { color: '#555', bg: '#f5f5f5', emoji: '–' },
  future: { color: '#888', bg: '#fafafa', emoji: '⏳' },
  completed: { color: '#2e7d32', bg: '#e8f5e9', emoji: '✓' },
};

export function VaccineTab({ birthDate, ageMonths }: Props) {
  const [doses, setDoses] = useState<DosesByVaccine>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [pentaMode, setPentaMode] = useState<'penta' | 'tetra'>('penta');
  const [rotaType, setRotaType] = useState<'rotateq' | 'rotarix'>('rotateq');
  const [copiedKind, setCopiedKind] = useState<string | null>(null);
  const [summaryLockVersion, setSummaryLockVersion] = useState<number | null>(null);
  const [storageMsg, setStorageMsg] = useState<string>('');
  const [storageOk, setStorageOk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<'load' | 'save' | null>(null);
  const [pasteText, setPasteText] = useState<string>('');
  const [pasteOpen, setPasteOpen] = useState(false);

  const applyParsed = (
    parsed: ReturnType<typeof parseVaxState>,
    note: string,
  ) => {
    if (parsed.state.doses) setDoses(parsed.state.doses);
    if (parsed.state.pentaMode) setPentaMode(parsed.state.pentaMode);
    if (parsed.state.rotaType) setRotaType(parsed.state.rotaType);
    setStorageMsg(note);
    setStorageOk(true);
  };

  const loadFromKarte = async () => {
    setBusy('load');
    setStorageMsg('');
    setStorageOk(null);
    try {
      const r = await fetchSummaryFromActiveTab();
      if (!r.ok) {
        setStorageMsg(r.error);
        setStorageOk(false);
        return;
      }
      setSummaryLockVersion(r.data.lockVersion);
      const parsed = parseVaxState(r.data.summary);
      if (!parsed.foundBlock) {
        setStorageMsg(`サマリーに接種歴ブロック未検出（${r.data.patientName || '患者'}）`);
        setStorageOk(false);
        return;
      }
      applyParsed(
        parsed,
        `読込: ${r.data.patientName || '患者'} - ${Object.values(parsed.state.doses ?? {}).reduce((s, a) => s + a.length, 0)}件の接種記録`,
      );
    } catch (err) {
      setStorageMsg(err instanceof Error ? err.message : String(err));
      setStorageOk(false);
    } finally {
      setBusy(null);
    }
  };

  const saveToKarte = async () => {
    setBusy('save');
    setStorageMsg('');
    setStorageOk(null);
    try {
      // 最新サマリーとlock_versionを必ず取得（楽観ロック）
      const cur = await fetchSummaryFromActiveTab();
      if (!cur.ok) {
        setStorageMsg(cur.error);
        setStorageOk(false);
        return;
      }
      const block = serializeVaxState({ doses, pentaMode, rotaType });
      const next = spliceVaxBlock(cur.data.summary, block);
      const upd = await updateSummaryInActiveTab(next, cur.data.lockVersion);
      if (!upd.ok) {
        setStorageMsg(upd.error);
        setStorageOk(false);
        return;
      }
      setSummaryLockVersion(upd.lockVersion);
      setStorageMsg(`保存: ${cur.data.patientName || '患者'}のサマリーへ書込完了`);
      setStorageOk(true);
    } catch (err) {
      setStorageMsg(err instanceof Error ? err.message : String(err));
      setStorageOk(false);
    } finally {
      setBusy(null);
    }
  };

  const parseFromText = () => {
    if (!pasteText.trim()) {
      setStorageMsg('テキスト未入力');
      setStorageOk(false);
      return;
    }
    const parsed = parseVaxState(pasteText);
    if (!parsed.foundBlock) {
      setStorageMsg('接種歴を抽出できませんでした');
      setStorageOk(false);
      return;
    }
    applyParsed(
      parsed,
      `テキストから読込: ${Object.values(parsed.state.doses ?? {}).reduce((s, a) => s + a.length, 0)}件`,
    );
  };

  const copySerialized = async () => {
    const block = serializeVaxState({ doses, pentaMode, rotaType });
    try {
      await navigator.clipboard.writeText(block);
      setStorageMsg('シリアライズしてクリップボードへコピー');
      setStorageOk(true);
    } catch {
      // ignore
    }
  };

  const today = useMemo(() => new Date(), []);
  const hasBirth = !!birthDate && ageMonths != null;

  const setDose = (vaccineId: string, idx: number, value: string) => {
    setDoses((prev) => {
      const arr = [...(prev[vaccineId] ?? [])];
      while (arr.length <= idx) arr.push('');
      arr[idx] = value;
      return { ...prev, [vaccineId]: arr };
    });
  };

  const getDoses = (vaccineId: string): string[] => doses[vaccineId] ?? [];

  // 五種/四種切替に応じて表示を絞り込み
  // - pentaモード: 五種混合のみ表示（四種混合・ヒブは非表示。ヒブ成分は五種に内包）
  // - tetraモード: 四種混合 + ヒブを表示（五種混合は非表示）
  const visibleRoutine = useMemo(() => {
    const isPenta = pentaMode === 'penta';
    return VACCINES_ROUTINE.filter((v) => {
      if (v.id === 'penta') return isPenta;
      if (v.id === 'tetra') return !isPenta;
      if (v.id === 'hib') return !isPenta;
      return true;
    });
  }, [pentaMode]);

  const sortVaccines = (list: Vaccine[]): Vaccine[] => {
    if (!hasBirth) return list;
    return [...list].sort((a, b) => {
      const sa = judgeVaccineStatus(a, getDoses(a.id), birthDate, today).kind;
      const sb = judgeVaccineStatus(b, getDoses(b.id), birthDate, today).kind;
      return statusPriority(sa) - statusPriority(sb);
    });
  };

  const sortedRoutine = useMemo(() => sortVaccines(visibleRoutine), [visibleRoutine, doses, birthDate, today]);
  const sortedVoluntary = useMemo(() => sortVaccines(VACCINES_VOLUNTARY), [doses, birthDate, today]);

  const hpvCatchup = hasBirth && isHpvCatchup(birthDate);

  const renderVaccine = (v: Vaccine) => {
    const statusInfo = hasBirth
      ? judgeVaccineStatus(v, getDoses(v.id), birthDate, today)
      : { kind: 'not_started' as VaccineStatusKind, label: '生年月日未入力' };
    const sty = STATUS_STYLE[statusInfo.kind];
    const isOpen = open[v.id] ?? false;

    let subsidyText: string | null = null;
    let subsidyColor = '#666';
    if (v.subsidy.available) {
      if (hasBirth) {
        const r = v.subsidy.eligible(birthDate, today);
        if (r.status === 'eligible') {
          subsidyText = `${v.subsidy.label}（対象）`;
          subsidyColor = '#2e7d32';
        } else if (r.status === 'out_of_period') {
          subsidyText = `助成期間外（${r.reason}）`;
          subsidyColor = '#b26500';
        } else {
          subsidyText = `助成対象外（${r.reason}）`;
          subsidyColor = '#888';
        }
      } else {
        subsidyText = v.subsidy.label;
      }
    } else if (v.subsidy.reason) {
      subsidyText = v.subsidy.reason;
    }

    const totalSlots = v.dosesTotal ?? 4; // 任意接種・回数不明なら4枠用意

    return (
      <div key={v.id} style={S.vRow}>
        <div
          onClick={() => setOpen((s) => ({ ...s, [v.id]: !isOpen }))}
          style={{ ...S.vHead, background: sty.bg }}
        >
          <span style={{ color: sty.color, fontWeight: 'bold', marginRight: 6 }}>{sty.emoji}</span>
          <span style={{ flex: 1, fontSize: 12 }}>{v.name}</span>
          <span style={{ fontSize: 10, color: sty.color, marginRight: 6 }}>{statusInfo.label}</span>
          <span style={{ fontSize: 10, color: '#999' }}>{isOpen ? '▼' : '▶'}</span>
        </div>
        {isOpen && (
          <div style={S.vBody}>
            {v.schedule && <div style={S.vSchedule}>{v.schedule}</div>}
            {v.standardMonthsLabel && (
              <div style={{ fontSize: 10, color: '#666' }}>{v.standardMonthsLabel}</div>
            )}
            {v.alertNote && (
              <div style={{ fontSize: 10, color: '#c62828', marginTop: 2 }}>⚠ {v.alertNote}</div>
            )}
            {subsidyText && (
              <div style={{ fontSize: 10, color: subsidyColor, marginTop: 2 }}>💴 {subsidyText}</div>
            )}
            {v.id === 'rota' && (
              <div style={{ fontSize: 11, marginTop: 4 }}>
                <label style={{ marginRight: 8 }}>
                  <input
                    type="radio"
                    checked={rotaType === 'rotateq'}
                    onChange={() => setRotaType('rotateq')}
                  />
                  5価ロタテック（3回）
                </label>
                <label>
                  <input
                    type="radio"
                    checked={rotaType === 'rotarix'}
                    onChange={() => setRotaType('rotarix')}
                  />
                  1価ロタリックス（2回）
                </label>
              </div>
            )}
            <div style={{ marginTop: 6 }}>
              {Array.from({ length: totalSlots }).map((_, idx) => (
                <div key={idx} style={S.doseRow}>
                  <span style={{ fontSize: 11, width: 56 }}>{idx + 1}回目</span>
                  <input
                    type="date"
                    value={getDoses(v.id)[idx] ?? ''}
                    onChange={(e) => setDose(v.id, idx, e.target.value)}
                    style={S.dateInput}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const buildHistoryText = (): string => {
    const lines: string[] = [`予防接種歴（${todayJstYmd()}時点）`];
    const all = [...VACCINES_ROUTINE, ...VACCINES_VOLUNTARY];
    for (const v of all) {
      const ds = getDoses(v.id).filter(Boolean);
      if (ds.length === 0) continue;
      lines.push(`${v.name}: ${ds.map((d, i) => `${i + 1}回目 ${d.replace(/-/g, '/')}`).join('、')}`);
    }
    return lines.join('\n');
  };

  const nextRecommendText = (): string => buildNextRecommendText(birthDate, today);

  const copy = async (text: string, kind: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      setTimeout(() => setCopiedKind(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div>
      <div style={S.storageBar}>
        <button
          onClick={loadFromKarte}
          disabled={busy !== null}
          style={S.storageBtn}
          title="カルテのサマリーから接種歴ブロックを読み込む"
        >
          {busy === 'load' ? '...' : '📥 カルテから読込'}
        </button>
        <button
          onClick={saveToKarte}
          disabled={busy !== null}
          style={{ ...S.storageBtn, background: '#1e6f5c', color: '#fff' }}
          title="カルテのサマリーへ接種歴ブロックを書き込む"
        >
          {busy === 'save' ? '...' : '💾 カルテに保存'}
        </button>
        <button
          onClick={() => setPasteOpen((o) => !o)}
          style={S.storageBtnSmall}
          title="テキストから読み込み"
        >
          {pasteOpen ? '×' : '📝 テキスト'}
        </button>
        <button onClick={copySerialized} style={S.storageBtnSmall} title="シリアライズしてコピー">
          📋
        </button>
      </div>
      {storageMsg && (
        <div
          style={{
            ...S.storageMsg,
            background: storageOk ? '#e8f5e9' : '#fff3e0',
            color: storageOk ? '#2e7d32' : '#c0570a',
            borderColor: storageOk ? '#a5d6a7' : '#ffcc80',
          }}
        >
          {storageMsg}
          {summaryLockVersion != null && (
            <span style={{ color: '#888', marginLeft: 6 }}>(v{summaryLockVersion})</span>
          )}
        </div>
      )}
      {pasteOpen && (
        <div style={{ marginBottom: 8 }}>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'サマリー全文を貼付（[PED_VAX v1] ブロックがあれば優先、無ければゆるパース）\n例:\n[PED_VAX v1]\nhepb: 2024-02-15, 2024-03-15\n...\n[/PED_VAX]\n\nまたは:\nB型肝炎 2024/02/15, 2024/03/15\nロタ 2024/02/15'}
            rows={5}
            style={{
              width: '100%',
              fontSize: 10,
              padding: 6,
              border: '1px solid #ccc',
              borderRadius: 3,
              boxSizing: 'border-box',
              fontFamily: 'monospace',
            }}
          />
          <button onClick={parseFromText} style={{ ...S.storageBtn, marginTop: 4, width: '100%' }}>
            このテキストから読込
          </button>
        </div>
      )}

      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 11, marginBottom: 4 }}>
          <label style={{ marginRight: 8 }}>
            <input
              type="radio"
              checked={pentaMode === 'penta'}
              onChange={() => setPentaMode('penta')}
            />
            五種混合で開始
          </label>
          <label>
            <input
              type="radio"
              checked={pentaMode === 'tetra'}
              onChange={() => setPentaMode('tetra')}
            />
            四種混合+ヒブ
          </label>
        </div>
        {hpvCatchup && (
          <div style={{ ...S.hpvAlert }}>
            HPVキャッチアップ対象生年（女性は要案内、男性は対象外）
          </div>
        )}
      </div>

      <div style={S.sectionTitle}>定期接種</div>
      <div>{sortedRoutine.map(renderVaccine)}</div>

      <div style={{ ...S.sectionTitle, marginTop: 12 }}>任意接種</div>
      <div>{sortedVoluntary.map(renderVaccine)}</div>

      <div style={{ marginTop: 12, display: 'flex', gap: 6 }}>
        <button onClick={() => copy(buildHistoryText(), 'hist')} style={S.btnSecondary}>
          {copiedKind === 'hist' ? 'コピー済' : '接種済記録をコピー'}
        </button>
        <button onClick={() => copy(nextRecommendText(), 'next')} style={S.btnPrimary}>
          {copiedKind === 'next' ? 'コピー済' : '次回推奨をコピー'}
        </button>
      </div>

      <div style={S.footer}>
        助成情報最終確認日: {SUBSIDY_VERIFIED_DATE}　※医師の最終判断によること
      </div>
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  sectionTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#1e6f5c',
    margin: '4px 0',
    paddingBottom: 2,
    borderBottom: '1px solid #cfe7df',
  },
  vRow: {
    marginBottom: 3,
  },
  vHead: {
    display: 'flex',
    alignItems: 'center',
    padding: '6px 8px',
    border: '1px solid #e0e0e0',
    borderRadius: 4,
    cursor: 'pointer',
  },
  vBody: {
    padding: '6px 8px 8px 22px',
    border: '1px solid #e0e0e0',
    borderTop: 'none',
    borderRadius: '0 0 4px 4px',
    background: '#fff',
  },
  vSchedule: {
    fontSize: 11,
    color: '#444',
    marginBottom: 2,
  },
  doseRow: {
    display: 'flex',
    alignItems: 'center',
    marginBottom: 3,
  },
  dateInput: {
    fontSize: 11,
    padding: '2px 4px',
    border: '1px solid #ccc',
    borderRadius: 3,
    flex: 1,
  },
  hpvAlert: {
    padding: '4px 8px',
    background: '#fff3e0',
    border: '1px solid #ffcc80',
    borderRadius: 4,
    fontSize: 11,
    color: '#c0570a',
    marginTop: 4,
  },
  btnPrimary: {
    flex: 1,
    padding: '6px 10px',
    fontSize: 11,
    background: '#1e6f5c',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
  },
  btnSecondary: {
    flex: 1,
    padding: '6px 10px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 4,
    cursor: 'pointer',
  },
  footer: {
    fontSize: 9,
    color: '#888',
    marginTop: 10,
    lineHeight: 1.5,
  },
  storageBar: {
    display: 'flex',
    gap: 4,
    marginBottom: 4,
  },
  storageBtn: {
    flex: 1,
    padding: '5px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
    whiteSpace: 'nowrap' as const,
  },
  storageBtnSmall: {
    padding: '5px 8px',
    fontSize: 11,
    background: '#fff',
    color: '#666',
    border: '1px solid #ccc',
    borderRadius: 3,
    cursor: 'pointer',
  },
  storageMsg: {
    padding: '4px 8px',
    fontSize: 10,
    border: '1px solid',
    borderRadius: 3,
    marginBottom: 6,
    lineHeight: 1.4,
  },
};

