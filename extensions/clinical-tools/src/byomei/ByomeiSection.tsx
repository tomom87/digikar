import { useState } from 'react';
import { buildPlan, type ByomeiContext, type ByomeiPlan, type CandidateByomei } from './logic';
import {
  fetchByomeiContextFromActiveTab,
  registerByomeiFromActiveTab,
  type RegisterItem,
  type RegisterResult,
} from './digikarByomei';

type Row = {
  pool: CandidateByomei[]; // 選択肢（先頭=筆頭=頻用順）
  code: string; // 現在選択中の病名コード
  checked: boolean;
  primary: boolean;
  covers: string[];
  coversTest: boolean; // 検査をカバーする行か
  auto: boolean;
  rank: number | null;
};

export function ByomeiSection() {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [ctx, setCtx] = useState<ByomeiContext | null>(null);
  const [plan, setPlan] = useState<ByomeiPlan | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [idOf, setIdOf] = useState<Map<string, number>>(new Map());
  const [registering, setRegistering] = useState(false);
  const [results, setResults] = useState<RegisterResult[] | null>(null);

  const runCheck = async () => {
    setLoading(true);
    setMsg('');
    setPlan(null);
    setRows([]);
    setResults(null);
    try {
      const r = await fetchByomeiContextFromActiveTab();
      if (!r.ok) {
        setMsg(r.error);
        return;
      }
      const c = r.data;
      setCtx(c);
      const im = new Map<string, number>();
      c.freq.forEach((f) => {
        if (!im.has(f.code)) im.set(f.code, f.id);
      });
      setIdOf(im);
      const p = buildPlan(c);
      setPlan(p);
      setRows(
        p.chosen.map((ch) => ({
          pool: [{ code: ch.code, name: ch.name }, ...ch.alternatives],
          code: ch.code,
          checked: true,
          primary: false,
          covers: ch.covers,
          coversTest: ch.coversTest,
          auto: ch.auto,
          rank: ch.rank,
        })),
      );
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const updateRow = (i: number, patch: Partial<Row>) => {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };

  const register = async () => {
    if (!ctx) return;
    const items: RegisterItem[] = rows
      .filter((r) => r.checked)
      .map((r) => {
        const opt = r.pool.find((o) => o.code === r.code);
        return {
          disease_name_id: idOf.get(r.code) ?? null,
          code: r.code,
          name: opt?.name || '',
          started_on: ctx.today,
          suspected: false,
          primary: r.primary,
          acute: false,
        };
      });
    if (items.length === 0) {
      setMsg('登録する病名を1つ以上選択してください');
      return;
    }
    setRegistering(true);
    setResults(null);
    try {
      const r = await registerByomeiFromActiveTab(items);
      if (!r.ok) {
        setMsg(r.error);
        return;
      }
      setResults(r.results);
      // 成功分を一覧から外す（再実行で最新を再取得推奨）
      const okNames = new Set(r.results.filter((x) => x.ok).map((x) => x.name));
      setRows((prev) =>
        prev.filter((row) => {
          const nm = row.pool.find((o) => o.code === row.code)?.name || '';
          return !okNames.has(nm);
        }),
      );
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setRegistering(false);
    }
  };

  const checkedCount = rows.filter((r) => r.checked).length;

  return (
    <div>
      <div style={S.note}>
        デジカルのカルテで<strong>処方・検査を確定・保存</strong>した状態でクリック。処方薬と検査の未付与の保険病名を、最少の病名数でカバーするよう提案します。
      </div>
      <button onClick={runCheck} disabled={loading} style={{ ...S.btnPrimary, marginBottom: 8 }}>
        {loading ? 'チェック中...' : '🩺 病名チェック（処方・検査→未付与病名）'}
      </button>

      {msg && <div style={S.warnBox}>{msg}</div>}

      {plan && (
        <div style={S.summary}>
          <div>
            {ctx?.patientName && <strong>{ctx.patientName}</strong>} 当日処方 {plan.rxTotal}剤
            （マッピング {plan.rxMappedCount}／既存病名でカバー済 {plan.coveredAlready.length}）
          </div>
          <div>
            当日検査 {plan.testTotal}件
            （マッピング {plan.testMappedCount}／既存病名でカバー済 {plan.coveredAlreadyTests.length}）
          </div>
          {plan.rxTotal === 0 && plan.testTotal === 0 && (
            <div style={{ color: '#e65100', marginTop: 4 }}>
              当日の保存済み処方・検査が見つかりません。カルテを保存してから再実行してください。
            </div>
          )}
          {plan.unknownDrugs.length > 0 && (
            <div style={{ color: '#777', marginTop: 4 }}>
              適応マスタ未収載の薬剤（手動）: {plan.unknownDrugs.join('、')}
            </div>
          )}
          {plan.unknownTests.length > 0 && (
            <div style={{ color: '#777', marginTop: 4 }}>
              適応マップ未収載の検査（手動）: {plan.unknownTests.join('、')}
            </div>
          )}
        </div>
      )}

      {plan && rows.length === 0 && (plan.rxTotal > 0 || plan.testTotal > 0) && !results && (
        <div style={S.okBox}>未付与の項目はありません（処方・検査とも既存病名でカバー済み）。</div>
      )}

      {rows.length > 0 && (
        <>
          <div style={S.listHeader}>
            最小カバー病名（筆頭=頻用順／医師確認のうえ承認）
          </div>
          {rows.map((r, i) => (
            <div key={i} style={S.row}>
              <input
                type="checkbox"
                checked={r.checked}
                onChange={(e) => updateRow(i, { checked: e.target.checked })}
                style={{ marginTop: 3 }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <select
                    value={r.code}
                    onChange={(e) => updateRow(i, { code: e.target.value })}
                    style={S.select}
                  >
                    {r.pool.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  {r.rank != null ? (
                    <span style={S.rankBadge}>頻用{r.rank}位</span>
                  ) : (
                    <span style={S.autoBadge}>圏外</span>
                  )}
                  {r.coversTest && <span style={S.testBadge}>検査</span>}
                  {r.auto && <span style={S.autoBadge}>自動推定</span>}
                </div>
                <div style={S.covers}>カバー: {r.covers.join('、')}</div>
                <label style={S.primaryLabel}>
                  <input
                    type="checkbox"
                    checked={r.primary}
                    onChange={(e) => updateRow(i, { primary: e.target.checked })}
                  />
                  主病名にする
                </label>
              </div>
            </div>
          ))}
          <div style={S.startedOn}>発症日: {ctx?.today}（当日）／ 疑い・急性: なし</div>
          <button onClick={register} disabled={registering || checkedCount === 0} style={S.btnRegister}>
            {registering ? '登録中...' : `✅ 選択した${checkedCount}件を一括登録`}
          </button>
        </>
      )}

      {results && (
        <div style={{ marginTop: 8 }}>
          {results.map((r, i) => (
            <div
              key={i}
              style={{ ...S.resultLine, color: r.ok ? '#2e7d32' : '#c62828' }}
            >
              {r.ok ? '✅' : '⚠️'} {r.name}
              {!r.ok && r.error ? `（${r.error}）` : r.ok ? '（登録）' : ''}
            </div>
          ))}
          <div style={{ fontSize: 10, color: '#999', marginTop: 4 }}>
            デジカルの病名タブを再読込すると反映を確認できます。
          </div>
        </div>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  note: { fontSize: 11, color: '#666', lineHeight: 1.5, marginBottom: 8 },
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
  warnBox: {
    padding: '6px 10px',
    fontSize: 11,
    borderRadius: 4,
    border: '1px solid #ffcc80',
    background: '#fff3e0',
    color: '#e65100',
    marginBottom: 8,
  },
  okBox: {
    padding: '6px 10px',
    fontSize: 12,
    borderRadius: 4,
    border: '1px solid #a5d6a7',
    background: '#e8f5e9',
    color: '#2e7d32',
    marginBottom: 8,
  },
  summary: { fontSize: 11, color: '#444', margin: '6px 0', lineHeight: 1.5 },
  listHeader: { fontSize: 11, fontWeight: 'bold', color: '#1e6f5c', margin: '8px 0 4px' },
  row: {
    display: 'flex',
    gap: 6,
    padding: '6px 0',
    borderTop: '1px solid #eee',
  },
  select: {
    fontSize: 13,
    padding: '3px 4px',
    border: '1px solid #1e6f5c',
    borderRadius: 4,
    maxWidth: 180,
  },
  rankBadge: {
    fontSize: 10,
    color: '#1e6f5c',
    background: '#e8f5e9',
    borderRadius: 3,
    padding: '1px 5px',
    whiteSpace: 'nowrap',
  },
  autoBadge: {
    fontSize: 10,
    color: '#e65100',
    background: '#fff3e0',
    borderRadius: 3,
    padding: '1px 5px',
    whiteSpace: 'nowrap',
  },
  testBadge: {
    fontSize: 10,
    color: '#1565c0',
    background: '#e3f2fd',
    borderRadius: 3,
    padding: '1px 5px',
    whiteSpace: 'nowrap',
  },
  covers: { fontSize: 10, color: '#777', marginTop: 2 },
  primaryLabel: { fontSize: 10, color: '#555', display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 },
  startedOn: { fontSize: 10, color: '#999', margin: '6px 0' },
  btnRegister: {
    padding: '8px 12px',
    fontSize: 13,
    background: '#2e7d32',
    color: '#fff',
    border: 'none',
    borderRadius: 4,
    cursor: 'pointer',
    width: '100%',
  },
  resultLine: { fontSize: 11, padding: '1px 0' },
};
