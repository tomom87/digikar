import { useState } from 'react';
import type { CommonInput } from './types';
import { num } from './calc';
import { LikertRow, ScoreCard } from './ui';

type Props = { c: CommonInput };

export function CheckupMentalSection({ c }: Props) {
  return (
    <div>
      <Fib4 c={c} />
      <LipidTarget />
      <Phq9 />
      <Gad7 />
      <Audit />
      <K6 />
    </div>
  );
}

// FIB-4
function Fib4({ c }: { c: CommonInput }) {
  const age = num(c.age);
  const [ast, setAst] = useState('');
  const [alt, setAlt] = useState('');
  const [plt, setPlt] = useState('');
  const astN = num(ast);
  const altN = num(alt);
  const pltN = num(plt);

  const ok = age != null && astN != null && altN != null && pltN != null && altN > 0 && pltN > 0;
  const fib4 = ok ? (age! * astN!) / (pltN! * Math.sqrt(altN!)) : null;

  const cutoffLow = age != null && age >= 65 ? 2.0 : 1.3;
  const judge = fib4 == null
    ? '要入力'
    : fib4 < cutoffLow
      ? '進行肝線維化否定的'
      : fib4 <= 2.67
        ? 'グレーゾーン、追加検査検討'
        : '進行肝線維化の可能性、専門医紹介';

  const interpretation =
    `【臨床解釈・FIB-4 index】\n` +
    `非アルコール性脂肪性肝疾患（NAFLD/MASLD）等の進行肝線維化スクリーニング。\n` +
    `判定（カットオフ）:\n` +
    `・<1.3（65歳以上は<2.0）: 進行線維化（F3-4）否定的（陰性的中率高い）\n` +
    `・1.3-2.67: グレーゾーン → エラストグラフィ・MRエラストグラフィ等の追加評価\n` +
    `・>2.67: 進行肝線維化の可能性 → 消化器/肝臓専門医紹介、肝硬変・HCCサーベイランス検討\n` +
    (ok ? `本症例: ${fib4!.toFixed(2)} → ${judge}\n計算: (${age}歳 × AST ${astN}) / (血小板 ${pltN} × √ALT ${altN})` : '※年齢・AST・ALT・血小板を入力してください');

  const copyText = !ok
    ? 'FIB-4: 要入力（年齢・AST・ALT・血小板）'
    : `FIB-4: ${fib4!.toFixed(2)}（${judge}）\n　計算: (${age}歳 × AST ${astN}) / (血小板 ${pltN} × √ALT ${altN})\n${interpretation}`;

  return (
    <ScoreCard title="FIB-4 index" result={fib4 == null ? '未入力' : `${fib4.toFixed(2)} ${judge}`} copyText={copyText} interpretation={interpretation}>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 4, fontSize: 11 }}>
        <span>AST (U/L)</span>
        <input
          type="number"
          value={ast}
          onChange={(e) => setAst(e.target.value)}
          style={inputStyle}
        />
        <span>ALT (U/L)</span>
        <input
          type="number"
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          style={inputStyle}
        />
        <span>血小板 (×10⁴/µL)</span>
        <input
          type="number"
          value={plt}
          onChange={(e) => setPlt(e.target.value)}
          style={inputStyle}
        />
      </div>
      <div style={{ fontSize: 10, color: '#888', marginTop: 4 }}>
        ※血小板の単位は×10⁴/µL（例: 18.0）。65歳以上カットオフ2.0。
      </div>
    </ScoreCard>
  );
}

