// 検査→保険適応病名マップ（手動キュレーション）。処方版 indicationMap.ts と同型。
// キー = レセ電診療行為コード（デジカル lab_examination_master.recept_code）。
//
// 出典（2026-07-24 実機取得）:
//  - recept_code は当院デジカルの実オーダー（kartes/daily の lab_examination）から採取した検証済みコード。
//  - 病名の code(レセ電傷病名コード)/id は disease_names/search で解決。
//  - recept_code を実オーダーで確認できていない希少検査（PSA・鉄代謝・網状赤血球）は
//    TEST_INDICATION_BY_NAME で検査名照合する（cur:0=要確認）。次回それらが実際に算定された際に
//    recept_code を確認して TEST_INDICATION_MAP へ昇格する運用。
//
// 方針: routine パネル（血算・電解質・腎機能・肝酵素・単発血糖など、広く正当化され包括算定される項目）は
//  「保険病名の濫用」リスクを避けるため意図的に対象外（未収載＝手動運用）とする。診断は医師承認が前提。

export type TestIndEntry = { cur: 0 | 1; b: { c: string; n: string }[] };

// 適応病名（レセ電傷病名コード + 名称）。disease_names/search で確認済み（2026-07-24）。
const D = {
  t2dm: { c: '2500015', n: '2型糖尿病' },
  dm: { c: '2500013', n: '糖尿病' },
  igt: { c: '2713009', n: '耐糖能異常' },
  dyslipidemia: { c: '8844446', n: '脂質異常症' },
  ida: { c: '2809009', n: '鉄欠乏性貧血' },
  anemia: { c: '2859011', n: '貧血' },
  hypothyroid: { c: '8833504', n: '甲状腺機能低下症' },
  hyperthyroid: { c: '8833502', n: '甲状腺機能亢進症' },
  thyroidTumor: { c: '8833511', n: '甲状腺腫瘍' },
  prostateCa: { c: '1859003', n: '前立腺癌' },
  bph: { c: '8836591', n: '前立腺肥大症' },
} as const;

// 診療行為コード(recept_code) → 適応病名。すべて当院実オーダーで recept_code を確認済み（cur:1）。
export const TEST_INDICATION_MAP: Record<string, TestIndEntry> = {
  '160010010': { cur: 1, b: [D.t2dm, D.dm, D.igt] }, // ＨｂＡ１ｃ（NGSP）
  '160167250': { cur: 1, b: [D.dyslipidemia] }, // ＬＤＬ－コレステロール
  '160020910': { cur: 1, b: [D.dyslipidemia] }, // 中性脂肪（TG）
  '160023410': { cur: 1, b: [D.dyslipidemia] }, // ＨＤＬ－コレステロール
  '160031710': { cur: 1, b: [D.hypothyroid, D.hyperthyroid, D.thyroidTumor] }, // ＴＳＨ
  '160033310': { cur: 1, b: [D.hypothyroid, D.hyperthyroid] }, // Free T4
};

// recept_code 未確認の希少・高査定リスク検査は検査名で照合（cur:0＝要確認）。
// aliases は normalizeTestName 後に item 名（treatment_master_name / full_name）へ部分一致でマッチ。
export const TEST_INDICATION_BY_NAME: { key: string; aliases: string[]; entry: TestIndEntry }[] = [
  { key: 'PSA', aliases: ['前立腺特異抗原', 'psa'], entry: { cur: 0, b: [D.prostateCa, D.bph] } },
  { key: 'フェリチン', aliases: ['フェリチン', 'ferritin'], entry: { cur: 0, b: [D.ida, D.anemia] } },
  { key: '血清鉄', aliases: ['血清鉄', '血中鉄'], entry: { cur: 0, b: [D.ida, D.anemia] } },
  { key: 'TIBC', aliases: ['tibc', '総鉄結合能'], entry: { cur: 0, b: [D.ida, D.anemia] } },
  { key: 'UIBC', aliases: ['uibc', '不飽和鉄結合能'], entry: { cur: 0, b: [D.ida, D.anemia] } },
  { key: '網状赤血球', aliases: ['網状赤血球', '網赤'], entry: { cur: 0, b: [D.anemia] } },
];

// 正規化: 全角英数→半角・英字小文字化・空白/括弧等の記号除去。
export function normalizeTestName(s: string): string {
  return (s || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/[\s　()（）[\]【】・.,/－-]/g, '')
    .trim();
}

// recept_code 優先、なければ検査名で照合。ヒットなしは null。
export function lookupTest(recept: string, name: string, full: string): TestIndEntry | null {
  if (recept && TEST_INDICATION_MAP[recept]) return TEST_INDICATION_MAP[recept];
  const hay = normalizeTestName(name) + '|' + normalizeTestName(full);
  for (const row of TEST_INDICATION_BY_NAME) {
    for (const a of row.aliases) {
      const na = normalizeTestName(a);
      if (na && hay.includes(na)) return row.entry;
    }
  }
  return null;
}
