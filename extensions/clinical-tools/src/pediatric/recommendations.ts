import { calcAgeMonths, parseBirth, todayJstYmd } from './utils';

type Milestone = {
  vaccineName: string;
  doseLabel: string; // '1回目' | '追加' | '1期' など。空文字なら無し
  atMonthMin: number;
  atMonthMax: number;
  category: 'routine' | 'voluntary';
  note?: string;
};

// 各ワクチンのマイルストーン（標準接種時期）
// ※五種混合導入後（2024-04〜）の標準スケジュールを基本とする
const MILESTONES: Milestone[] = [
  // 定期 - 乳児期
  { vaccineName: 'B型肝炎', doseLabel: '1回目', atMonthMin: 2, atMonthMax: 2, category: 'routine' },
  { vaccineName: 'B型肝炎', doseLabel: '2回目', atMonthMin: 3, atMonthMax: 3, category: 'routine' },
  { vaccineName: 'B型肝炎', doseLabel: '3回目', atMonthMin: 7, atMonthMax: 8, category: 'routine' },

  { vaccineName: 'ロタウイルス', doseLabel: '1回目', atMonthMin: 2, atMonthMax: 3, category: 'routine', note: '初回は生後14週6日まで' },
  { vaccineName: 'ロタウイルス', doseLabel: '2回目', atMonthMin: 3, atMonthMax: 4, category: 'routine' },
  { vaccineName: 'ロタウイルス', doseLabel: '3回目', atMonthMin: 4, atMonthMax: 7, category: 'routine', note: '5価のみ。生後224日まで' },

  { vaccineName: '五種混合', doseLabel: '初回1回目', atMonthMin: 2, atMonthMax: 7, category: 'routine' },
  { vaccineName: '五種混合', doseLabel: '初回2回目', atMonthMin: 3, atMonthMax: 8, category: 'routine' },
  { vaccineName: '五種混合', doseLabel: '初回3回目', atMonthMin: 4, atMonthMax: 12, category: 'routine' },
  { vaccineName: '五種混合', doseLabel: '追加', atMonthMin: 12, atMonthMax: 17, category: 'routine' },

  { vaccineName: '小児肺炎球菌', doseLabel: '初回1回目', atMonthMin: 2, atMonthMax: 7, category: 'routine' },
  { vaccineName: '小児肺炎球菌', doseLabel: '初回2回目', atMonthMin: 3, atMonthMax: 8, category: 'routine' },
  { vaccineName: '小児肺炎球菌', doseLabel: '初回3回目', atMonthMin: 4, atMonthMax: 12, category: 'routine' },
  { vaccineName: '小児肺炎球菌', doseLabel: '追加', atMonthMin: 12, atMonthMax: 15, category: 'routine' },

  { vaccineName: 'BCG', doseLabel: '', atMonthMin: 5, atMonthMax: 7, category: 'routine', note: '1歳に至るまで' },

  // 定期 - 1歳以降
  { vaccineName: 'MR', doseLabel: '1期', atMonthMin: 12, atMonthMax: 23, category: 'routine' },
  { vaccineName: 'MR', doseLabel: '2期', atMonthMin: 60, atMonthMax: 83, category: 'routine', note: '年長相当' },

  { vaccineName: '水痘', doseLabel: '1回目', atMonthMin: 12, atMonthMax: 15, category: 'routine' },
  { vaccineName: '水痘', doseLabel: '2回目', atMonthMin: 18, atMonthMax: 35, category: 'routine' },

  { vaccineName: '日本脳炎', doseLabel: '1期初回1', atMonthMin: 36, atMonthMax: 47, category: 'routine' },
  { vaccineName: '日本脳炎', doseLabel: '1期初回2', atMonthMin: 36, atMonthMax: 47, category: 'routine' },
  { vaccineName: '日本脳炎', doseLabel: '1期追加', atMonthMin: 48, atMonthMax: 59, category: 'routine' },
  { vaccineName: '日本脳炎', doseLabel: '2期', atMonthMin: 108, atMonthMax: 144, category: 'routine', note: '9-12歳' },

  { vaccineName: 'HPV', doseLabel: '1回目', atMonthMin: 132, atMonthMax: 192, category: 'routine', note: '小6〜高1' },
  { vaccineName: 'HPV', doseLabel: '2回目', atMonthMin: 132, atMonthMax: 192, category: 'routine' },
  { vaccineName: 'HPV', doseLabel: '3回目', atMonthMin: 132, atMonthMax: 192, category: 'routine' },

  // 任意
  { vaccineName: 'おたふくかぜ', doseLabel: '1回目', atMonthMin: 12, atMonthMax: 23, category: 'voluntary', note: '〇〇区助成4,000円（1歳〜2歳）' },
  { vaccineName: 'おたふくかぜ', doseLabel: '2回目', atMonthMin: 60, atMonthMax: 83, category: 'voluntary', note: '年長相当' },
  { vaccineName: '三種混合（DPT）追加', doseLabel: '', atMonthMin: 60, atMonthMax: 83, category: 'voluntary', note: '就学前、任意' },
  { vaccineName: '髄膜炎菌', doseLabel: '', atMonthMin: 24, atMonthMax: 240, category: 'voluntary', note: '2歳以上、任意' },
];

