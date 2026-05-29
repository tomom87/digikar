import { floorTo } from './utils';

export type DoseLine = {
  drugId: string;
  label: string;
  text: string;
  warnings: string[];
  unsuitable?: boolean;
};

export const DRUG_IDS = ['calonal', 'sawacillin', 'hokunalin', 'asverin', 'carbocisteine'] as const;
export type DrugId = (typeof DRUG_IDS)[number];

const ROUND_UNIT = 0.05;

function fmtG(g: number): string {
  return g.toFixed(2) + 'g';
}

function calcCalonal(weightKg: number): DoseLine {
  // 10 mg/kg/dose, 製剤濃度 500 mg/g
  const necessaryMg = 10 * weightKg;
  const theoreticalG = necessaryMg / 500;
  const dose = floorTo(theoreticalG, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 500) warnings.push('1回量が成人量500mgを超過する可能性');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'calonal',
    label: 'カロナール細粒50%',
    text: `カロナール細粒50%　1回${fmtG(dose)} 1日3回 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcSawacillin(weightKg: number): DoseLine {
  // 通常 20 mg/kg/日, 高用量 80 mg/kg/日, 製剤濃度 100 mg/g
  const normalMg = 20 * weightKg;
  const highMg = 80 * weightKg;
  const normalG = floorTo(normalMg / 100, ROUND_UNIT);
  const highG = floorTo(highMg / 100, ROUND_UNIT);
  const warnings: string[] = [];
  if (normalMg > 1500) warnings.push('1日量が成人量1500mgを超過');
  if (normalG < ROUND_UNIT) warnings.push('通常量が最小処方単位未満');
  return {
    drugId: 'sawacillin',
    label: 'サワシリン細粒10%',
    text: `サワシリン細粒10%　1日${fmtG(normalG)} 分3 毎食後 ※高用量療法は1日${fmtG(highG)} 分2-3`,
    warnings,
    unsuitable: normalG < ROUND_UNIT,
  };
}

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
  let mg: number;
  if (ageMonths < 36) mg = 0.5;
  else if (ageMonths < 108) mg = 1;
  else mg = 2;
  const label = mg === 0.5 ? '0.5mg' : mg === 1 ? '1mg' : '2mg';
  return {
    drugId: 'hokunalin',
    label: 'ホクナリンテープ',
    text: `ホクナリンテープ${label}　1日1回 胸・背・上腕いずれかに貼付`,
    warnings: [],
  };
}

function calcAsverin(weightKg: number): DoseLine {
  // 1 mg/kg/日, 製剤濃度 100 mg/g
  const necessaryMg = 1 * weightKg;
  const theoreticalG = necessaryMg / 100;
  const dose = floorTo(theoreticalG, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 60) warnings.push('1日量が成人量下限60mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'asverin',
    label: 'アスベリン散10%',
    text: `アスベリン散10%　1日${fmtG(dose)} 分3 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

function calcCarbocisteine(weightKg: number): DoseLine {
  // 30 mg/kg/日, 製剤濃度 500 mg/g
  const necessaryMg = 30 * weightKg;
  const theoreticalG = necessaryMg / 500;
  const dose = floorTo(theoreticalG, ROUND_UNIT);
  const warnings: string[] = [];
  if (necessaryMg > 1500) warnings.push('1日量が成人量1500mgを超過');
  if (dose < ROUND_UNIT) warnings.push('最小処方単位（0.05g）未満');
  return {
    drugId: 'carbocisteine',
    label: 'カルボシステイン細粒50%「ツルハラ」',
    text: `カルボシステイン細粒50%「ツルハラ」　1日${fmtG(dose)} 分3 毎食後`,
    warnings,
    unsuitable: dose < ROUND_UNIT,
  };
}

export function calcAllDoses(weightKg: number | null, ageMonths: number | null): DoseLine[] {
  const w = weightKg && weightKg > 0 ? weightKg : null;
  return [
    w ? calcCalonal(w) : placeholder('calonal', 'カロナール細粒50%'),
    w ? calcSawacillin(w) : placeholder('sawacillin', 'サワシリン細粒10%'),
    calcHokunalin(ageMonths),
    w ? calcAsverin(w) : placeholder('asverin', 'アスベリン散10%'),
    w ? calcCarbocisteine(w) : placeholder('carbocisteine', 'カルボシステイン細粒50%「ツルハラ」'),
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
  if (ageMonths != null && ageMonths < 6) alerts.push('6か月未満：ホクナリンは適応外');
  return alerts;
}
