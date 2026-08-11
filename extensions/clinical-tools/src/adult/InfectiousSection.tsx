import { useState } from 'react';
import type { CommonInput } from './types';
import type { Derived } from './calc';
import { num } from './calc';
import { CheckRow, LikertRow, RadioGroup, ScoreCard } from './ui';
import { CpapReceptCard } from './CpapReceptCard';

type Props = { c: CommonInput; d: Derived };

export function InfectiousSection({ c, d }: Props) {
  return (
    <div>
      <CpapReceptCard />
      <ADrop c={c} />
      <QSofa c={c} />
      <Curb65 c={c} />
      <Cat />
      <MMrc />
      <Antibiotics d={d} />
    </div>
  );
}

// A-DROP (JRS)
function ADrop({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const sbp = num(c.sbp);
  const ageAuto = age != null && c.sex && (c.sex === 'M' ? age >= 70 : age >= 75);
  const bpAuto = sbp != null && sbp <= 90;
  const [bun, setBun] = useState('');
  const bunNum = num(bun);
  const bunAuto = bunNum != null && bunNum >= 21;
  const [resp, setResp] = useState(false);
  const [orient, setOrient] = useState(false);

  const total = (ageAuto ? 1 : 0) + (bunAuto ? 1 : 0) + (resp ? 1 : 0) + (orient ? 1 : 0) + (bpAuto ? 1 : 0);
  const judge =
    total === 0 ? '軽症（外来）' : total <= 2 ? '中等症（外来 or 入院）' : total === 3 ? '重症（入院）' : '超重症（ICU）';
  const interpretation =
    `【臨床解釈・A-DROP（日本呼吸器学会）】\n` +
    `市中肺炎の重症度判定（A: 男≥70/女≥75、D: BUN≥21、R: SpO2≤90等、O: 意識障害、P: SBP≤90）\n` +
    `・0点: 軽症 → 外来加療可\n` +
    `・1-2点: 中等症 → 外来 or 入院（社会的因子・併存症考慮）\n` +
    `・3点: 重症 → 入院推奨\n` +
    `・4-5点: 超重症 → ICU管理検討\n` +
    `本症例: ${total}点 → ${judge}\n` +
    `※基礎疾患・社会的状況・酸素化・SOFAなど総合判断と併用。CURB-65と類似だがBUN閾値・年齢区分が異なる。`;
  const copyText = `A-DROP: ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="A-DROP（市中肺炎・JRS）" result={`${total}点 ${judge}`} copyText={copyText} interpretation={interpretation}>
      <CheckRow
        label={`Age 男≥70/女≥75（年齢:${age ?? '—'} 性別:${c.sex || '—'}）`}
        points={1}
        checked={!!ageAuto}
        onChange={() => {}}
        auto
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '2px 0' }}>
        <span>Dehydration（BUN ≥21）</span>
        <input
          type="number"
          value={bun}
          onChange={(e) => setBun(e.target.value)}
          placeholder="BUN"
          style={{ width: 60, fontSize: 11, padding: '2px 4px', border: '1px solid #ccc', borderRadius: 3 }}
        />
        <span style={{ color: bunAuto ? '#c62828' : '#666' }}>{bunAuto ? '+1' : '+0'}</span>
      </div>
      <CheckRow label="Respiration（SpO2≤90% or PaO2≤60）" points={1} checked={resp} onChange={setResp} />
      <CheckRow label="Orientation（意識障害）" points={1} checked={orient} onChange={setOrient} />
      <CheckRow label={`Pressure（SBP≤90） SBP=${sbp ?? '—'}`} points={1} checked={!!bpAuto} onChange={() => {}} auto />
    </ScoreCard>
  );
}

// qSOFA
function QSofa({ c }: { c: CommonInput }) {
  const sbp = num(c.sbp);
  const bpAuto = sbp != null && sbp <= 100;
  const [rr, setRr] = useState('');
  const rrNum = num(rr);
  const rrAuto = rrNum != null && rrNum >= 22;
  const [conf, setConf] = useState(false);

  const total = (bpAuto ? 1 : 0) + (rrAuto ? 1 : 0) + (conf ? 1 : 0);
  const judge = total >= 2 ? '敗血症の可能性' : '基準未満';
  const interpretation =
    `【臨床解釈・qSOFA（Sepsis-3）】\n` +
    `感染症疑い患者の敗血症スクリーニング（3項目）。\n` +
    `・<2点: 敗血症の可能性低（経過観察、再評価）\n` +
    `・≥2点: 敗血症の可能性 → 直ちに乳酸値・血液培養・SOFAスコア評価、適切な抗菌薬と輸液、ICU相談検討\n` +
    `本症例: ${total}点 → ${judge}\n` +
    `※qSOFAは早期警告ツール。陰性でも臨床判断で疑う場合は精査を行う。`;
  const copyText = `qSOFA: ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="qSOFA" result={`${total}点 ${judge}`} copyText={copyText} interpretation={interpretation}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '2px 0' }}>
        <span>呼吸数 ≥22</span>
        <input
          type="number"
          value={rr}
          onChange={(e) => setRr(e.target.value)}
          placeholder="RR"
          style={{ width: 60, fontSize: 11, padding: '2px 4px', border: '1px solid #ccc', borderRadius: 3 }}
        />
        <span style={{ color: rrAuto ? '#c62828' : '#666' }}>{rrAuto ? '+1' : '+0'}</span>
      </div>
      <CheckRow label="意識変容" points={1} checked={conf} onChange={setConf} />
      <CheckRow label={`SBP ≤100 (SBP=${sbp ?? '—'})`} points={1} checked={!!bpAuto} onChange={() => {}} auto />
    </ScoreCard>
  );
}

