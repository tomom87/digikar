import { calcAgeDays, calcAgeMonths, calcAgeYears, parseBirth } from './utils';

export type Subsidy =
  | { available: false; reason?: string }
  | {
      available: true;
      label: string;
      eligible: (birthDate: string, today: Date) => SubsidyResult;
      source?: string;
    };

export type SubsidyResult =
  | { status: 'eligible'; note?: string }
  | { status: 'ineligible'; reason: string }
  | { status: 'out_of_period'; reason: string };

export type Vaccine = {
  id: string;
  name: string;
  category: 'routine' | 'voluntary';
  schedule?: string;
  dosesTotal?: number;
  standardMonthsLabel?: string;
  // 標準的な「次に接種推奨されるべき下限月齢」
  recommendStartMonth?: number;
  // 期限（月齢で打ち切り。これを過ぎたら定期対象外、または推奨範囲外）
  deadlineMonth?: number;
  // ロタ等の特殊期限（生後日数）
  deadlineDays?: number;
  alertNote?: string;
  subsidy: Subsidy;
};

const SUBSIDY_OTAFUKU: Subsidy = {
  available: true,
  label: '助成あり 4,000円',
  source: 'https://www.city.adachi.tokyo.jp/hoken/otafuku.html',
  eligible: (birthDate, today) => {
    const birth = parseBirth(birthDate);
    if (!birth) return { status: 'ineligible', reason: '生年月日未入力' };
    const ageMonths = calcAgeMonths(birthDate, today) ?? -1;
    const minBirth = new Date(2022, 3, 2); // 令和4年4月2日
    if (birth < minBirth) {
      return { status: 'ineligible', reason: '生年月日令和4年4月2日以降が対象' };
    }
    if (ageMonths < 12 || ageMonths >= 24) {
      return { status: 'ineligible', reason: '1歳〜2歳未満が対象' };
    }
    return { status: 'eligible', note: '1歳の誕生日前日〜2歳の誕生日前日まで（1回分）' };
  },
};

function inInfluPeriod(today: Date): boolean {
  // 10/1〜1/31
  const m = today.getMonth() + 1;
  const d = today.getDate();
  if (m === 10 || m === 11 || m === 12) return true;
  if (m === 1) return true;
  if (m === 2 && d === 0) return false;
  return false;
}

const SUBSIDY_INFLU_INACT: Subsidy = {
  available: true,
  label: '助成あり 3,000円/回',
  source: 'https://www.city.adachi.tokyo.jp/hoken/kodomo-influenza.html',
  eligible: (birthDate, today) => {
    const ageMonths = calcAgeMonths(birthDate, today);
    if (ageMonths == null) return { status: 'ineligible', reason: '生年月日未入力' };
    if (ageMonths < 6) return { status: 'ineligible', reason: '生後6か月未満は対象外' };
    const ageYears = Math.floor(ageMonths / 12);
    if (ageYears > 18) return { status: 'ineligible', reason: '高校3年相当を超過' };
    if (!inInfluPeriod(today)) {
      return { status: 'out_of_period', reason: '助成期間: 10/1〜1/31' };
    }
    return { status: 'eligible', note: '6か月〜高3相当（13歳未満は2回、それ以上は1回）' };
  },
};

const SUBSIDY_INFLU_FLUMIST: Subsidy = {
  available: true,
  label: '助成あり 6,000円/回',
  eligible: (birthDate, today) => {
    const ageYears = calcAgeYears(birthDate, today);
    if (ageYears == null) return { status: 'ineligible', reason: '生年月日未入力' };
    if (ageYears < 2) return { status: 'ineligible', reason: '2歳未満は対象外' };
    if (ageYears > 18) return { status: 'ineligible', reason: '高校3年相当を超過' };
    if (!inInfluPeriod(today)) {
      return { status: 'out_of_period', reason: '助成期間: 10/1〜1/31' };
    }
    return { status: 'eligible', note: '2歳〜高3相当（1回）' };
  },
};

const SUBSIDY_NONE_ROUTINE: Subsidy = { available: false, reason: '定期接種（公費）' };
const SUBSIDY_NONE: Subsidy = { available: false };

