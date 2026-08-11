import { useMemo, useState } from 'react';
import {
  CONTINUATION_TEMPLATES,
  ahiForComment,
  buildCpapComments,
  buildSymptomText,
  commentsToText,
  parseCpapReport,
  toWareki,
  todayIso,
  type DateFormat,
} from './cpapRecept';

/**
 * CPAPレセコメ生成カード。
 * PG/PSG検査解析レポートを貼り付け →「在宅持続陽圧呼吸療法指導管理料2」の
 * 摘要欄コメント（選択式コメント）の値を組み立てて1項目ずつコピーする。
 */
export function CpapReceptCard() {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<ReturnType<typeof parseCpapReport> | null>(null);

  const [isFirst, setIsFirst] = useState(true); // 今回が導入（初回算定）か
  const [firstDate, setFirstDate] = useState(todayIso());
  const [examDate, setExamDate] = useState('');
  const [ahiValue, setAhiValue] = useState('');
  const [finding, setFinding] = useState('');
  const [symptom, setSymptom] = useState('');
  const [useContinuation, setUseContinuation] = useState(false);
  const [continuation, setContinuation] = useState('');
  const [dateFormat, setDateFormat] = useState<DateFormat>('wareki');
  const [copied, setCopied] = useState<string>('');

  const doParse = () => {
    const p = parseCpapReport(raw);
    setParsed(p);
    setExamDate(p.examDate);
    setAhiValue(ahiForComment(p.ahi));
    setFinding(p.finding);
    setSymptom(buildSymptomText(p.ess));
    if (isFirst) setFirstDate(todayIso());
  };

  const doClear = () => {
    setRaw('');
    setParsed(null);
    setExamDate('');
    setAhiValue('');
    setFinding('');
    setSymptom('');
    setContinuation('');
    setUseContinuation(false);
    setIsFirst(true);
    setFirstDate(todayIso());
  };

  const items = useMemo(
    () =>
      buildCpapComments({
        firstDateIso: firstDate,
        examDateIso: examDate,
        ahiValue,
        finding,
        symptom,
        continuation: useContinuation ? continuation : '',
        dateFormat,
      }),
    [firstDate, examDate, ahiValue, finding, symptom, useContinuation, continuation, dateFormat],
  );

  const copy = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      /* noop */
    }
  };

  const ahiNum = parsed ? Number(parsed.ahi) : NaN;

  return (
    <div style={S.card}>
      <div onClick={() => setOpen((o) => !o)} style={S.cardHead}>
        <span style={{ flex: 1, fontSize: 12, fontWeight: 600 }}>
          CPAPレセコメ（在宅持続陽圧呼吸療法指導管理料2）
        </span>
        {parsed && (
          <span style={{ fontSize: 11, color: '#1565c0', marginRight: 6 }}>
            {parsed.kind} / AHI {parsed.ahi || '—'}
          </span>
        )}
        <span style={{ fontSize: 10, color: '#999' }}>{open ? '▼' : '▶'}</span>
      </div>

      {open && (
        <div style={S.cardBody}>
          <div style={S.help}>
            カルテに貼り付けた PG / PSG 検査解析レポートをそのままコピーして下に貼り、「レポートを解析」。
            処方オーダーの「在宅持続陽圧呼吸療法指導管理料2」のコメント欄へ1項目ずつ貼り付けます。
          </div>

          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={'PG 検査解析レポート\nID番号: ...\n測定日: 2026年07月01日\nRDI 51.2回/時 ...'}
            style={S.textarea}
            rows={5}
          />
          <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
            <button onClick={doParse} style={S.btnPrimary}>
              レポートを解析
            </button>
            <button onClick={doClear} style={S.btnGhost}>
              クリア
            </button>
          </div>

          {parsed && (
            <>
              <div style={S.detected}>
                <div>
                  <strong>検査種別:</strong> {parsed.kind}
                  {!parsed.kindDetected && <span style={{ color: '#c0570a' }}>（推定）</span>}
                  {'　'}
                  <strong>実施日:</strong> {parsed.examDate || '—'}
                </div>
                <div>
                  <strong>AHI/RDI:</strong> {parsed.ahi || '—'} 回/時{'　'}
                  <strong>ESS:</strong> {parsed.ess || '—'}
                  {parsed.minSpo2 && (
                    <>
                      {'　'}
                      <strong>最低SpO2:</strong> {parsed.minSpo2}%
                    </>
                  )}
                </div>
                {parsed.patientName && (
                  <div style={{ color: '#666' }}>
                    レポート上の患者名: {parsed.patientName}（カルテの患者と一致するか必ず確認）
                  </div>
                )}
              </div>

              {parsed.warnings.length > 0 && (
                <div style={S.warn}>⚠ {parsed.warnings.join(' / ')}</div>
              )}

              {parsed.kind === 'PG' && (
                <div style={S.caution}>
                  ※ 簡易検査（PG）です。コメント項目名は「睡眠ポリグラフィー上の所見」ですが、PG結果を
                  記載してよい旨の公的根拠は確認できていません。令和8年度改定の C107-2 通知(3)ウ ただし書き
                  （無呼吸低呼吸指数30以上なら自覚症状の要件のみで対象）に該当する症例か確認してください。
                  {isFinite(ahiNum) && ahiNum < 30 && (
                    <div style={{ marginTop: 3, fontWeight: 600 }}>
                      本症例は AHI {parsed.ahi} でただし書き（30以上）に該当しません。PSGでの評価要否を検討。
                    </div>
                  )}
                </div>
              )}

              <div style={S.rowHead}>入力（必要なら手で修正）</div>

              <label style={S.chk}>
                <input
                  type="checkbox"
                  checked={isFirst}
                  onChange={(e) => {
                    setIsFirst(e.target.checked);
                    setFirstDate(e.target.checked ? todayIso() : '');
                  }}
                />
                <span>今回が導入（初回算定）→ 初回の指導管理年月日に本日を自動入力</span>
              </label>

              <Field label="初回の指導管理年月日">
                <input
                  type="date"
                  value={firstDate}
                  onChange={(e) => {
                    setFirstDate(e.target.value);
                    setIsFirst(false);
                  }}
                  style={S.input}
                />
                <span style={S.sub}>{firstDate ? toWareki(firstDate) : '継続症例は実際の初回算定日を入力'}</span>
              </Field>

              <Field label="睡眠ポリグラフィー実施年月日">
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  style={S.input}
                />
                <span style={S.sub}>{examDate ? toWareki(examDate) : ''}</span>
              </Field>

              <Field label="直近の無呼吸低呼吸指数">
                <input
                  type="text"
                  value={ahiValue}
                  onChange={(e) => setAhiValue(e.target.value)}
                  style={{ ...S.input, width: 80 }}
                />
                <span style={S.sub}>レポート生値 {parsed.ahi || '—'}（既定は四捨五入）</span>
              </Field>

              <Field label="睡眠ポリグラフィー上の所見">
                <textarea
                  value={finding}
                  onChange={(e) => setFinding(e.target.value)}
                  style={S.textareaSm}
                  rows={2}
                />
              </Field>

              <Field label="算定日の自覚症状">
                <textarea
                  value={symptom}
                  onChange={(e) => setSymptom(e.target.value)}
                  style={S.textareaSm}
                  rows={2}
                />
              </Field>

              <label style={S.chk}>
                <input
                  type="checkbox"
                  checked={useContinuation}
                  onChange={(e) => {
                    setUseContinuation(e.target.checked);
                    if (e.target.checked && !continuation) setContinuation(CONTINUATION_TEMPLATES[0].text);
                  }}
                />
                <span>「療法の継続が可能であると認める理由」を出力する</span>
              </label>
              <div style={S.sub2}>
                この項目は「治療開始後2月を超えて療法を継続する場合」の記載事項です（記載要領）。
                導入月（開始後2月以内）は通常不要。書く内容は治療前の重症度ではなく
                <strong>開始後の使用状況・自覚症状の改善</strong>です。
              </div>

              {useContinuation && (
                <>
                  <select
                    onChange={(e) => {
                      const t = CONTINUATION_TEMPLATES.find((x) => x.id === e.target.value);
                      if (t) setContinuation(t.text);
                    }}
                    defaultValue=""
                    style={{ ...S.input, width: '100%', marginBottom: 4 }}
                  >
                    <option value="" disabled>
                      定型文を選ぶ…
                    </option>
                    {CONTINUATION_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <textarea
                    value={continuation}
                    onChange={(e) => setContinuation(e.target.value)}
                    style={S.textareaSm}
                    rows={3}
                  />
                </>
              )}

              <div style={S.rowHead}>
                出力
                <select
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value as DateFormat)}
                  style={{ ...S.input, marginLeft: 8, fontSize: 10 }}
                >
                  <option value="wareki">日付＝和暦</option>
                  <option value="seireki">日付＝西暦</option>
                </select>
              </div>

              {items.map((it) => (
                <div key={it.key} style={S.outRow}>
                  <div style={S.outLabel}>{it.label}</div>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    <div style={S.outValue}>{it.value || <span style={{ color: '#c0570a' }}>（未入力）</span>}</div>
                    <button onClick={() => copy(it.key, it.value)} style={S.copyBtn} disabled={!it.value}>
                      {copied === it.key ? '済' : 'コピー'}
                    </button>
                  </div>
                </div>
              ))}

              <button onClick={() => copy('all', commentsToText(items))} style={{ ...S.btnGhost, marginTop: 6 }}>
                {copied === 'all' ? 'コピー済' : '全項目を項目名付きでコピー（カルテ記録用）'}
              </button>

              <div style={S.footNote}>
                ※ 令和8年6月改定：管理料2は240点＋持続陽圧呼吸療法充実管理体制加算15点。前月までの3月すべてで
                1日平均使用時間1時間未満の場合は算定不可（開始3月以内を除く）。使用時間のコメント欄は次版で対応予定。
                <br />
                ※ コメント項目名・区切り記号はデジカル側の選択式コメントの表示に合わせて確認のうえ運用してください。
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 10, color: '#666', marginBottom: 2 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>{children}</div>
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
  help: {
    fontSize: 10,
    color: '#666',
    lineHeight: 1.5,
    marginBottom: 6,
  },
  textarea: {
    width: '100%',
    boxSizing: 'border-box',
    fontSize: 11,
    padding: 6,
    border: '1px solid #ccc',
    borderRadius: 3,
    marginBottom: 6,
    fontFamily: 'inherit',
  },
  textareaSm: {
    width: '100%',
    boxSizing: 'border-box',
    fontSize: 11,
    padding: 4,
    border: '1px solid #ccc',
    borderRadius: 3,
    fontFamily: 'inherit',
  },
  input: {
    fontSize: 11,
    padding: '3px 5px',
    border: '1px solid #ccc',
    borderRadius: 3,
  },
  btnPrimary: {
    padding: '5px 10px',
    fontSize: 11,
    background: '#1e6f5c',
    color: '#fff',
    border: 'none',
    borderRadius: 3,
    cursor: 'pointer',
  },
  btnGhost: {
    padding: '5px 10px',
    fontSize: 11,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
  },
  detected: {
    fontSize: 11,
    background: '#e3f2fd',
    border: '1px solid #90caf9',
    borderRadius: 3,
    padding: '5px 8px',
    marginBottom: 6,
    color: '#0d47a1',
    lineHeight: 1.5,
  },
  warn: {
    fontSize: 10,
    background: '#fff3e0',
    border: '1px solid #ffcc80',
    borderRadius: 3,
    padding: '4px 8px',
    marginBottom: 6,
    color: '#c0570a',
    lineHeight: 1.5,
  },
  caution: {
    fontSize: 10,
    background: '#fdf7e3',
    border: '1px solid #e6d28a',
    borderRadius: 3,
    padding: '5px 8px',
    marginBottom: 6,
    color: '#7a5c00',
    lineHeight: 1.5,
  },
  rowHead: {
    fontSize: 11,
    fontWeight: 600,
    color: '#1e6f5c',
    margin: '8px 0 4px',
    borderTop: '1px dashed #ddd',
    paddingTop: 6,
  },
  chk: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 5,
    fontSize: 11,
    padding: '2px 0',
    cursor: 'pointer',
    lineHeight: 1.4,
  },
  sub: {
    fontSize: 10,
    color: '#888',
  },
  sub2: {
    fontSize: 10,
    color: '#888',
    lineHeight: 1.5,
    margin: '2px 0 6px 18px',
  },
  outRow: {
    borderBottom: '1px dashed #eee',
    padding: '4px 0',
  },
  outLabel: {
    fontSize: 10,
    color: '#666',
    marginBottom: 2,
  },
  outValue: {
    flex: 1,
    fontSize: 11,
    background: '#f7f7f7',
    border: '1px solid #e0e0e0',
    borderRadius: 3,
    padding: '4px 6px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
  },
  copyBtn: {
    padding: '4px 8px',
    fontSize: 10,
    background: '#fff',
    color: '#1e6f5c',
    border: '1px solid #1e6f5c',
    borderRadius: 3,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  footNote: {
    fontSize: 10,
    color: '#888',
    marginTop: 8,
    lineHeight: 1.5,
  },
};