// CURB-65
function Curb65({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const sbp = num(c.sbp);
  const dbp = num(c.dbp);
  const ageAuto = age != null && age >= 65;
  const bpAuto = (sbp != null && sbp < 90) || (dbp != null && dbp <= 60);
  const [conf, setConf] = useState(false);
  const [bun, setBun] = useState('');
  const bunNum = num(bun);
  const bunAuto = bunNum != null && bunNum > 19;
  const [rr, setRr] = useState('');
  const rrNum = num(rr);
  const rrAuto = rrNum != null && rrNum >= 30;

  const total = (conf ? 1 : 0) + (bunAuto ? 1 : 0) + (rrAuto ? 1 : 0) + (bpAuto ? 1 : 0) + (ageAuto ? 1 : 0);
  const judge = total <= 1 ? '外来' : total === 2 ? '短期入院検討' : '入院・ICU検討';
  const interpretation =
    `【臨床解釈・CURB-65（British Thoracic Society）】\n` +
    `市中肺炎の重症度判定（30日死亡率の参考）。\n` +
    `・0-1点: 死亡率 1.5%程度 → 外来加療可\n` +
    `・2点: 死亡率 9.2%程度 → 短期入院検討\n` +
    `・3点: 死亡率 14.5%程度 → 入院推奨、ICU検討\n` +
    `・4-5点: 死亡率 40%以上 → ICU管理検討\n` +
    `本症例: ${total}点 → ${judge}\n` +
    `※年齢・併存症・社会的因子も考慮。日本ではA-DROPと併用される。`;
  const copyText = `CURB-65: ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="CURB-65" result={`${total}点 ${judge}`} copyText={copyText} interpretation={interpretation}>
      <CheckRow label="Confusion（意識障害）" points={1} checked={conf} onChange={setConf} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '2px 0' }}>
        <span>{'Urea (BUN > 19)'}</span>
        <input
          type="number"
          value={bun}
          onChange={(e) => setBun(e.target.value)}
          style={{ width: 60, fontSize: 11, padding: '2px 4px', border: '1px solid #ccc', borderRadius: 3 }}
        />
        <span style={{ color: bunAuto ? '#c62828' : '#666' }}>{bunAuto ? '+1' : '+0'}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, padding: '2px 0' }}>
        <span>Respiratory rate ≥30</span>
        <input
          type="number"
          value={rr}
          onChange={(e) => setRr(e.target.value)}
          style={{ width: 60, fontSize: 11, padding: '2px 4px', border: '1px solid #ccc', borderRadius: 3 }}
        />
        <span style={{ color: rrAuto ? '#c62828' : '#666' }}>{rrAuto ? '+1' : '+0'}</span>
      </div>
      <CheckRow label={`BP（SBP<90 or DBP≤60） (${sbp ?? '—'}/${dbp ?? '—'})`} points={1} checked={!!bpAuto} onChange={() => {}} auto />
      <CheckRow label={`年齢≥65 (${age ?? '—'})`} points={1} checked={!!ageAuto} onChange={() => {}} auto />
    </ScoreCard>
  );
}

// CAT (8 items × 0-5)
function Cat() {
  const items = [
    'まったく咳が出ない/いつも咳が出る',
    'まったく痰がない/いつも痰が絡んでいる',
    'まったく息苦しくない/非常に息苦しい',
    '坂や階段を上っても息切れしない/非常に息切れする',
    '家事に支障なし/非常に支障あり',
    '外出に自信あり/自信がない',
    'よく眠れる/眠れない',
    '元気がある/全くない',
  ];
  const [v, setV] = useState<Record<number, number>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ?? 0), 0);
  const judge = total < 10 ? '影響少' : total <= 20 ? '中程度' : total <= 30 ? '高度' : '非常に高度';
  const allDone = items.every((_, i) => v[i] != null);
  const interpretation =
    `【臨床解釈・CAT（COPD Assessment Test）】\n` +
    `COPD患者の症状・QOL評価（40点満点、8項目）。\n` +
    `・<10点: 影響少（病状安定、現治療継続）\n` +
    `・10-20点: 中程度（治療強化検討、吸入手技確認、増悪予防）\n` +
    `・21-30点: 高度（吸入薬の見直し、リハビリ・酸素療法・専門医紹介検討）\n` +
    `・>30点: 非常に高度（重症COPD、入院や強化治療を含めた包括的管理）\n` +
    `※GOLD基準のABE分類でCAT≥10は「症状あり」群（B/E）に分類される。\n` +
    (allDone ? `本症例: ${total}/40点 → ${judge}` : '※全8項目入力で判定が確定します。');
  const copyText = !allDone ? '' : `CAT: ${total}/40点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="CAT（COPD Assessment）" result={allDone ? `${total}/40 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((q, i) => (
        <LikertRow
          key={i}
          question={`Q${i + 1}: ${q}`}
          options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
          value={v[i] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// mMRC
function MMrc() {
  const [val, setVal] = useState<'0' | '1' | '2' | '3' | '4' | ''>('');
  const labels: Record<string, string> = {
    '0': '0: 激しい運動でのみ息切れ',
    '1': '1: 平地早歩き/軽い坂で息切れ',
    '2': '2: 平地歩行で同年齢より遅い/休息要',
    '3': '3: 100m/数分平地歩行で休息要',
    '4': '4: 着替え等で息切れ、外出不可',
  };
  const interpretation = val
    ? `【臨床解釈・mMRC】\n` +
      `本症例: Grade ${val}（${labels[val].split(':')[1].trim()}）\n` +
      `判定:\n` +
      `・Grade 0-1: 軽度息切れ\n` +
      `・Grade ≥2: 症状性COPD（GOLD分類でB/E群、症状改善を目的とした治療強化検討）\n` +
      `・Grade 4: 重度（外出困難レベル、酸素療法・リハビリ強化検討）\n` +
      `※CATと併用してCOPD症状評価を行う。`
    : '【臨床解釈】Grade 0-4で息切れの程度を評価。GOLDのABE分類で用いる。';
  const copyText = val ? `mMRC: Grade ${val}（${labels[val].split(':')[1].trim()}）\n${interpretation}` : '';
  return (
    <ScoreCard title="mMRC（息切れ）" result={val ? `Grade ${val}` : '未選択'} copyText={copyText} interpretation={interpretation}>
      <RadioGroup
        options={(['0', '1', '2', '3', '4'] as const).map((v) => ({ value: v, label: labels[v] }))}
        value={val}
        onChange={setVal}
        vertical
      />
    </ScoreCard>
  );
}

// 抗菌薬腎機能別投与量
function Antibiotics({ d }: { d: Derived }) {
  const crcl = d.crcl;
  const drugs: { name: string; calc: (cc: number | null) => string; note?: string }[] = [
    {
      name: 'クラビット（レボフロキサシン）',
      calc: (cc) =>
        cc == null
          ? '要血液検査（Cr未入力）'
          : cc >= 50
            ? '500mg 1日1回'
            : cc >= 20
              ? '初日500mg、以降250mg 1日1回'
              : '初日500mg、以降250mg 48時間ごと',
    },
    {
      name: 'サワシリン（アモキシシリン）',
      calc: (cc) =>
        cc == null
          ? '要血液検査（Cr未入力）'
          : cc >= 30
            ? '250mg 1日3-4回（通常量）'
            : cc >= 10
              ? '投与間隔延長検討'
              : '24時間ごとに1回',
      note: '感染症・適応により異なる',
    },
    {
      name: 'オーグメンチン（AMPC/CVA）',
      calc: (cc) =>
        cc == null
          ? '要血液検査（Cr未入力）'
          : cc >= 30
            ? '1錠 1日3回'
            : cc >= 10
              ? '1錠 1日2回'
              : '1錠 1日1回',
    },
    {
      name: 'ジスロマック（アジスロマイシン）',
      calc: () => '500mg 1日1回 × 3日（腎機能調整不要）',
    },
    {
      name: 'クラリス（クラリスロマイシン）',
      calc: (cc) =>
        cc == null
          ? '要血液検査（Cr未入力）'
          : cc >= 30
            ? '200mg 1日2回'
            : '100mg 1日2回（半量）',
    },
    {
      name: 'バクタ（ST合剤）',
      calc: (cc) =>
        cc == null
          ? '要血液検査（Cr未入力）'
          : cc >= 30
            ? '4錠 1日2回（通常量）'
            : cc >= 15
              ? '通常量の1/2'
              : '禁忌',
    },
    {
      name: 'フラジール（メトロニダゾール）',
      calc: () => '250mg 1日3-4回（腎機能調整不要、重度肝不全で減量）',
    },
  ];

  const lines = drugs.map((dr) => `${dr.name}: ${dr.calc(crcl)}`);
  const interpretation =
    crcl == null
      ? '【臨床解釈】Cr・年齢・性別を入力するとCrClが計算され、腎機能別の推奨投与量が表示されます。'
      : `【臨床解釈】\n` +
        `CrCl ${crcl.toFixed(0)} mL/min（${crcl >= 60 ? '正常〜軽度低下' : crcl >= 30 ? '中等度低下' : crcl >= 15 ? '高度低下' : '末期腎不全'}）\n` +
        `各薬剤の投与量はCrCl別の添付文書に基づく初期投与量目安。\n` +
        `【推奨】\n` +
        `・血液・尿培養を可能なら投与前に提出\n` +
        `・適応・年齢・体重・併存症・前治療歴で個別調整\n` +
        `・3-5日後に効果再評価し、培養結果を踏まえてde-escalation\n` +
        `・腎機能悪化リスク薬（NSAIDs等）併用注意`;
  const copyText =
    `抗菌薬腎機能別投与量${crcl != null ? `（CrCl ${crcl.toFixed(0)} mL/min）` : '（Cr未入力）'}\n` +
    lines.join('\n') +
    '\n' + interpretation +
    '\n※医師の最終判断によること。';

  return (
    <ScoreCard
      title="抗菌薬腎機能別投与量"
      result={crcl != null ? `CrCl ${crcl.toFixed(0)}` : 'Cr未入力'}
      copyText={copyText}
      interpretation={interpretation}
      defaultOpen={false}
    >
      {drugs.map((dr) => (
        <div key={dr.name} style={{ fontSize: 11, padding: '4px 0', borderBottom: '1px dashed #eee' }}>
          <div style={{ fontWeight: 600 }}>{dr.name}</div>
          <div style={{ color: '#1565c0' }}>{dr.calc(crcl)}</div>
          {dr.note && <div style={{ fontSize: 10, color: '#888' }}>※ {dr.note}</div>}
        </div>
      ))}
    </ScoreCard>
  );
}
