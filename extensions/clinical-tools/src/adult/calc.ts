import type { CommonInput } from './types';

export function num(v: string): number | null {
  if (v == null || v === '') return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

export type Derived = {
  bmi: number | null;
  bmiCategory: string;
  egfr: number | null;
  egfrStage: string;
  crcl: number | null;
  bsa: number | null;
};

export function bmiCategory(bmi: number): string {
  if (bmi < 18.5) return '低体重';
  if (bmi < 25) return '標準';
  if (bmi < 30) return '過体重';
  return '肥満';
}

export function egfrStage(egfr: number): string {
  if (egfr >= 90) return 'G1';
  if (egfr >= 60) return 'G2';
  if (egfr >= 45) return 'G3a';
  if (egfr >= 30) return 'G3b';
  if (egfr >= 15) return 'G4';
  return 'G5';
}

export function calcDerived(c: CommonInput): Derived {
  const age = num(c.age);
  const h = num(c.heightCm);
  const w = num(c.weightKg);
  const cr = num(c.cr);

  let bmi: number | null = null;
  let bmiCat = '';
  if (h != null && w != null && h > 0) {
    const m = h / 100;
    bmi = w / (m * m);
    bmiCat = bmiCategory(bmi);
  }

  let egfr: number | null = null;
  let stage = '';
  if (age != null && cr != null && cr > 0 && c.sex) {
    const base = 194 * Math.pow(cr, -1.094) * Math.pow(age, -0.287);
    egfr = c.sex === 'F' ? base * 0.739 : base;
    stage = egfrStage(egfr);
  }

  let crcl: number | null = null;
  if (age != null && w != null && cr != null && cr > 0 && c.sex) {
    const base = ((140 - age) * w) / (72 * cr);
    crcl = c.sex === 'F' ? base * 0.85 : base;
  }

  let bsa: number | null = null;
  if (h != null && w != null && h > 0 && w > 0) {
    bsa = 0.007184 * Math.pow(h, 0.725) * Math.pow(w, 0.425);
  }

  return {
    bmi,
    bmiCategory: bmiCat,
    egfr,
    egfrStage: stage,
    crcl,
    bsa,
  };
}

export function fmt(n: number | null, digits = 1, suffix = ''): string {
  if (n == null) return '—';
  return n.toFixed(digits) + suffix;
}