// インフルエンザは季節性なので別扱い
function influRecommendations(ageMonths: number, today: Date): string[] {
  const out: string[] = [];
  const m = today.getMonth() + 1; // 1-12
  const inSeason = m >= 10 || m === 1;
  const approachingSeason = m >= 7 && m <= 9; // 7〜9月

  if (ageMonths >= 6) {
    if (inSeason) {
      out.push(
        ageMonths < 156 // 13歳未満（およそ156か月）
          ? '・インフルエンザ（不活化）：6か月〜12歳は2回、13歳以上は1回（〇〇区助成3,000円/回・10/1〜1/31）'
          : '・インフルエンザ（不活化）：1回（〇〇区助成3,000円/回・10/1〜1/31）',
      );
    } else if (approachingSeason) {
      out.push('・インフルエンザ（不活化）：10月開始予定（〇〇区助成3,000円/回・10/1〜1/31）');
    }
  }
  if (ageMonths >= 24) {
    if (inSeason) {
      out.push('・インフルエンザ（フルミスト経鼻生）：1回（〇〇区助成6,000円/回・10/1〜1/31）');
    } else if (approachingSeason) {
      out.push('・インフルエンザ（フルミスト経鼻生）：10月開始予定（〇〇区助成6,000円/回）');
    }
  }
  return out;
}

function ageLabel(ageMonths: number): string {
  if (ageMonths < 12) return `${ageMonths}か月`;
  const y = Math.floor(ageMonths / 12);
  const rem = ageMonths % 12;
  return rem === 0 ? `${y}歳` : `${y}歳${rem}か月`;
}

function fmtMonth(m: number): string {
  if (m < 12) return `${m}か月`;
  const y = Math.floor(m / 12);
  const rem = m % 12;
  return rem === 0 ? `${y}歳` : `${y}歳${rem}か月`;
}

function fmtRange(min: number, max: number): string {
  if (min === max) return fmtMonth(min);
  return `${fmtMonth(min)}〜${fmtMonth(max)}`;
}

export function buildNextRecommendText(birthDate: string, today: Date = new Date()): string {
  const ageMonths = calcAgeMonths(birthDate, today);
  const ymd = todayJstYmd();
  if (ageMonths == null || !parseBirth(birthDate)) {
    return `次回接種推奨（${ymd}時点）\n生年月日が未入力です`;
  }

  // 「現在推奨」: 標準接種時期の窓に現在月齢が入っている、もしくは超過していない任意接種
  // 「今後の予定」: 24か月以内に到達予定
  // 前提: 今までの定期接種は完了済みとして扱う
  const current: string[] = [];
  const upcoming: string[] = [];

  for (const ms of MILESTONES) {
    if (ms.category === 'routine' && ms.atMonthMax < ageMonths) {
      // 定期で時期を超過 → 完了済みとみなしスキップ
      continue;
    }
    const inWindow = ageMonths >= ms.atMonthMin && ageMonths <= ms.atMonthMax;
    const isPast = ms.atMonthMax < ageMonths; // 任意のみ。定期は上で除外済
    const isFuture = ms.atMonthMin > ageMonths;

    const label =
      `・${ms.vaccineName}${ms.doseLabel ? '（' + ms.doseLabel + '）' : ''}` +
      `：標準${fmtRange(ms.atMonthMin, ms.atMonthMax)}` +
      (ms.category === 'voluntary' ? '・任意' : '') +
      (ms.note ? `／${ms.note}` : '');

    if (inWindow) {
      current.push(label);
    } else if (isFuture && ms.atMonthMin <= ageMonths + 24) {
      upcoming.push(label);
    } else if (isPast && ms.category === 'voluntary' && ms.atMonthMax + 12 >= ageMonths) {
      // 任意で直近1年以内に時期が過ぎた分はキャッチアップ候補として残す
      current.push(`${label}（時期超過・キャッチアップ要否要相談）`);
    }
  }

  // インフル季節推奨
  const seasonal = influRecommendations(ageMonths, today);

  const lines: string[] = [];
  lines.push(`次回接種推奨（${ymd}時点、患者${ageLabel(ageMonths)}）`);
  lines.push('※前提: 母子手帳未確認のため、現在月齢までの定期接種は完了済みと仮定');
  lines.push('');
  if (current.length > 0) {
    lines.push('【現在推奨（標準時期内）】');
    lines.push(...current);
  }
  if (seasonal.length > 0) {
    if (current.length > 0) lines.push('');
    lines.push('【季節性】');
    lines.push(...seasonal);
  }
  if (upcoming.length > 0) {
    if (current.length > 0 || seasonal.length > 0) lines.push('');
    lines.push('【今後の予定（24か月以内）】');
    lines.push(...upcoming);
  }
  if (current.length === 0 && upcoming.length === 0 && seasonal.length === 0) {
    lines.push('該当する推奨ワクチンはありません');
  }

  return lines.join('\n');
}
