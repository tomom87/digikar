// 初期搭載薬剤（gm-katayama-clinic.com/medication_for_childeren 準拠）
// 体重10kg時に当該ページの記載と一致するよう調整。

export const DEFAULT_DRUGS = [
  {
    id: 'calonal',
    name: 'カロナール細粒20%',
    enabled: true,
    mode: 'weight',
    template: 'カロナール細粒20%　1回{dose}　頓用（6時間以上空ける、1日最大4回）',
    weight: {
      mgPerKg: 10,
      per: 'dose',
      productMgPerG: 200,
      roundUnit: 0.05,
      maxDoseAdultMg: 500,
      maxDoseAdultPer: 'dose'
    }
  },
  {
    id: 'asverin',
    name: 'アスベリン散10%',
    enabled: true,
    mode: 'weight',
    template: 'アスベリン散10%　1日{dose}　分3 毎食後',
    weight: {
      mgPerKg: 2,
      per: 'day',
      productMgPerG: 100,
      roundUnit: 0.05,
      maxDoseAdultMg: 60,
      maxDoseAdultPer: 'day'
    }
  },
  {
    id: 'mucodyne',
    name: 'ムコダインDS50%',
    enabled: true,
    mode: 'weight',
    template: 'ムコダインDS50%　1日{dose}　分3 毎食後',
    weight: {
      mgPerKg: 30,
      per: 'day',
      productMgPerG: 500,
      roundUnit: 0.05,
      maxDoseAdultMg: 1500,
      maxDoseAdultPer: 'day'
    }
  },
  {
    id: 'miyabm',
    name: 'ミヤBM細粒',
    enabled: true,
    mode: 'weight',
    template: 'ミヤBM細粒　1日{dose}　分3 毎食後',
    weight: {
      mgPerKg: 75,
      per: 'day',
      productMgPerG: 1000,
      roundUnit: 0.05,
      maxDoseAdultMg: null,
      maxDoseAdultPer: 'day'
    }
  },
  {
    id: 'nauzelin',
    name: 'ナウゼリンドライシロップ1%',
    enabled: true,
    mode: 'weight',
    template: 'ナウゼリンDS1%　1日{dose}　分3 毎食前',
    weight: {
      mgPerKg: 1,
      per: 'day',
      productMgPerG: 10,
      roundUnit: 0.05,
      maxDoseAdultMg: 30,
      maxDoseAdultPer: 'day'
    }
  },
  {
    id: 'hokunalin',
    name: 'ホクナリンテープ',
    enabled: true,
    mode: 'age',
    template: 'ホクナリンテープ{dose}　1日1回 胸・背・上腕いずれかに貼付',
    age: {
      table: [
        { minMonths: 6,   maxMonths: 35,   doseLabel: '0.5mg' },
        { minMonths: 36,  maxMonths: 107,  doseLabel: '1mg' },
        { minMonths: 108, maxMonths: null, doseLabel: '2mg' }
      ],
      unsuitableMessage: '適応外（6か月未満）'
    }
  },
  {
    id: 'clemastine',
    name: 'クレマスチンDS',
    enabled: true,
    mode: 'age',
    template: 'クレマスチンDS　1日{dose}　分2 朝・就寝前',
    age: {
      table: [
        { minMonths: 12, maxMonths: 35,  doseLabel: '0.4g' },
        { minMonths: 36, maxMonths: 59,  doseLabel: '0.5g' },
        { minMonths: 60, maxMonths: 95,  doseLabel: '0.7g' },
        { minMonths: 96, maxMonths: null, doseLabel: '1.0g' }
      ],
      unsuitableMessage: '適応外（1歳未満）'
    }
  }
];

const STORAGE_KEY = 'pediatric_drugs_v1';

export async function loadDrugs() {
  try {
    const result = await chrome.storage.sync.get(STORAGE_KEY);
    if (result && Array.isArray(result[STORAGE_KEY]) && result[STORAGE_KEY].length > 0) {
      return result[STORAGE_KEY];
    }
  } catch (e) {
    // fallthrough
  }
  return JSON.parse(JSON.stringify(DEFAULT_DRUGS));
}

export async function saveDrugs(drugs) {
  await chrome.storage.sync.set({ [STORAGE_KEY]: drugs });
}

export async function resetDrugs() {
  await chrome.storage.sync.remove(STORAGE_KEY);
}

