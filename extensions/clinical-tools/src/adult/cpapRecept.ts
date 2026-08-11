// CPAP（在宅持続陽圧呼吸療法指導管理料2）レセプトコメント生成ロジック。
// PG（簡易検査）／PSG（終夜睡眠ポリグラフィー）の検査解析レポート本文を貼り付けて
// 摘要欄コメント（選択式コメント）の値を組み立てる。UIを持たない純関数のみ。

export type ExamKind = 'PG' | 'PSG';

export type CpapParsed = {
  kind: ExamKind;
  kindDetected: boolean; // レポート見出しから検査種別を確定できたか
  examDate: string; // YYYY-MM-DD（測定日）
  ahi: string; // '51.2' 生値
  ess: string; // '17'
  finding: string; // 睡眠ポリグラフィー上の所見（1行）
  minSpo2: string; // '62.0'
  patientName: string;
  warnings: string[];
};

const EMPTY_PARSED: CpapParsed = {
  kind: 'PG',
  kindDetected: false,
  examDate: '',
  ahi: '',
  ess: '',
  finding: '',
  minSpo2: '',
  patientName: '',
  warnings: [],
};

/** 全角英数・全角記号を半角へ寄せ、改行を \n に統一する */
export function normalizeReport(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[：]/g, ':')
    .replace(/[／]/g, '/')
    .replace(/[．]/g, '.')
    .replace(/[，]/g, ',')
    .replace(/　/g, ' ');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 'YYYY-MM-DD' → '令和8年7月1日'。元号跨ぎに対応（令和/平成/昭和）。 */
