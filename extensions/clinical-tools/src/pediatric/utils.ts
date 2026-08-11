export function parseBirth(birthDate: string): Date | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split('-').map((s) => parseInt(s, 10));
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return null;
  return dt;
}

export function calcAgeMonths(birthDate: string, today: Date = new Date()): number | null {
  const b = parseBirth(birthDate);
  if (!b) return null;
  if (b > today) return null;
  let months = (today.getFullYear() - b.getFullYear()) * 12 + (today.getMonth() - b.getMonth());
  if (today.getDate() < b.getDate()) months -= 1;
  return months;
}

export function calcAgeYears(birthDate: string, today: Date = new Date()): number | null {
  const m = calcAgeMonths(birthDate, today);
  return m == null ? null : Math.floor(m / 12);
}

export function calcAgeDays(birthDate: string, today: Date = new Date()): number | null {
  const b = parseBirth(birthDate);
  if (!b) return null;
  return Math.floor((today.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatAgeShort(birthDate: string, today: Date = new Date()): string {
  const m = calcAgeMonths(birthDate, today);
  if (m == null) return '';
  if (m < 12) return `${m}か月`;
  const y = Math.floor(m / 12);
  const rem = m % 12;
  return rem === 0 ? `${y}歳（${m}か月）` : `${y}歳${rem}か月（${m}か月）`;
}

export function floorTo(value: number, step: number): number {
  return Math.floor(value / step + 1e-9) * step;
}

export function fmtG(g: number): string {
  return g.toFixed(2) + 'g';
}

export function todayJstYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}