// 動脈硬化管理目標 (動硬予防GL2022)
function LipidTarget() {
  const [cat, setCat] = useState<'low' | 'mid' | 'high' | 'sec' | 'sec_high' | ''>('');
  const [ldl, setLdl] = useState('');
  const ldlN = num(ldl);
  const target =
    cat === 'low'
      ? 160
      : cat === 'mid'
        ? 140
        : cat === 'high'
          ? 120
          : cat === 'sec'
            ? 100
            : cat === 'sec_high'
              ? 70
              : null;
  const reach = target != null && ldlN != null ? ldlN < target : null;
  const labels: Record<string, string> = {
    low: '一次予防 低リスク（LDL<160）',
    mid: '一次予防 中リスク（LDL<140）',
    high: '一次予防 高リスク（LDL<120）',
    sec: '二次予防（LDL<100）',
    sec_high: '二次予防+高リスク病態（LDL<70）',
  };
  const interpretation =
    `【臨床解釈・動硬予防GL2022】\n` +
    `カテゴリー別LDL目標:\n` +
    `・一次予防 低リスク: <160 mg/dL（生活習慣指導が中心）\n` +
    `・一次予防 中リスク: <140 mg/dL（生活習慣指導+薬物療法考慮）\n` +
    `・一次予防 高リスク（糖尿病・CKD等）: <120 mg/dL（薬物療法強化）\n` +
    `・二次予防（冠動脈疾患既往）: <100 mg/dL\n` +
    `・二次予防+高リスク病態（糖尿病・CKD・PAD・非心原性脳梗塞・FH・ACS）: <70 mg/dL\n` +
    (cat && ldlN != null
      ? `本症例: ${labels[cat]} / 現状LDL ${ldlN} mg/dL → ${reach ? '達成（維持）' : '未達（高強度スタチン±エゼチミブ・PCSK9阻害薬検討）'}`
      : '※カテゴリーとLDL値を入力すると判定が確定します。');
  const copyText =
    cat && ldlN != null
      ? `動脈硬化管理目標: ${labels[cat]}\n現状LDL ${ldlN}（${reach ? '達成' : '未達'}）\n${interpretation}`
      : cat
        ? `動脈硬化管理目標: ${labels[cat]}\n${interpretation}`
        : '';
  return (
    <ScoreCard
      title="動脈硬化管理目標 (動硬予防GL2022)"
      result={cat ? labels[cat] : '未選択'}
      copyText={copyText}
      interpretation={interpretation}
      note="二次予防かつ高リスク病態: 糖尿病・CKD・末梢動脈疾患・非心原性脳梗塞・FH・ACS"
    >
      {(['low', 'mid', 'high', 'sec', 'sec_high'] as const).map((v) => (
        <label key={v} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '2px 0' }}>
          <input type="radio" checked={cat === v} onChange={() => setCat(v)} />
          {labels[v]}
        </label>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, marginTop: 6 }}>
        <span>LDL現状値</span>
        <input
          type="number"
          value={ldl}
          onChange={(e) => setLdl(e.target.value)}
          style={inputStyle}
        />
        {reach != null && (
          <span style={{ color: reach ? '#2e7d32' : '#c62828' }}>{reach ? '達成' : '未達'}</span>
        )}
      </div>
    </ScoreCard>
  );
}