export function toWareki(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  const eras = [
    { name: '令和', start: '2019-05-01', offset: 2018 },
    { name: '平成', start: '1989-01-08', offset: 1988 },
    { name: '昭和', start: '1926-12-25', offset: 1925 },
  ];
  for (const e of eras) {
    if (iso >= e.start) {
      const yy = Number(m[1]) - e.offset;
      return `${e.name}${yy === 1 ? '元' : yy}年${Number(m[2])}月${Number(m[3])}日`;
    }
  }
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

/** ローカル日付の 'YYYY-MM-DD' */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** レポート本文から必要項目を抽出する */
export function parseCpapReport(raw: string): CpapParsed {
  const text = normalizeReport(raw || '');
  if (!text.trim()) return { ...EMPTY_PARSED, warnings: ['レポート本文が空です'] };

  const warnings: string[] = [];
  const lines = text.split('\n').map((l) => l.trim());

  // --- 検査種別（見出し優先。本文中の「精密検査(PSG検査)をお勧めします」等に引きずられないようにする） ---
  let kind: ExamKind = 'PG';
  let kindDetected = false;
  const head = /(PSG|PG)\s*検査解析レポート/.exec(text);
  if (head) {
    kind = head[1] === 'PSG' ? 'PSG' : 'PG';
    kindDetected = true;
  } else if (/終夜睡眠ポリグラフ|ポリソムノグラフ/.test(text)) {
    kind = 'PSG';
    kindDetected = true;
  } else {
    warnings.push('検査種別を判定できませんでした（PGとして扱います）');
  }

  // --- 実施年月日 ---
  let examDate = '';
  const dm = /(?:測定日|検査日|実施日|検査実施日)\s*:?\s*(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/.exec(text);
  if (dm) {
    examDate = `${dm[1]}-${pad2(Number(dm[2]))}-${pad2(Number(dm[3]))}`;
  } else {
    const dm2 = /(?:測定日|検査日|実施日)\s*:?\s*(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(text);
    if (dm2) examDate = `${dm2[1]}-${pad2(Number(dm2[2]))}-${pad2(Number(dm2[3]))}`;
  }
  if (!examDate) warnings.push('実施年月日を抽出できませんでした');

  // --- 無呼吸低呼吸指数（RDI / AHI / REI） ---
  let ahi = '';
  const am = /\b(?:RDI|AHI|REI)\s*:?\s*([\d.]+)\s*回\s*\/\s*時/.exec(text);
  if (am) {
    ahi = am[1];
  } else {
    const am2 = /\b(?:RDI|AHI|REI)\s*:?\s*([\d.]+)/.exec(text) || /結果\s*:\s*([\d.]+)/.exec(text);
    if (am2) ahi = am2[1];
  }
  if (!ahi) warnings.push('無呼吸低呼吸指数を抽出できませんでした');

  // --- ESS ---
  let ess = '';
  const em = /ESS\s*:?\s*(\d{1,2})/.exec(text);
  if (em) ess = em[1];
  if (!ess) warnings.push('ESSを抽出できませんでした');

  // --- 所見（コメント欄の1行目。仰向き別の行は除外） ---
  let finding =
    lines.find((l) => /回\s*\/\s*時/.test(l) && /1時間当たり/.test(l) && !/仰向き/.test(l)) || '';
  if (!finding && ahi) {
    finding = `${ahi} 回/時:1時間当たりに発生する閉塞性無呼吸・低呼吸の回数`;
    warnings.push('所見行が見つからないため、指数から所見文を生成しました');
  }

  // --- 最低SpO2 ---
  let minSpo2 = '';
  const sm = /([\d.]+)\s*%\s*:?\s*最低酸素飽和度/.exec(text);
  if (sm) minSpo2 = sm[1];

  // --- 患者名（照合用） ---
  let patientName = '';
  const nm = /患者名\s*:?\s*(\S.*)$/m.exec(text);
  if (nm) patientName = nm[1].trim();

  return { kind, kindDetected, examDate, ahi, ess, finding, minSpo2, patientName, warnings };
}

/** 無呼吸低呼吸指数コメント用の値（整数丸め） */
export function ahiForComment(ahi: string): string {
  const n = Number(ahi);
  if (!isFinite(n) || ahi === '') return '';
  return String(Math.round(n));
}

/** 算定日の自覚症状コメントの既定文 */
export function buildSymptomText(ess: string): string {
  if (!ess) return '';
  return `ESS (Epworth Sleepiness Scale): ${ess} / 24点`;
}

// --- 「療法の継続が可能であると認める理由」テンプレート ---
// 通知(4)「当該治療の開始後最長2月間の治療状況を評価し、当該療法の継続が可能であると
// 認められる症例についてのみ、引き続き算定の対象とする」に対応する記載事項。
// = 治療前の重症度ではなく「開始後の治療状況の評価結果」を書く欄。
export type ContinuationTemplate = { id: string; label: string; text: string; note: string };

export const CONTINUATION_TEMPLATES: ContinuationTemplate[] = [
  {
    id: 'adherence',
    label: '使用状況＋自覚症状の改善（推奨）',
    text:
      'CPAP装着により日中の傾眠等の自覚症状の改善を認め、1日平均使用時間◯.◯時間と良好な使用状況が得られているため',
    note: '令和8年度改定で1日平均使用時間が算定可否要件になった趣旨に最も整合。◯は実績値に置換。',
  },
  {
    id: 'symptom',
    label: '無呼吸の解消＋日常生活支障の軽減',
    text:
      'CPAPをつけての睡眠で呼吸停止が解消し、自覚症状も改善されている。日中の傾眠など日常生活の支障が軽減するため、継続治療を行っている',
    note: '兵庫県保険医協会 保険請求Q&Aの記載例。使用時間に触れないので、加算算定時は上の定型文を推奨。',
  },
  {
    id: 'psg',
    label: 'CPAP下PSGで睡眠段階が正常化した症例',
    text:
      'CPAP療法により睡眠ポリグラフィー上の睡眠分断が消失し睡眠段階が正常化、熟睡感が得られ日中の傾眠も軽減しているため',
    note: 'CPAP装着下でPSGを再評価した症例に限る。実施していない場合は使用しないこと。',
  },
];

export type DateFormat = 'wareki' | 'seireki';

export type CpapCommentInput = {
  firstDateIso: string; // 一連の治療期間における初回の指導管理年月日
  examDateIso: string; // 睡眠ポリグラフィー実施年月日
  ahiValue: string; // 直近の無呼吸低呼吸指数（コメント値）
  finding: string; // 睡眠ポリグラフィー上の所見
  symptom: string; // 算定日の自覚症状
  continuation: string; // 療法の継続が可能であると認める理由（空なら出力しない）
  dateFormat: DateFormat;
};

export type CpapComment = {
  key: string;
  label: string; // コメント項目名（デジカルで選択する項目）
  sep: string; // 項目名と値の区切り（カルテ転記用の全文コピーで使用）
  value: string;
};

function fmtDate(iso: string, f: DateFormat): string {
  if (!iso) return '';
  return f === 'wareki' ? toWareki(iso) : iso;
}

export function buildCpapComments(input: CpapCommentInput): CpapComment[] {
  const out: CpapComment[] = [
    {
      key: 'firstDate',
      label: '一連の治療期間における初回の指導管理年月日（在宅持続陽圧呼吸療法指導管理料）',
      sep: '：',
      value: fmtDate(input.firstDateIso, input.dateFormat),
    },
    {
      key: 'ahi',
      label: '直近の無呼吸低呼吸指数（在宅持続陽圧呼吸療法指導管理料）',
      sep: '：',
      value: input.ahiValue,
    },
    {
      key: 'finding',
      label: '睡眠ポリグラフィー上の所見（在宅持続陽圧呼吸療法指導管理料）',
      sep: '；',
      value: input.finding,
    },
    {
      key: 'examDate',
      label: '睡眠ポリグラフィー実施年月日（在宅持続陽圧呼吸療法指導管理料）',
      sep: '：',
      value: fmtDate(input.examDateIso, input.dateFormat),
    },
    {
      key: 'symptom',
      label: '算定日の自覚症状（在宅持続陽圧呼吸療法指導管理料）',
      sep: '；',
      value: input.symptom,
    },
  ];
  if (input.continuation.trim()) {
    out.push({
      key: 'continuation',
      label: '療法の継続が可能であると認める理由（在宅持続陽圧呼吸療法指導管理料）',
      sep: '；',
      value: input.continuation.trim(),
    });
  }
  return out;
}

/** カルテ／メモ貼付用の全文 */
export function commentsToText(items: CpapComment[]): string {
  return items
    .filter((i) => i.value)
    .map((i) => `${i.label}${i.sep}${i.value}`)
    .join('\n');
}
