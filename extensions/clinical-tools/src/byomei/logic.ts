// 病名自動付与のコアロジック（純関数・副作用なし）。
// 入力: デジカルから取得した「既存病名／当日処方／当日検査／頻用病名リスト」
// 出力: 重み付き最小集合被覆で選んだ病名候補リスト（処方薬と検査を横断してカバー）
import { INDICATION_MAP } from './indicationMap';
import { lookupTest } from './testIndicationMap';

export type PrescribedDrug = { yj7: string; yj12: string; name: string; recept: string };
export type TestOrder = { recept: string; name: string; full: string };
export type FreqItem = { id: number; code: string; label: string };

export type ByomeiContext = {
  pid: string;
  today: string; // YYYY-MM-DD
  patientName: string;
  existingActiveCodes: string[]; // 未転帰(resulted_on=null)の病名コード
  existingAll: { code: string; name: string; resulted_on: string | null }[];
  drugs: PrescribedDrug[];
  tests: TestOrder[];
  freq: FreqItem[]; // 頻用順（先頭=最頻用、上限200）
};

export type CandidateByomei = { code: string; name: string };

export type ChosenByomei = {
  code: string;
  name: string;
  diseaseNameId: number | null; // 頻用キャッシュにあれば取得済、無ければ登録時に検索解決
  rank: number | null; // 院内頻用順位（1始まり）。圏外はnull
  covers: string[]; // この病名がカバーする処方薬・検査（検査は〔検査〕付き）
  coversTest: boolean; // 検査を1件以上カバーするか（バッジ表示用）
  auto: boolean; // 自動推定（キュレーション外 or 頻用圏外 or 検査名照合）＝要確認
  alternatives: CandidateByomei[]; // 差し替え候補（頻用順）
};

export type ByomeiPlan = {
  chosen: ChosenByomei[];
  unknownDrugs: string[]; // 適応病名マスタ未収載の薬剤
  coveredAlready: string[]; // 既存病名で充足済みの薬剤
  rxMappedCount: number; // マッピングできた処方薬剤数
  rxTotal: number;
  unknownTests: string[]; // 適応病名マップ未収載の検査
  coveredAlreadyTests: string[]; // 既存病名で充足済みの検査
  testMappedCount: number; // マッピングできた検査数
  testTotal: number;
};

/** 全角数字→半角など、最小限の正規化（表示比較用） */
export function normalize(s: string): string {
  return (s || '')
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')
    .trim();
}

// 被覆対象（処方薬 or 検査）を統一的に扱う内部表現
type CoverItem = {
  kind: 'drug' | 'test';
  label: string;
  cands: { c: string; n: string }[];
  cur: 0 | 1;
};

export function buildPlan(ctx: ByomeiContext): ByomeiPlan {
  const existing = new Set(ctx.existingActiveCodes);

  // 頻用順位・ID のインデックス（病名コード基準＝表記ゆれに非依存）
  const rankOf = new Map<string, number>();
  const idOf = new Map<string, number>();
  ctx.freq.forEach((f, i) => {
    if (!rankOf.has(f.code)) rankOf.set(f.code, i);
    if (!idOf.has(f.code)) idOf.set(f.code, f.id);
  });
  const rankVal = (code: string): number =>
    rankOf.has(code) ? (rankOf.get(code) as number) : Number.POSITIVE_INFINITY;

  // 未カバー項目（処方薬＋検査）の抽出
  const uncovered: CoverItem[] = [];
  const unknownDrugs: string[] = [];
  const coveredAlready: string[] = [];
  const unknownTests: string[] = [];
  const coveredAlreadyTests: string[] = [];
  let rxMappedCount = 0;
  let testMappedCount = 0;

  // 処方薬
  for (const d of ctx.drugs) {
    const ent = INDICATION_MAP[d.yj7];
    if (!ent || ent.b.length === 0) {
      unknownDrugs.push(d.name);
      continue;
    }
    rxMappedCount++;
    const codes = ent.b.map((x) => x.c);
    if (codes.some((c) => existing.has(c))) {
      coveredAlready.push(d.name);
      continue;
    }
    uncovered.push({ kind: 'drug', label: d.name, cands: ent.b, cur: ent.cur });
  }

  // 検査
  for (const t of ctx.tests) {
    const label = t.name || t.full || t.recept;
    const ent = lookupTest(t.recept, t.name, t.full);
    if (!ent || ent.b.length === 0) {
      unknownTests.push(label);
      continue;
    }
    testMappedCount++;
    const codes = ent.b.map((x) => x.c);
    if (codes.some((c) => existing.has(c))) {
      coveredAlreadyTests.push(label);
      continue;
    }
    uncovered.push({ kind: 'test', label, cands: ent.b, cur: ent.cur });
  }

  // 病名コード -> { name, カバー項目index集合, 自動推定含むか }
  const byomeiInfo = new Map<string, { name: string; covers: Set<number>; anyAuto: boolean }>();
  uncovered.forEach((u, i) => {
    for (const cand of u.cands) {
      let bi = byomeiInfo.get(cand.c);
      if (!bi) {
        bi = { name: cand.n, covers: new Set<number>(), anyAuto: false };
        byomeiInfo.set(cand.c, bi);
      }
      bi.covers.add(i);
      if (u.cur === 0) bi.anyAuto = true;
    }
  });

  // 貪欲な重み付き最小集合被覆: (未カバーを最も多く覆う) → 同数なら頻用順位が高い病名
  const remaining = new Set<number>(uncovered.map((_, i) => i));
  const chosen: ChosenByomei[] = [];

  while (remaining.size > 0) {
    let best: string | null = null;
    let bestCov = -1;
    let bestRank = Number.POSITIVE_INFINITY;
    for (const [code, info] of byomeiInfo) {
      let cov = 0;
      for (const i of info.covers) if (remaining.has(i)) cov++;
      if (cov === 0) continue;
      const r = rankVal(code);
      if (cov > bestCov || (cov === bestCov && r < bestRank)) {
        best = code;
        bestCov = cov;
        bestRank = r;
      }
    }
    if (best === null) break;

    const info = byomeiInfo.get(best) as { name: string; covers: Set<number>; anyAuto: boolean };
    const coveredIdx = [...info.covers].filter((i) => remaining.has(i));
    const coversNames = coveredIdx.map((i) =>
      uncovered[i].kind === 'test' ? `${uncovered[i].label}〔検査〕` : uncovered[i].label,
    );
    const coversTest = coveredIdx.some((i) => uncovered[i].kind === 'test');

    // 差し替え候補: カバー対象項目の適応病名の和集合（best除く）を頻用順で
    const altMap = new Map<string, string>();
    for (const i of coveredIdx) {
      for (const cand of uncovered[i].cands) {
        if (cand.c !== best) altMap.set(cand.c, cand.n);
      }
    }
    const alternatives = [...altMap.entries()]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => rankVal(a.code) - rankVal(b.code));

    const r0 = rankOf.get(best);
    chosen.push({
      code: best,
      name: info.name,
      diseaseNameId: idOf.has(best) ? (idOf.get(best) as number) : null,
      rank: r0 != null ? r0 + 1 : null,
      covers: coversNames,
      coversTest,
      auto: info.anyAuto || r0 == null,
      alternatives,
    });

    for (const i of coveredIdx) remaining.delete(i);
  }

  return {
    chosen,
    unknownDrugs,
    coveredAlready,
    rxMappedCount,
    rxTotal: ctx.drugs.length,
    unknownTests,
    coveredAlreadyTests,
    testMappedCount,
    testTotal: ctx.tests.length,
  };
}
