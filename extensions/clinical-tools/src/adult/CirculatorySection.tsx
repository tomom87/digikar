import { useMemo, useState } from 'react';
import type { CommonInput } from './types';
import type { Derived } from './calc';
import { num } from './calc';
import { CheckRow, RadioGroup, ScoreCard } from './ui';

type Props = { c: CommonInput; d: Derived };

export function CirculatorySection({ c, d }: Props) {
  return (
    <div>
      <Cha2ds2Vasc c={c} />
      <HasBled c={c} />
      <Apixaban c={c} />
      <Edoxaban c={c} d={d} />
      <Digoxin d={d} />
      <Nyha />
      <NoriaStevenson />
      <WellsPe />
      <WellsDvt c={c} />
      <BpTarget c={c} />
    </div>
  );
}

// CHA2DS2-VASc
function Cha2ds2Vasc({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const [chf, setChf] = useState(false);
  const [htn, setHtn] = useState(false);
  const [dm, setDm] = useState(false);
  const [stroke, setStroke] = useState(false);
  const [vasc, setVasc] = useState(false);

  const ageScore = age == null ? 0 : age >= 75 ? 2 : age >= 65 ? 1 : 0;
  const sexScore = c.sex === 'F' ? 1 : 0;
  const total =
    (chf ? 1 : 0) +
    (htn ? 1 : 0) +
    ageScore +
    (dm ? 1 : 0) +
    (stroke ? 2 : 0) +
    (vasc ? 1 : 0) +
    sexScore;

  // 参考値: 一般的なリスク表
  const riskMap: Record<number, string> = {
    0: '0.2%',
    1: '0.6%',
    2: '2.2%',
    3: '3.2%',
    4: '4.0%',
    5: '6.7%',
    6: '9.8%',
    7: '9.6%',
    8: '6.7%',
    9: '15.2%',
  };
  const risk = riskMap[total] ?? '—';

  const breakdown: string[] = [];
  if (chf) breakdown.push('心不全+1');
  if (htn) breakdown.push('高血圧+1');
  if (ageScore) breakdown.push(`年齢${age! >= 75 ? '≥75' : '65-74'}+${ageScore}`);
  if (dm) breakdown.push('糖尿病+1');
  if (stroke) breakdown.push('脳梗塞/TIA+2');
  if (vasc) breakdown.push('血管疾患+1');
  if (sexScore) breakdown.push('女性+1');

  // 抗凝固推奨判定（2024 ESC AF GL）
  // 男性: ≥2 推奨/Class I, =1 考慮/Class IIa, =0 推奨せず
  // 女性は性別+1の補正があるため、男性の閾値+1で読み替え
  const isMale = c.sex === 'M';
  const isFemale = c.sex === 'F';
  const adjusted = isFemale ? total - 1 : total; // 女性は性別1点を引いて男性基準で判定
  let recAction = '';
  let recClass = '';
  if (!c.sex) {
    recAction = '性別未入力（性別を選択して判定）';
  } else if (adjusted >= 2) {
    recAction = '抗凝固療法を推奨';
    recClass = 'Class I';
  } else if (adjusted === 1) {
    recAction = '抗凝固療法を考慮';
    recClass = 'Class IIa';
  } else {
    recAction = '抗凝固療法は推奨されない';
    recClass = '';
  }
  const interpretation =
    `【臨床解釈・2024 ESC AF GL】\n` +
    `本症例: ${recAction}${recClass ? `（${recClass}）` : ''}\n` +
    `非弁膜症性心房細動における抗凝固療法判定:\n` +
    `・男性 ≥2点 / 女性 ≥3点 → 抗凝固推奨（Class I）\n` +
    `・男性 =1点 / 女性 =2点 → 抗凝固考慮（Class IIa）\n` +
    `・男性 =0点 / 女性 =1点 → 推奨せず`;

  const copyText =
    `CHA2DS2-VASc: ${total}点（脳梗塞リスク年率${risk}、参考値）\n` +
    (breakdown.length ? `　内訳: ${breakdown.join('、')}\n` : '') +
    interpretation +
    '\n※医師の最終判断によること';

  return (
    <ScoreCard
      title="CHA2DS2-VASc"
      result={`${total}点（年率${risk}）`}
      copyText={copyText}
      defaultOpen={false}
      interpretation={interpretation}
      note={`出典: 2024 ESC Guidelines for AF. 性別: ${isMale ? '男性' : isFemale ? '女性' : '未入力'}`}
    >
      <CheckRow label="心不全" points={1} checked={chf} onChange={setChf} />
      <CheckRow label="高血圧" points={1} checked={htn} onChange={setHtn} />
      <CheckRow
        label={age != null && age >= 75 ? '年齢≥75' : '年齢65-74'}
        points={ageScore}
        checked={ageScore > 0}
        onChange={() => {}}
        auto
      />
      <CheckRow label="糖尿病" points={1} checked={dm} onChange={setDm} />
      <CheckRow label="脳梗塞/TIA/血栓塞栓症" points={2} checked={stroke} onChange={setStroke} />
      <CheckRow label="血管疾患" points={1} checked={vasc} onChange={setVasc} />
      <CheckRow label="女性" points={1} checked={c.sex === 'F'} onChange={() => {}} auto />
    </ScoreCard>
  );
}

// HAS-BLED
function HasBled({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const sbp = num(c.sbp);
  const cr = num(c.cr);
  const [hepatic, setHepatic] = useState(false);
  const [stroke, setStroke] = useState(false);
  const [bleed, setBleed] = useState(false);
  const [labileInr, setLabileInr] = useState(false);
  const [drugs, setDrugs] = useState(false);
  const [alcohol, setAlcohol] = useState(false);

  const htnAuto = sbp != null && sbp > 160;
  const renalAuto = cr != null && cr >= 2.26;
  const ageAuto = age != null && age > 65;

  const total =
    (htnAuto ? 1 : 0) +
    (renalAuto ? 1 : 0) +
    (hepatic ? 1 : 0) +
    (stroke ? 1 : 0) +
    (bleed ? 1 : 0) +
    (labileInr ? 1 : 0) +
    (ageAuto ? 1 : 0) +
    (drugs ? 1 : 0) +
    (alcohol ? 1 : 0);

  const riskNote = total <= 2 ? '低-中等度（年率1.0-3.2%）' : '高（年率3.7%以上）';

  const breakdown: string[] = [];
  if (htnAuto) breakdown.push(`高血圧(SBP>160)+1`);
  if (renalAuto) breakdown.push('腎機能異常(Cr≥2.26)+1');
  if (hepatic) breakdown.push('肝機能異常+1');
  if (stroke) breakdown.push('脳卒中既往+1');
  if (bleed) breakdown.push('出血歴/傾向+1');
  if (labileInr) breakdown.push('INR不安定+1');
  if (ageAuto) breakdown.push('年齢>65+1');
  if (drugs) breakdown.push('薬剤(NSAIDs等)+1');
  if (alcohol) breakdown.push('アルコール≥8単位/週+1');

  const interpretation =
    `【臨床解釈】\n` +
    `本症例: ${total}点 → ${total >= 3 ? '高出血リスク。修正可能因子の積極的介入推奨' : '低-中等度リスク'}\n` +
    `判定基準（年間大出血率の参考値）:\n` +
    `・0-1点: 低リスク（年率約1.0-1.5%）\n` +
    `・2点: 中等度リスク（年率約1.9-3.2%）\n` +
    `・≥3点: 高リスク（年率約3.7%以上、慎重な経過観察と頻回フォロー）\n` +
    `※HAS-BLEDが高くても抗凝固中止理由ではなく、修正可能因子（HTN、薬剤、アルコール、INR管理）の見直しに用いる`;

  const copyText =
    `HAS-BLED: ${total}点（${riskNote}、参考値）\n` +
    (breakdown.length ? `　内訳: ${breakdown.join('、')}\n` : '') +
    interpretation +
    '\n※医師の最終判断によること';

  return (
    <ScoreCard
      title="HAS-BLED"
      result={`${total}点`}
      copyText={copyText}
      interpretation={interpretation}
      note="抗凝固療法中の大出血リスク評価（ESC/JCS）。"
    >
      <CheckRow label={`高血圧（SBP>160） SBP=${sbp ?? '—'}`} points={1} checked={htnAuto} onChange={() => {}} auto />
      <CheckRow label={`腎機能異常（Cr≥2.26 or 透析） Cr=${cr ?? '—'}`} points={1} checked={renalAuto} onChange={() => {}} auto />
      <CheckRow label="肝機能異常" points={1} checked={hepatic} onChange={setHepatic} />
      <CheckRow label="脳卒中既往" points={1} checked={stroke} onChange={setStroke} />
      <CheckRow label="出血歴・出血傾向" points={1} checked={bleed} onChange={setBleed} />
      <CheckRow label="INR不安定（ワーファリン使用時）" points={1} checked={labileInr} onChange={setLabileInr} />
      <CheckRow label={`年齢>65 (${age ?? '—'})`} points={1} checked={ageAuto} onChange={() => {}} auto />
      <CheckRow label="薬剤（NSAIDs/抗血小板薬）" points={1} checked={drugs} onChange={setDrugs} />
      <CheckRow label="アルコール≥8単位/週" points={1} checked={alcohol} onChange={setAlcohol} />
    </ScoreCard>
  );
}

// アピキサバン
function Apixaban({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const w = num(c.weightKg);
  const cr = num(c.cr);

  const ok = age != null && w != null && cr != null;
  const c1 = age != null && age >= 80;
  const c2 = w != null && w <= 60;
  const c3 = cr != null && cr >= 1.5;
  const count = (c1 ? 1 : 0) + (c2 ? 1 : 0) + (c3 ? 1 : 0);
  const reduce = count >= 2;

  const result = !ok
    ? '要入力（年齢/体重/Cr）'
    : reduce
      ? '減量2.5mg×2'
      : '通常5mg×2';

  const reasons: string[] = [];
  if (c1) reasons.push('年齢≥80');
  if (c2) reasons.push('体重≤60kg');
  if (c3) reasons.push(`Cr≥1.5(${cr})`);

  const interpretation = !ok
    ? '【臨床解釈】年齢・体重・Crを入力すると減量基準を判定します。'
    : `【臨床解釈・添付文書】\n` +
      `アピキサバン減量基準: 以下3項目のうち2項目以上該当で減量\n` +
      `・年齢 ≥80歳　・体重 ≤60kg　・血清Cr ≥1.5 mg/dL\n` +
      `本症例: ${count}項目該当 → ${reduce ? '2.5mg 1日2回（減量）' : '5mg 1日2回（通常量）'}` +
      (reasons.length ? `\n該当: ${reasons.join('、')}` : '');

  const copyText = !ok
    ? 'アピキサバン: 要入力（年齢・体重・Cr）'
    : `アピキサバン用量推奨: ${reduce ? '2.5mg 1日2回（減量）' : '5mg 1日2回（通常量）'}\n` +
      (reasons.length ? `　該当項目: ${reasons.join('、')}（${count}項目）\n` : '　減量基準なし\n') +
      interpretation +
      '\n※医師の最終判断によること';

  return (
    <ScoreCard title="アピキサバン（エリキュース）" result={result} copyText={copyText} interpretation={interpretation}>
      <CheckRow label={`年齢≥80歳 (現在: ${age ?? '—'})`} points={1} checked={c1} onChange={() => {}} auto />
      <CheckRow label={`体重≤60kg (現在: ${w ?? '—'})`} points={1} checked={c2} onChange={() => {}} auto />
      <CheckRow label={`Cr≥1.5 mg/dL (現在: ${cr ?? '—'})`} points={1} checked={c3} onChange={() => {}} auto />
      <div style={{ fontSize: 10, color: '#666', marginTop: 4 }}>
        2項目以上該当で減量。該当{count}項目 → {reduce ? '減量2.5mg×2' : '通常5mg×2'}
      </div>
    </ScoreCard>
  );
}

// エドキサバン
function Edoxaban({ c, d }: { c: CommonInput; d: Derived }) {
  const w = num(c.weightKg);
  const crcl = d.crcl;
  const [pgp, setPgp] = useState(false);

  const c1 = w != null && w <= 60;
  const c2 = crcl != null && crcl >= 15 && crcl <= 50;
  const c3 = pgp;
  const reduce = c1 || c2 || c3;
  const contraindicated = crcl != null && crcl < 15;

  const ok = w != null && crcl != null;
  const result = !ok
    ? '要入力（体重/CrCl）'
    : contraindicated
      ? '禁忌(CrCl<15)'
      : reduce
        ? '減量30mg×1'
        : '通常60mg×1';

  const reasons: string[] = [];
  if (c1) reasons.push('体重≤60kg');
  if (c2) reasons.push(`CrCl 15-50(${crcl?.toFixed(0)})`);
  if (c3) reasons.push('P糖蛋白阻害薬併用');

  const interpretation = !ok
    ? '【臨床解釈】体重とCr（→CrCl）を入力すると減量・禁忌を判定します。'
    : contraindicated
      ? `【臨床解釈・添付文書】\n` +
        `CrCl <15 mL/min → 禁忌。エドキサバンは投与不可。\n` +
        `代替: アピキサバンは透析患者でも限定的に使用可（FDA）。本邦添付文書では非推奨。専門医相談を。`
      : `【臨床解釈・添付文書】\n` +
        `エドキサバン減量基準: 以下のいずれか1項目該当で減量\n` +
        `・体重 ≤60kg　・CrCl 15-50 mL/min　・P糖蛋白阻害薬併用\n` +
        `禁忌: CrCl <15 mL/min\n` +
        `本症例: ${reduce ? '減量基準該当 → 30mg 1日1回' : '減量基準非該当 → 60mg 1日1回（通常量）'}` +
        (reasons.length ? `\n該当: ${reasons.join('、')}` : '');

  const copyText = !ok
    ? 'エドキサバン: 要入力（体重・CrCl）'
    : contraindicated
      ? `エドキサバン: 禁忌（CrCl ${crcl?.toFixed(0)} <15 mL/min）\n` + interpretation + '\n※医師の最終判断によること'
      : `エドキサバン用量推奨: ${reduce ? '30mg 1日1回（減量）' : '60mg 1日1回（通常量）'}\n` +
        (reasons.length ? `　該当項目: ${reasons.join('、')}\n` : '　減量基準なし\n') +
        interpretation +
        '\n※医師の最終判断によること';

  return (
    <ScoreCard
      title="エドキサバン（リクシアナ）"
      result={result}
      copyText={copyText}
      interpretation={interpretation}
      note="P糖蛋白阻害薬例: キニジン、ベラパミル、エリスロマイシン、シクロスポリン、ドロネダロン、イトラコナゾール、リトナビル。"
    >
      <CheckRow label={`体重≤60kg (現在: ${w ?? '—'})`} points={1} checked={c1} onChange={() => {}} auto />
      <CheckRow label={`CrCl 15-50 mL/min (現在: ${crcl?.toFixed(0) ?? '—'})`} points={1} checked={c2} onChange={() => {}} auto />
      <CheckRow label="P糖蛋白阻害薬併用" points={1} checked={pgp} onChange={setPgp} />
    </ScoreCard>
  );
}

// ジゴキシン
function Digoxin({ d }: { d: Derived }) {
  const crcl = d.crcl;
  const dose = !crcl
    ? '要血液検査（Cr未入力）'
    : crcl >= 50
      ? '0.125-0.25 mg/日'
      : crcl >= 25
        ? '0.0625-0.125 mg/日'
        : '0.0625 mg/日以下、間隔延長検討';
  const interpretation =
    `【臨床解釈】\n` +
    `ジゴキシンは腎排泄薬・有効治療域が狭く高齢者で蓄積→中毒（食欲低下・悪心・徐脈・不整脈）に注意。\n` +
    `治療域: 血中濃度 0.5-2.0 ng/mL\n` +
    `心不全管理目標: 0.5-0.9 ng/mL（>1.2 ng/mLは死亡率上昇報告あり）\n` +
    `用量目安（CrCl別）: ≥50→0.125-0.25mg/日、25-50→0.0625-0.125mg/日、<25→0.0625mg/日以下や間隔延長\n` +
    `【推奨】開始1-2週後にtrough血中濃度測定、定期モニタ。低K血症・低Mg血症で中毒リスク↑`;
  const copyText = !crcl
    ? 'ジゴキシン: 要血液検査（Cr未入力）\n' + interpretation
    : `ジゴキシン維持量目安: ${dose}（CrCl ${crcl.toFixed(0)} mL/min）\n` + interpretation + '\n※医師の最終判断によること';
  return (
    <ScoreCard title="ジゴキシン" result={dose} copyText={copyText} interpretation={interpretation} note="本値は初期投与の参考。血中濃度TDM必須。" />
  );
}

// NYHA
function Nyha() {
  const [val, setVal] = useState<'I' | 'II' | 'III' | 'IV' | ''>('');
  const labels: Record<string, string> = {
    I: 'I: 通常の身体活動で症状なし',
    II: 'II: 通常の身体活動で軽度の症状（疲労・動悸・呼吸困難）',
    III: 'III: 通常以下の身体活動でも症状あり、安静時は無症状',
    IV: 'IV: 安静時にも症状、いかなる身体活動でも増悪',
  };
  const interpMap: Record<string, string> = {
    I: '心不全の症状制御は良好。原疾患治療と再評価を継続。',
    II: '日常生活で軽度の制限。心不全標準治療（ACEi/ARB/ARNI、β遮断薬、MRA、SGLT2i）の最適化を検討。',
    III: '日常活動で著明な制限。利尿薬・標準治療の強化、必要に応じて入院・専門医紹介を検討。',
    IV: '重症心不全。入院加療検討、ICU管理・強心薬・補助循環・移植/緩和ケアまで含めた評価必要。',
  };
  const interpretation = val
    ? `【臨床解釈・NYHA】\n${labels[val]}\n本症例: ${interpMap[val]}\n※NYHAは主観的評価のため、客観指標（BNP/NT-proBNP、エコー、6分間歩行）と併用推奨。`
    : '【臨床解釈】Class I-IVを選択すると重症度に応じた管理方針が表示されます。';
  const copyText = val ? `NYHA分類: ${labels[val]}\n${interpretation}` : '';
  return (
    <ScoreCard title="NYHA分類" result={val ? labels[val].split(':')[0].trim() : '未選択'} copyText={copyText} interpretation={interpretation}>
      <RadioGroup
        options={[
          { value: 'I', label: 'I' },
          { value: 'II', label: 'II' },
          { value: 'III', label: 'III' },
          { value: 'IV', label: 'IV' },
        ]}
        value={val}
        onChange={setVal}
      />
    </ScoreCard>
  );
}

// ノーリア・スティーブンソン
function NoriaStevenson() {
  const [warmth, setWarmth] = useState<'warm' | 'cold' | ''>('');
  const [wet, setWet] = useState<'dry' | 'wet' | ''>('');
  const profile = !warmth || !wet
    ? ''
    : warmth === 'warm' && wet === 'dry'
      ? 'A (warm-dry)'
      : warmth === 'warm' && wet === 'wet'
        ? 'B (warm-wet)'
        : warmth === 'cold' && wet === 'dry'
          ? 'L (cold-dry)'
          : 'C (cold-wet)';
  const interpMap: Record<string, string> = {
    'A (warm-dry)':
      '末梢循環良好・うっ血なし。代償期。維持治療継続。',
    'B (warm-wet)':
      'うっ血主体（左心不全多い）。利尿薬・血管拡張薬で除水・後負荷軽減。最も頻度高い。',
    'C (cold-wet)':
      '低灌流＋うっ血。最重症。利尿薬＋強心薬±血管拡張薬、血圧・腎機能で個別判断。ICU管理検討。',
    'L (cold-dry)':
      '低灌流主体・うっ血なし。輸液・強心薬慎重投与。脱水/原疾患進行を検索。予後不良サイン。',
  };
  const interpretation = profile
    ? `【臨床解釈・ノーリア-スティーブンソン分類】\n本症例: ${profile}\n${interpMap[profile]}\n出典: 急性・慢性心不全診療ガイドライン（JCS）`
    : '【臨床解釈】末梢循環（warm/cold）とうっ血（dry/wet）を選択すると治療方針が表示されます。';
  const copyText = profile ? `ノーリア・スティーブンソン: ${profile}\n${interpretation}` : '';
  return (
    <ScoreCard title="ノーリア・スティーブンソン分類" result={profile || '未選択'} copyText={copyText} interpretation={interpretation}>
      <div style={{ fontSize: 11, marginBottom: 4 }}>末梢循環</div>
      <RadioGroup
        options={[
          { value: 'warm', label: 'warm' },
          { value: 'cold', label: 'cold' },
        ]}
        value={warmth}
        onChange={setWarmth}
      />
      <div style={{ fontSize: 11, margin: '6px 0 4px' }}>うっ血</div>
      <RadioGroup
        options={[
          { value: 'dry', label: 'dry' },
          { value: 'wet', label: 'wet' },
        ]}
        value={wet}
        onChange={setWet}
      />
    </ScoreCard>
  );
}

// Wells PE
function WellsPe() {
  const items = [
    { id: 'dvt', label: 'DVT臨床所見', pts: 3 },
    { id: 'altDx', label: 'PE以外の診断は考えにくい', pts: 3 },
    { id: 'hr', label: '心拍数>100', pts: 1.5 },
    { id: 'recent', label: '安静/手術歴(4週以内)', pts: 1.5 },
    { id: 'past', label: 'DVT/PE既往', pts: 1.5 },
    { id: 'hemoptysis', label: '喀血', pts: 1 },
    { id: 'cancer', label: '悪性腫瘍', pts: 1 },
  ];
  const [state, setState] = useState<Record<string, boolean>>({});
  const total = items.reduce((s, i) => s + (state[i.id] ? i.pts : 0), 0);
  const judge = total > 4 ? 'PE可能性高' : 'PE可能性低';
  const interpretation =
    `【臨床解釈・Wells PE】\n` +
    `本症例: ${total}点 → ${judge}\n` +
    `判定（簡易2分類）:\n` +
    `・≤4点: PE可能性低 → D-dimer測定（陰性なら除外可、年齢×10 µg/Lのage-adjusted推奨）\n` +
    `・>4点: PE可能性高 → D-dimerに依存せず造影CT（CTPA）等の画像精査\n` +
    `※修正Geneva scoreや3分類版Wellsも併用される。臨床判断を優先。`;
  const copyText = `Wells score (PE): ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="Wells score (PE)" result={`${total}点 ${judge}`} copyText={copyText} interpretation={interpretation}>
      {items.map((i) => (
        <CheckRow
          key={i.id}
          label={i.label}
          points={i.pts}
          checked={!!state[i.id]}
          onChange={(v) => setState((s) => ({ ...s, [i.id]: v }))}
        />
      ))}
    </ScoreCard>
  );
}

// Wells DVT
function WellsDvt({ c }: { c: CommonInput }) {
  const items = [
    { id: 'cancer', label: '活動性悪性腫瘍', pts: 1 },
    { id: 'paralysis', label: '麻痺/最近のギプス', pts: 1 },
    { id: 'bedrest', label: '3日以上臥床 or 12週以内手術', pts: 1 },
    { id: 'tender', label: '深部静脈走行に沿った圧痛', pts: 1 },
    { id: 'swelling', label: '下肢全体の腫脹', pts: 1 },
    { id: 'circ', label: '健側比 周径+3cm以上', pts: 1 },
    { id: 'pitting', label: '圧痕性浮腫', pts: 1 },
    { id: 'collateral', label: '表在静脈側副血行路', pts: 1 },
    { id: 'past', label: 'DVT既往', pts: 1 },
    { id: 'altDx', label: 'DVT以外の診断が同等以上', pts: -2 },
  ];
  const [state, setState] = useState<Record<string, boolean>>({});
  const total = items.reduce((s, i) => s + (state[i.id] ? i.pts : 0), 0);
  const judge = total >= 2 ? 'DVT可能性高' : 'DVT可能性低';
  const age = num(c.age);
  const dDimerCutoff = age != null && age >= 50 ? `D-dimer年齢補正: ${age * 10} µg/L` : 'D-dimer通常 500 µg/L';
  const interpretation =
    `【臨床解釈・Wells DVT】\n` +
    `本症例: ${total}点 → ${judge}\n` +
    `判定:\n` +
    `・<2点: DVT可能性低 → D-dimer測定（陰性なら除外可）\n` +
    `・≥2点: DVT可能性高 → 下肢静脈エコーで精査\n` +
    `${dDimerCutoff}\n` +
    `※50歳以上はage-adjusted D-dimer（年齢×10 µg/L）で偽陽性低減可能`;
  const copyText = `Wells score (DVT): ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="Wells score (DVT)" result={`${total}点 ${judge}`} copyText={copyText} interpretation={interpretation} note={dDimerCutoff}>
      {items.map((i) => (
        <CheckRow
          key={i.id}
          label={i.label}
          points={i.pts}
          checked={!!state[i.id]}
          onChange={(v) => setState((s) => ({ ...s, [i.id]: v }))}
        />
      ))}
    </ScoreCard>
  );
}

// 降圧目標 (JSH2019)
function BpTarget({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const sbp = num(c.sbp);
  const dbp = num(c.dbp);
  const [dm, setDm] = useState(false);
  const [ckdProt, setCkdProt] = useState(false);
  const [stroke, setStroke] = useState(false);

  const target = useMemo(() => {
    if (age == null) return null;
    if (dm || ckdProt || stroke) return { sbp: 130, dbp: 80, label: '<130/80（高リスク群）' };
    if (age >= 75) return { sbp: 140, dbp: 90, label: '<140/90（75歳以上、個別判断）' };
    return { sbp: 130, dbp: 80, label: '<130/80' };
  }, [age, dm, ckdProt, stroke]);

  const reach = target == null || sbp == null || dbp == null
    ? null
    : sbp < target.sbp && dbp < target.dbp;

  const interpretation = !target
    ? '【臨床解釈】年齢を入力すると降圧目標が判定されます。'
    : `【臨床解釈・JSH2019】\n` +
      `本症例の降圧目標: ${target.label}\n` +
      `現状: ${sbp ?? '—'}/${dbp ?? '—'} mmHg${reach == null ? '' : reach ? ' → 目標達成（維持）' : ' → 未達（降圧強化検討）'}\n` +
      `JSH2019準拠の主な目標:\n` +
      `・75歳未満（合併症なし）: <130/80\n` +
      `・75歳以上: <140/90（個別判断、忍容性確認）\n` +
      `・糖尿病・CKD（蛋白尿あり）・脳血管障害（両側頸動脈狭窄なし）: <130/80\n` +
      `※家庭血圧は診察室より5/5 mmHg低い目標で。JSH2025改訂予定でリリース時要確認。`;

  const copyText = !target
    ? '降圧目標: 年齢未入力'
    : `降圧目標: ${target.label}\n現状: ${sbp ?? '—'}/${dbp ?? '—'} mmHg${reach == null ? '' : reach ? '（達成）' : '（未達）'}\n${interpretation}`;

  return (
    <ScoreCard
      title="降圧目標 (JSH2019)"
      result={target ? target.label : '年齢未入力'}
      copyText={copyText}
      interpretation={interpretation}
      note="JSH2025改訂予定。リリース時に最新版確認。"
    >
      <CheckRow label="糖尿病" points={0} checked={dm} onChange={setDm} />
      <CheckRow label="CKD（蛋白尿あり）" points={0} checked={ckdProt} onChange={setCkdProt} />
      <CheckRow label="脳血管障害（両側頸動脈狭窄なし）" points={0} checked={stroke} onChange={setStroke} />
      {reach != null && (
        <div style={{ fontSize: 11, color: reach ? '#2e7d32' : '#c62828', marginTop: 4 }}>
          現状BP: {sbp}/{dbp} → {reach ? '目標達成' : '目標未達'}
        </div>
      )}
    </ScoreCard>
  );
}