// PHQ-9
function Phq9() {
  const items = [
    '物事に対する興味/楽しみがほぼない',
    '気分が沈む/憂うつ',
    '寝付き/熟睡困難 or 寝過ぎ',
    '疲れた感じ/気力なし',
    '食欲なし or 食べ過ぎ',
    '自分はダメ人間と感じる',
    '集中困難（新聞/テレビ等）',
    '動作/会話が遅い、または落ち着きがない',
    '死んだ方がよい/自傷を考えた',
  ];
  const [v, setV] = useState<Record<number, number>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ?? 0), 0);
  const allDone = items.every((_, i) => v[i] != null);
  const judge =
    total <= 4 ? 'なし' : total <= 9 ? '軽度' : total <= 14 ? '中等度' : total <= 19 ? '中等度〜重度' : '重度';
  const q9 = (v[8] ?? 0) >= 1;
  const interpretation =
    `【臨床解釈・PHQ-9】\n` +
    `うつ病スクリーニング（27点満点、9項目）。カットオフ10点で大うつ病の感度88%・特異度88%。\n` +
    `・0-4点: なし（経過観察）\n` +
    `・5-9点: 軽度（生活指導、再評価）\n` +
    `・10-14点: 中等度（治療検討、SSRI/SNRI±精神療法）\n` +
    `・15-19点: 中等度〜重度（積極的治療、専門医相談）\n` +
    `・20-27点: 重度（速やかに精神科紹介、入院検討）\n` +
    (allDone ? `本症例: ${total}/27点 → ${judge}` : '※9項目入力で判定が確定します。') +
    (q9 ? '\n⚠ 第9項目（希死念慮）陽性: 直接の評価が必須。安全確保（入院・付き添い等）と精神科への速やかな紹介を検討。' : '');
  const copyText = !allDone
    ? ''
    : `PHQ-9: ${total}/27点（${judge}）` + (q9 ? '\n⚠ 第9項目陽性' : '') + '\n' + interpretation;
  return (
    <ScoreCard title="PHQ-9（うつ）" result={allDone ? `${total}/27 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((q, i) => (
        <LikertRow
          key={i}
          question={`${i + 1}. ${q}`}
          options={[
            { value: 0, label: '0:全くない' },
            { value: 1, label: '1:数日' },
            { value: 2, label: '2:半分以上' },
            { value: 3, label: '3:ほぼ毎日' },
          ]}
          value={v[i] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i]: val }))}
        />
      ))}
      {q9 && (
        <div style={{ fontSize: 11, color: '#c62828', marginTop: 6, padding: 6, background: '#ffebee', borderRadius: 3 }}>
          ⚠ 第9項目で陽性。希死念慮の可能性を直接評価し、必要に応じて精神科紹介を検討。
        </div>
      )}
    </ScoreCard>
  );
}

// GAD-7
function Gad7() {
  const items = [
    '緊張感、不安感、神経質',
    '心配することを止められない/コントロール不能',
    'いろいろなことに心配しすぎる',
    'くつろぐことが困難',
    'じっとしていられない',
    'いらいらして、怒りっぽい',
    '何か恐ろしいことが起きるという恐怖感',
  ];
  const [v, setV] = useState<Record<number, number>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ?? 0), 0);
  const allDone = items.every((_, i) => v[i] != null);
  const judge = total <= 4 ? 'なし' : total <= 9 ? '軽度' : total <= 14 ? '中等度' : '重度';
  const interpretation =
    `【臨床解釈・GAD-7】\n` +
    `全般性不安障害（GAD）スクリーニング（21点満点、7項目）。カットオフ10点で感度89%・特異度82%。\n` +
    `・0-4点: なし（経過観察）\n` +
    `・5-9点: 軽度（生活指導・心理教育、再評価）\n` +
    `・10-14点: 中等度（治療閾値、SSRI/SNRIや認知行動療法を検討）\n` +
    `・15-21点: 重度（積極的治療、専門医相談）\n` +
    (allDone ? `本症例: ${total}/21点 → ${judge}` : '※7項目入力で判定が確定します。') +
    `\n※PHQ-9（うつ）と併用するとうつ・不安の合併評価が可能。`;
  const copyText = !allDone ? '' : `GAD-7: ${total}/21点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="GAD-7（不安）" result={allDone ? `${total}/21 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((q, i) => (
        <LikertRow
          key={i}
          question={`${i + 1}. ${q}`}
          options={[
            { value: 0, label: '0:全くない' },
            { value: 1, label: '1:数日' },
            { value: 2, label: '2:半分以上' },
            { value: 3, label: '3:ほぼ毎日' },
          ]}
          value={v[i] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// AUDIT (10 items, 0-4 each except items 9,10 which are 0/2/4)
function Audit() {
  type Q = { q: string; opts: { value: number; label: string }[] };
  const std4 = [
    { value: 0, label: '0' },
    { value: 1, label: '1' },
    { value: 2, label: '2' },
    { value: 3, label: '3' },
    { value: 4, label: '4' },
  ];
  const std3 = [
    { value: 0, label: '0:なし' },
    { value: 2, label: '2:過去にあり' },
    { value: 4, label: '4:過去1年あり' },
  ];
  const items: Q[] = [
    { q: '1. 飲酒頻度', opts: std4 },
    { q: '2. 飲酒日の量（標準ドリンク）', opts: std4 },
    { q: '3. 1日6ドリンク以上の頻度', opts: std4 },
    { q: '4. 飲酒を止められない頻度', opts: std4 },
    { q: '5. 普段していることができなかった頻度', opts: std4 },
    { q: '6. 朝の迎え酒の頻度', opts: std4 },
    { q: '7. 飲酒後の罪悪感の頻度', opts: std4 },
    { q: '8. 前夜の出来事を思い出せない頻度', opts: std4 },
    { q: '9. 自分または他人を傷つけたことがあるか', opts: std3 },
    { q: '10. 家族/医師から減酒を勧められたことがあるか', opts: std3 },
  ];
  const [v, setV] = useState<Record<number, number>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ?? 0), 0);
  const allDone = items.every((_, i) => v[i] != null);
  const judge =
    total <= 7
      ? '危険性低'
      : total <= 14
        ? '問題飲酒の可能性'
        : total <= 19
          ? '危険な飲酒'
          : 'アルコール依存症の可能性';
  const interpretation =
    `【臨床解釈・AUDIT（WHO）】\n` +
    `40点満点、10項目。\n` +
    `・0-7点: 危険性低（経過観察）\n` +
    `・8-14点: 問題飲酒の可能性（簡易介入：節酒目標・記録指導）\n` +
    `・15-19点: 危険な飲酒・依存症準備状態（節酒外来・専門医紹介検討）\n` +
    `・20-40点: アルコール依存症の可能性（断酒治療、専門医療機関への紹介）\n` +
    (allDone ? `本症例: ${total}/40点 → ${judge}` : '※10項目入力で判定が確定します。') +
    `\n※特定保健指導・健診事後指導の対象選定にも使用される。`;
  const copyText = !allDone ? '' : `AUDIT: ${total}/40点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="AUDIT（飲酒）" result={allDone ? `${total}/40 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((it, i) => (
        <LikertRow
          key={i}
          question={it.q}
          options={it.opts}
          value={v[i] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// K6
function K6() {
  const items = [
    '神経過敏に感じた',
    '絶望的だと感じた',
    'そわそわ落ち着かなく感じた',
    '気分が沈み込み何をしても明るい気分になれなかった',
    '何をするにも骨折りだと感じた',
    '自分は価値のない人間だと感じた',
  ];
  const [v, setV] = useState<Record<number, number>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ?? 0), 0);
  const allDone = items.every((_, i) => v[i] != null);
  const judge = total <= 4 ? '心理的苦痛なし' : total <= 12 ? '軽度〜中等度' : '重度の心理的苦痛、専門医紹介検討';
  const interpretation =
    `【臨床解釈・K6】\n` +
    `心理的苦痛のスクリーニング（24点満点、6項目）。労働安全衛生法のストレスチェック制度でも使用。\n` +
    `・0-4点: 心理的苦痛なし（経過観察）\n` +
    `・5-12点: 軽度〜中等度（生活指導、必要時カウンセリング）\n` +
    `・≥13点: 重度の心理的苦痛（気分・不安障害の可能性、専門医紹介検討）\n` +
    `※産業医面談・特定保健指導での高ストレス者選定基準として広く活用。\n` +
    (allDone ? `本症例: ${total}/24点 → ${judge}` : '※6項目入力で判定が確定します。');
  const copyText = !allDone ? '' : `K6: ${total}/24点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="K6（心理的苦痛）" result={allDone ? `${total}/24 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((q, i) => (
        <LikertRow
          key={i}
          question={`${i + 1}. ${q}`}
          options={[
            { value: 0, label: '0:全くない' },
            { value: 1, label: '1:少しだけ' },
            { value: 2, label: '2:時々' },
            { value: 3, label: '3:たいてい' },
            { value: 4, label: '4:いつも' },
          ]}
          value={v[i] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

const inputStyle: React.CSSProperties = {
  fontSize: 11,
  padding: '4px 6px',
  border: '1px solid #ccc',
  borderRadius: 3,
  width: 80,
};
