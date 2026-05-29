export type Sex = '' | 'M' | 'F';

export interface CommonInput {
  age: string; // years
  sex: Sex;
  heightCm: string;
  weightKg: string;
  cr: string; // mg/dL
  sbp: string; // mmHg
  dbp: string; // mmHg
}

export const EMPTY_COMMON: CommonInput = {
  age: '',
  sex: '',
  heightCm: '',
  weightKg: '',
  cr: '',
  sbp: '',
  dbp: '',
};

export type SectionId = 'circulatory' | 'elderly' | 'infectious' | 'checkup_mental';

export const SECTION_LABEL: Record<SectionId, string> = {
  circulatory: '❤ 循環器',
  elderly: '👴 高齢者・在宅',
  infectious: '🦠 感染症・呼吸器',
  checkup_mental: '📋 健診・メンタル',
};

export type Preset = 'outpatient' | 'home_visit';

export const DEFAULT_ORDERS: Record<Preset, SectionId[]> = {
  outpatient: ['circulatory', 'infectious', 'elderly', 'checkup_mental'],
  home_visit: ['elderly', 'circulatory', 'infectious', 'checkup_mental'],
};

export const PRESET_LABEL: Record<Preset, string> = {
  outpatient: '外来',
  home_visit: '訪問',
};

export const ADULT_GL_VERIFIED = '2026-05-08';