// ===== 年齢・日付ユーティリティ =====

export function parseBirth(birthDate) {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split('-').map((s) => parseInt(s, 10));
  const dt = new Date(y, m - 1, d);
  return isNaN(dt.getTime()) ? null : dt;
}

export function calcAgeMonths(birthDate, today = new Date()) {
  const b = parseBirth(birthDate);
  if (!b) return null;
  if (b > today) return null;
  let months = (today.getFullYear() - b.getFullYear()) * 12 + (today.getMonth() - b.getMonth());
  if (today.getDate() < b.getDate()) months -= 1;
  return months;
}

export function formatAgeShort(birthDate, today = new Date()) {
  const m = calcAgeMonths(birthDate, today);
  if (m == null) return '';
  if (m < 12) return `${m}か月`;
  const y = Math.floor(m / 12);
  const rem = m % 12;
  return rem === 0 ? `${y}歳（${m}か月）` : `${y}歳${rem}か月（${m}か月）`;
}

// ===== 計算ロジック =====

function floorTo(v, step) {
  return Math.floor(v / step + 1e-9) * step;
}

function fmtG(g) {
  return g.toFixed(2) + 'g';
}

function calcWeight(drug, weightKg) {
  const w = drug.weight || {};
  if (weightKg == null) {
    return placeholder(drug, '体重を入力してください');
  }
  const mgPerKg = Number(w.mgPerKg);
  const concentration = Number(w.productMgPerG);
  const roundUnit = Number(w.roundUnit) || 0.05;
  if (!isFinite(mgPerKg) || !isFinite(concentration) || concentration <= 0) {
    return placeholder(drug, '計算式が未設定です（設定画面で編集）');
  }
  const needMg = mgPerKg * weightKg;
  const rawG = needMg / concentration;
  const dose = floorTo(rawG, roundUnit);

  const warnings = [];
  const maxMg = Number(w.maxDoseAdultMg);
  if (isFinite(maxMg) && maxMg > 0 && needMg > maxMg) {
    const per = w.maxDoseAdultPer === 'dose' ? '1回' : '1日';
    warnings.push(`${per}量が成人量${maxMg}mgを超過`);
  }
  if (dose < roundUnit) {
    warnings.push(`最小処方単位（${roundUnit}g）未満`);
  }

  return {
    drugId: drug.id,
    label: drug.name,
    text: (drug.template || '{dose}').replace('{dose}', fmtG(dose)),
    warnings,
    unsuitable: dose < roundUnit
  };
}

function calcAge(drug, ageMonths) {
  if (ageMonths == null) {
    return placeholder(drug, '生年月日を入力してください');
  }
  const table = (drug.age && drug.age.table) || [];
  const entry = table.find((t) => {
    const min = Number(t.minMonths);
    const max = (t.maxMonths == null || t.maxMonths === '') ? null : Number(t.maxMonths);
    if (!isFinite(min)) return false;
    if (ageMonths < min) return false;
    if (max != null && ageMonths > max) return false;
    return true;
  });
  if (!entry) {
    const msg = (drug.age && drug.age.unsuitableMessage) || '適応外';
    return {
      drugId: drug.id,
      label: drug.name,
      text: `${drug.name}　${msg}`,
      warnings: [msg],
      unsuitable: true
    };
  }
  return {
    drugId: drug.id,
    label: drug.name,
    text: (drug.template || '{dose}').replace('{dose}', entry.doseLabel || ''),
    warnings: [],
    unsuitable: false
  };
}

function placeholder(drug, msg) {
  return { drugId: drug.id, label: drug.name, text: msg, warnings: [], unsuitable: true };
}

export function calcAllDoses(drugs, weightKg, ageMonths) {
  return drugs
    .filter((d) => d.enabled !== false)
    .map((d) => (d.mode === 'age' ? calcAge(d, ageMonths) : calcWeight(d, weightKg)));
}

export function globalAlerts(weightKg, ageMonths) {
  const alerts = [];
  if (weightKg != null && weightKg < 5) alerts.push('体重5kg未満：乳児期につき個別判断要');
  if (weightKg != null && weightKg > 50) alerts.push('体重50kg超：成人量を超過しないよう注意');
  if (ageMonths != null && ageMonths < 6) alerts.push('6か月未満：適応外薬剤がある可能性');
  return alerts;
}