export const VACCINES_ROUTINE: Vaccine[] = [
  {
    id: 'hepb',
    name: 'B型肝炎',
    category: 'routine',
    schedule: '計3回。1→2回目は4週以上、1→3回目は20-24週',
    dosesTotal: 3,
    standardMonthsLabel: '標準2,3,7-8か月',
    recommendStartMonth: 2,
    deadlineMonth: 12,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'rota',
    name: 'ロタウイルス',
    category: 'routine',
    schedule: '1価ロタリックス（経口2回）または5価ロタテック（経口3回）',
    standardMonthsLabel: '初回14週6日まで',
    recommendStartMonth: 2,
    deadlineDays: 224,
    alertNote: '初回は生後14週6日（104日）まで。完了は5価224日／1価168日まで',
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'hib',
    name: 'ヒブ',
    category: 'routine',
    schedule: '3+1回（初回3回・追加1回）',
    standardMonthsLabel: '2か月〜',
    recommendStartMonth: 2,
    deadlineMonth: 60,
    alertNote: '接種開始月齢で必要回数が変動',
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'pcv',
    name: '小児肺炎球菌',
    category: 'routine',
    schedule: '3+1回（初回3回・追加1回）',
    standardMonthsLabel: '2か月〜',
    recommendStartMonth: 2,
    deadlineMonth: 60,
    alertNote: '接種開始月齢で必要回数が変動',
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'penta',
    name: '五種混合（DPT-IPV-Hib）',
    category: 'routine',
    schedule: '3+1回（2024年4月〜開始児に推奨）',
    standardMonthsLabel: '2か月〜',
    recommendStartMonth: 2,
    deadlineMonth: 90,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'tetra',
    name: '四種混合（DPT-IPV）',
    category: 'routine',
    schedule: '3+1回。ヒブと並行（既に四種・ヒブ接種済の児）',
    standardMonthsLabel: '2か月〜',
    recommendStartMonth: 2,
    deadlineMonth: 90,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'bcg',
    name: 'BCG',
    category: 'routine',
    schedule: '1回',
    standardMonthsLabel: '標準5-7か月（1歳まで）',
    recommendStartMonth: 5,
    deadlineMonth: 12,
    alertNote: '1歳に至るまでに完了',
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'mr',
    name: 'MR（麻疹風疹）',
    category: 'routine',
    schedule: '2回（1期：1歳、2期：年長）',
    standardMonthsLabel: '1歳・年長',
    recommendStartMonth: 12,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'varicella',
    name: '水痘',
    category: 'routine',
    schedule: '2回（1歳・1歳半）',
    standardMonthsLabel: '12-15か月／18-23か月',
    recommendStartMonth: 12,
    deadlineMonth: 36,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'je',
    name: '日本脳炎',
    category: 'routine',
    schedule: '1期初回2回・追加1回・2期1回',
    standardMonthsLabel: '3歳・3歳・4歳・9歳',
    recommendStartMonth: 36,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
  {
    id: 'hpv',
    name: 'HPV',
    category: 'routine',
    schedule: '3回（小6〜高1女子・男子も対象）',
    standardMonthsLabel: '小6〜高1',
    recommendStartMonth: 11 * 12,
    subsidy: SUBSIDY_NONE_ROUTINE,
  },
];

export const VACCINES_VOLUNTARY: Vaccine[] = [
  {
    id: 'mumps',
    name: 'おたふくかぜ',
    category: 'voluntary',
    schedule: '推奨2回（1歳・年長）',
    subsidy: SUBSIDY_OTAFUKU,
  },
  {
    id: 'influ_inact',
    name: 'インフルエンザ（不活化）',
    category: 'voluntary',
    schedule: '6か月〜13歳未満は2回、以後1回',
    subsidy: SUBSIDY_INFLU_INACT,
  },
  {
    id: 'influ_flumist',
    name: 'インフルエンザ（フルミスト・経鼻生）',
    category: 'voluntary',
    schedule: '2歳〜18歳、1回',
    subsidy: SUBSIDY_INFLU_FLUMIST,
  },
  {
    id: 'covid_pediatric',
    name: '新型コロナ（小児）',
    category: 'voluntary',
    schedule: '実施時期・対象年齢に応じる',
    subsidy: SUBSIDY_NONE,
  },
  {
    id: 'hepa',
    name: 'A型肝炎',
    category: 'voluntary',
    schedule: '通常3回',
    subsidy: SUBSIDY_NONE,
  },
  {
    id: 'meningococcal',
    name: '髄膜炎菌',
    category: 'voluntary',
    schedule: '2歳〜、原則1回',
    subsidy: SUBSIDY_NONE,
  },
  {
    id: 'dpt_booster',
    name: '三種混合（DPT）追加接種',
    category: 'voluntary',
    schedule: '就学前などに任意で1回',
    subsidy: SUBSIDY_NONE,
  },
];

export type VaccineStatusKind =
  | 'completed'
  | 'in_progress'
  | 'recommended'
  | 'overdue'
  | 'future'
  | 'not_started';

export function judgeVaccineStatus(
  v: Vaccine,
  doses: string[],
  birthDate: string,
  today: Date,
): { kind: VaccineStatusKind; label: string } {
  const ageMonths = calcAgeMonths(birthDate, today);
  const ageDays = calcAgeDays(birthDate, today);
  const validDoses = doses.filter(Boolean);

  if (v.dosesTotal && validDoses.length >= v.dosesTotal) {
    return { kind: 'completed', label: '完了' };
  }

  if (v.id === 'rota' && ageDays != null && validDoses.length === 0 && ageDays > 104) {
    return { kind: 'overdue', label: '初回期限超過（生後104日まで）' };
  }
  if (v.deadlineDays != null && ageDays != null && ageDays > v.deadlineDays) {
    if (validDoses.length > 0 && (!v.dosesTotal || validDoses.length < v.dosesTotal)) {
      return { kind: 'overdue', label: `期限超過（生後${v.deadlineDays}日）` };
    }
    if (validDoses.length === 0) {
      return { kind: 'overdue', label: `期限超過（生後${v.deadlineDays}日）` };
    }
  }

  if (
    v.deadlineMonth != null &&
    ageMonths != null &&
    ageMonths > v.deadlineMonth &&
    (!v.dosesTotal || validDoses.length < v.dosesTotal)
  ) {
    return { kind: 'overdue', label: `期限超過（${v.deadlineMonth}か月超）` };
  }

  if (validDoses.length > 0) {
    return { kind: 'in_progress', label: `${validDoses.length}回接種済` };
  }

  if (
    v.recommendStartMonth != null &&
    ageMonths != null &&
    ageMonths >= v.recommendStartMonth
  ) {
    return { kind: 'recommended', label: '接種推奨時期' };
  }

  if (
    v.recommendStartMonth != null &&
    ageMonths != null &&
    ageMonths < v.recommendStartMonth
  ) {
    return { kind: 'future', label: `${v.recommendStartMonth}か月以降` };
  }

  return { kind: 'not_started', label: '未開始' };
}

export function statusPriority(kind: VaccineStatusKind): number {
  switch (kind) {
    case 'overdue':
      return 0;
    case 'recommended':
      return 1;
    case 'in_progress':
      return 2;
    case 'not_started':
      return 3;
    case 'future':
      return 4;
    case 'completed':
      return 5;
  }
}

export function isHpvCatchup(birthDate: string): boolean {
  const b = parseBirth(birthDate);
  if (!b) return false;
  // 1997-04-02〜2008-04-01生まれ女性が中心。男性は対象外。
  // ここでは生年月日のみで判定（性別は別途医師が確認）
  const from = new Date(1997, 3, 2);
  const to = new Date(2008, 3, 1);
  return b >= from && b <= to;
}

export const SUBSIDY_VERIFIED_DATE = '2026-05-08';

// ===== シリアライズ・パース（カルテsummary保存用） =====

export const VAX_BLOCK_START = '[PED_VAX v1]';
export const VAX_BLOCK_END = '[/PED_VAX]';

export type VaxState = {
  doses: Record<string, string[]>;
  pentaMode: 'penta' | 'tetra';
  rotaType: 'rotateq' | 'rotarix';
};

const ALL_VAX_IDS = [
  ...VACCINES_ROUTINE.map((v) => v.id),
  ...VACCINES_VOLUNTARY.map((v) => v.id),
];

export function serializeVaxState(state: VaxState): string {
  const lines: string[] = [];
  lines.push(VAX_BLOCK_START);
  lines.push(`# 小児予防接種歴（${new Date().toISOString().slice(0, 10)} 更新）`);
  lines.push(`mode: ${state.pentaMode}`);
  lines.push(`rota_type: ${state.rotaType}`);
  for (const id of ALL_VAX_IDS) {
    const arr = (state.doses[id] ?? []).filter(Boolean);
    lines.push(`${id}: ${arr.join(', ')}`);
  }
  lines.push(VAX_BLOCK_END);
  return lines.join('\n');
}

/**
 * テキスト全体から [PED_VAX v1]...[/PED_VAX] ブロックを取り出してパースする。
 * 厳密ブロックが無い場合、フォールバックでワクチン名をゆるくマッチして日付を抽出する（手書きsummary対応）。
 */
export function parseVaxState(text: string): { state: Partial<VaxState>; foundBlock: boolean } {
  const out: VaxState = { doses: {}, pentaMode: 'penta', rotaType: 'rotateq' };

  // 厳密ブロック
  const re = new RegExp(
    escapeRegex(VAX_BLOCK_START) + '([\\s\\S]*?)' + escapeRegex(VAX_BLOCK_END),
  );
  const m = re.exec(text);
  if (m) {
    const body = m[1];
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf(':');
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim();
      if (key === 'mode' && (val === 'penta' || val === 'tetra')) out.pentaMode = val;
      else if (key === 'rota_type' && (val === 'rotateq' || val === 'rotarix')) out.rotaType = val;
      else if (ALL_VAX_IDS.includes(key)) {
        out.doses[key] = val
          ? val.split(',').map((s) => normalizeDate(s.trim())).filter(Boolean)
          : [];
      }
    }
    return { state: out, foundBlock: true };
  }

  // フォールバック：ゆるパース（フリーテキストのsummaryを想定）
  const namePatterns: { id: string; patterns: RegExp[] }[] = [
    { id: 'hepb', patterns: [/B型肝炎|HepB|HBV/i] },
    { id: 'rota', patterns: [/ロタ|Rota/i] },
    { id: 'hib', patterns: [/ヒブ|Hib/i] },
    { id: 'pcv', patterns: [/小児肺炎球菌|PCV|プレベナー/i] },
    { id: 'penta', patterns: [/五種混合/] },
    { id: 'tetra', patterns: [/四種混合/] },
    { id: 'bcg', patterns: [/BCG/i] },
    { id: 'mr', patterns: [/MR\b|麻しん風しん|麻疹風疹/i] },
    { id: 'varicella', patterns: [/水痘|水ぼうそう|みずぼうそう/] },
    { id: 'je', patterns: [/日本脳炎/] },
    { id: 'hpv', patterns: [/HPV/i] },
    { id: 'mumps', patterns: [/おたふく|ムンプス|流行性耳下腺炎/] },
    { id: 'influ_inact', patterns: [/インフル.*不活化|不活化.*インフル|インフルエンザ$/i] },
    { id: 'influ_flumist', patterns: [/フルミスト|経鼻.*インフル/i] },
    { id: 'covid_pediatric', patterns: [/コロナ|COVID/i] },
    { id: 'hepa', patterns: [/A型肝炎|HepA|HAV/i] },
    { id: 'meningococcal', patterns: [/髄膜炎菌|Meningo/i] },
    { id: 'dpt_booster', patterns: [/三種混合|DPT/i] },
  ];

  const dateRe = /(\d{4})[/\-.年]\s*(\d{1,2})[/\-.月]\s*(\d{1,2})/g;
  // 行ごとにワクチン名と日付をマッチ
  for (const line of text.split(/\r?\n/)) {
    for (const p of namePatterns) {
      if (p.patterns.some((re) => re.test(line))) {
        const dates: string[] = [];
        let dm: RegExpExecArray | null;
        const lineRe = new RegExp(dateRe.source, 'g');
        while ((dm = lineRe.exec(line)) != null) {
          const y = dm[1];
          const mo = dm[2].padStart(2, '0');
          const d = dm[3].padStart(2, '0');
          dates.push(`${y}-${mo}-${d}`);
        }
        if (dates.length > 0) {
          const exist = out.doses[p.id] ?? [];
          out.doses[p.id] = [...exist, ...dates];
        }
        break; // 1行1ワクチン
      }
    }
  }
  const hasAny = Object.keys(out.doses).length > 0;
  return { state: out, foundBlock: hasAny };
}

function normalizeDate(s: string): string {
  if (!s) return '';
  // YYYY-MM-DD
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  // YYYY/MM/DD or YYYY.MM.DD
  m = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  // 令和/平成 などはここでは未対応
  return '';
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 既存サマリーテキストから接種歴ブロックのみを差し替えて返す。
 * 既存ブロックなしの場合は末尾に追加。
 */
export function spliceVaxBlock(currentSummary: string, newBlock: string): string {
  const re = new RegExp(
    escapeRegex(VAX_BLOCK_START) + '[\\s\\S]*?' + escapeRegex(VAX_BLOCK_END),
  );
  if (re.test(currentSummary)) {
    return currentSummary.replace(re, newBlock);
  }
  const sep = currentSummary && !currentSummary.endsWith('\n') ? '\n\n' : currentSummary ? '\n' : '';
  return currentSummary + sep + newBlock;
}
