import { floorTo } from './utils';

export type DoseLine = {
  drugId: string;
  label: string;
  text: string;
  warnings: string[];
  unsuitable?: boolean;
};

export const DRUG_IDS = [
  'calonal',
  'asverin',
  'mucodyne',
  'miyabm',
  'nauzelin',
  'hokunalin',
  'clemastine',
] as const;
export type DrugId = (typeof DRUG_IDS)[number];

const ROUND_UNIT = 0.05;

function fmtG(g: number): string {
  return g.toFixed(2) + 'g';
}

// ===== 体重ベース薬剤 =====

function calcCalonal(weightKg: number): DoseLine {
  // 10 mg/kg/回, 製剤濃度 200 mg/g（細粒20%）, 成人量 500 mg/回
  const necessaryMg = 10 * weightKg;
  const dose = floorTo(necessaryMg / 200, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 500) warnings.push('1回量が成人量500mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'calonal',
    label: 'カロナール細粒20%',
    text: `カロナール細粒20%　1回${fmtG(dose)}　頓用（6時間以上空ける、1日最大4回）`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcAsverin(weightKg: number): DoseLine {
  // 2 mg/kg/日, 製剤濃度 100 mg/g, 成人量 60 mg/日
  const necessaryMg = 2 * weightKg;
  const dose = floorTo(necessaryMg / 100, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 60) warnings.push('1日量が成人量60mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'asverin',
    label: 'アスベリン散10%',
    text: `アスベリン散10%　1日${fmtG(dose)}　分3 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcMucodyne(weightKg: number): DoseLine {
  // 30 mg/kg/日, 製剤濃度 500 mg/g, 成人量 1500 mg/日
  const necessaryMg = 30 * weightKg;
  const dose = floorTo(necessaryMg / 500, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 1500) warnings.push('1日量が成人量1500mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'mucodyne',
    label: 'ムコダインDS50%',
    text: `ムコダインDS50%　1日${fmtG(dose)}　分3 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcMiyaBM(weightKg: number): DoseLine {
  // 75 mg/kg/日, 製剤濃度 1000 mg/g, 成人量上限なし
  const necessaryMg = 75 * weightKg;
  const dose = floorTo(necessaryMg / 1000, ROUND_UNIT);
  const warnings: string[] = [];
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'miyabm',
    label: 'ミヤBM細粒',
    text: `ミヤBM細粒　1日${fmtG(dose)}　分3 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcNauzelin(weightKg: number): DoseLine {
  // 1 mg/kg/日, 製剤濃度 10 mg/g（DS1%）, 成人量 30 mg/日
  const necessaryMg = 1 * weightKg;
  const dose = floorTo(necessaryMg / 10, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 30) warnings.push('1日量が成人量30mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'nauzelin',
    label: 'ナウゼリンドライシロップ1%',
    text: `ナウゼリンDS1%　1日${fmtG(dose)}　分3 毎食前`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

// ===== 年齢ベース薬剤 =====

function calcHokunalin(ageMonths: number | null): DoseLine {
  if (ageMonths == null) {
    return {
      drugId: 'hokunalin',
      label: 'ホクナリンテープ',
      text: '生年月日を入力してください',
      warnings: [],
      unsuitable: true,
    };
  }
  if (ageMonths < 6) {
    return {
      drugId: 'hokunalin',
      label: 'ホクナリンテープ',
      text: 'ホクナリンテープ　適応外（6か月未満）',
      warnings: ['6か月未満は適応外'],
      unsuitable: true,
    };
  }
  let label: string;
  if (ageMonths < 36) label = '0.5mg';
  else if (ageMonths < 108) label = '1mg';
  else label = '2mg';
  return {
    drugId: 'hokunalin',
    label: 'ホクナリンテープ',
    text: `ホクナリンテープ${label}　1日1回 胸・背・上腕いずれかに貼付`,
    warnings: [],
  };
}

function calcClemastine(ageMonths: number | null): DoseLine {
  if (ageMonths == null) {
    return {
      drugId: 'clemastine',
      label: 'クレマスチンDS',
      text: '生年月日を入力してください',
      warnings: [],
      unsuitable: true,
    };
  }
  if (ageMonths < 12) {
    return {
      drugId: 'clemastine',
      label: 'クレマスチンDS',
      text: 'クレマスチンDS　適応外（1歳未満）',
      warnings: ['1歳未満は適応外'],
      unsuitable: true,
    };
  }
  let label: string;
  if (ageMonths < 36) label = '0.4g';
  else if (ageMonths < 60) label = '0.5g';
  else if (ageMonths < 96) label = '0.7g';
  else label = '1.0g';
  return {
    drugId: 'clemastine',
    label: 'クレマスチンDS',
    text: `クレマスチンDS　1日${label}　分2 朝・就寝前`,
    warnings: [],
  };
}

export function calcAllDoses(weightKg: number | null, ageMonths: number | null): DoseLine[] {
  const w = weightKg && weightKg > 0 ? weightKg : null;
  return [
    w ? calcCalonal(w) : placeholder('calonal', 'カロナール細粒20%'),
    w ? calcAsverin(w) : placeholder('asverin', 'アスベリン散10%'),
    w ? calcMucodyne(w) : placeholder('mucodyne', 'ムコダインDS50%'),
    w ? calcMiyaBM(w) : placeholder('miyabm', 'ミヤBM細粒'),
    w ? calcNauzelin(w) : placeholder('nauzelin', 'ナウゼリンドライシロップ1%'),
    calcHokunalin(ageMonths),
    calcClemastine(ageMonths),
  ];
}

function placeholder(id: string, label: string): DoseLine {
  return {
    drugId: id,
    label,
    text: '体重を入力してください',
    warnings: [],
    unsuitable: true,
  };
}

export function globalAlerts(weightKg: number | null, ageMonths: number | null): string[] {
  const alerts: string[] = [];
  if (weightKg != null && weightKg < 5) alerts.push('体重5kg未満：乳児期につき個別判断要');
  if (weightKg != null && weightKg > 50) alerts.push('体重50kg超：成人量を超過しないよう注意');
  if (ageMonths != null && ageMonths < 6) alerts.push('6か月未満：適応外薬剤がある可能性');
  return alerts;
}
