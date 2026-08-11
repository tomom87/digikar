import { useState } from 'react';
import { CheckRow, LikertRow, ScoreCard } from './ui';

export function ElderlySection() {
  return (
    <div>
      <Cfs />
      <MnaSf />
      <Barthel />
      <LawtonIadl />
      <Cam />
      <Painad />
      <Ppi />
      <Polypharmacy />
      <ReferenceLinks />
    </div>
  );
}

// CFS
function Cfs() {
  const [val, setVal] = useState<number | null>(null);
  const labels = [
    '1: Very Fit（強健・運動習慣）',
    '2: Well（活動的・症状なし）',
    '3: Managing Well（症状はあるがコントロール良好）',
    '4: Vulnerable（症状あり・生活活動低下）',
    '5: Mildly Frail（IADL障害あり）',
    '6: Moderately Frail（ADL一部介助）',
    '7: Severely Frail（ADL全介助・認知低下）',
    '8: Very Severely Frail（終末期に近い）',
    '9: Terminally Ill（余命6か月未満）',
  ];
  const interpMap = [
    'CFS 1-3（Robust）: 標準治療を通常どおり提供可能。予後良好。',
    'CFS 1-3（Robust）: 標準治療を通常どおり提供可能。予後良好。',
    'CFS 1-3（Robust）: 標準治療を通常どおり提供可能。予後良好。',
    'CFS 4（Pre-frail）: フレイル予備群。運動・栄養介入で進行抑制を。',
    'CFS 5-6（Frail）: 治療強度を個別調整。多職種連携・服薬整理・転倒予防。',
    'CFS 5-6（Frail）: 治療強度を個別調整。多職種連携・服薬整理・転倒予防。',
    'CFS 7-9（Severe〜Terminal）: 侵襲的治療の利益・負担評価を慎重に。ACP・緩和的視点を含めて判断。',
    'CFS 7-9（Severe〜Terminal）: 侵襲的治療の利益・負担評価を慎重に。ACP・緩和的視点を含めて判断。',
    'CFS 7-9（Severe〜Terminal）: 侵襲的治療の利益・負担評価を慎重に。ACP・緩和的視点を含めて判断。',
  ];
  const interpretation = val != null
    ? `【臨床解釈・CFS（Rockwood）】\n本症例: ${labels[val - 1]}\n${interpMap[val - 1]}\n出典: Rockwood K et al. CMAJ 2005`
    : '【臨床解釈】1（Very Fit）〜9（Terminally Ill）の9段階で総合的虚弱度を評価。治療強度・予後判断に用いる。';
  const copyText = val != null ? `CFS: ${labels[val - 1]}\n${interpretation}` : '';
  return (
    <ScoreCard title="CFS（Clinical Frailty Scale）" result={val != null ? `${val}` : '未選択'} copyText={copyText} interpretation={interpretation}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {labels.map((l, i) => (
          <button
            key={i}
            onClick={() => setVal(i + 1)}
            style={{
              fontSize: 10,
              padding: '4px 6px',
              border: '1px solid #ccc',
              background: val === i + 1 ? '#1e6f5c' : '#fff',
              color: val === i + 1 ? '#fff' : '#333',
              borderRadius: 3,
              cursor: 'pointer',
            }}
          >
            {l}
          </button>
        ))}
      </div>
    </ScoreCard>
  );
}

// MNA-SF
function MnaSf() {
  // 6項目 max 14点
  type Q = { id: string; q: string; opts: { value: number; label: string }[] };
  const items: Q[] = [
    {
      id: 'a',
      q: 'A. 過去3か月の食事量減少',
      opts: [
        { value: 0, label: '0:著しい減少' },
        { value: 1, label: '1:中程度の減少' },
        { value: 2, label: '2:減少なし' },
      ],
    },
    {
      id: 'b',
      q: 'B. 過去3か月の体重減少',
      opts: [
        { value: 0, label: '0:>3kg減' },
        { value: 1, label: '1:不明' },
        { value: 2, label: '2:1-3kg減' },
        { value: 3, label: '3:減少なし' },
      ],
    },
    {
      id: 'c',
      q: 'C. 自力歩行',
      opts: [
        { value: 0, label: '0:寝たきり' },
        { value: 1, label: '1:車椅子離脱可' },
        { value: 2, label: '2:外出可' },
      ],
    },
    {
      id: 'd',
      q: 'D. 過去3か月の精神的ストレス・急性疾患',
      opts: [
        { value: 0, label: '0:はい' },
        { value: 2, label: '2:いいえ' },
      ],
    },
    {
      id: 'e',
      q: 'E. 神経・精神的問題',
      opts: [
        { value: 0, label: '0:重度認知症/うつ' },
        { value: 1, label: '1:軽度認知症' },
        { value: 2, label: '2:なし' },
      ],
    },
    {
      id: 'f',
      q: 'F. BMI または ふくらはぎ周囲長',
      opts: [
        { value: 0, label: '0:BMI<19' },
        { value: 1, label: '1:19-21' },
        { value: 2, label: '2:21-23' },
        { value: 3, label: '3:≥23' },
      ],
    },
  ];
  const [v, setV] = useState<Record<string, number>>({});
  const total = items.reduce((s, i) => s + (v[i.id] ?? 0), 0);
  const allSelected = items.every((i) => v[i.id] != null);
  const judge = !allSelected ? '未完了' : total >= 12 ? '栄養状態良好' : total >= 8 ? 'At risk（栄養不良リスク）' : '低栄養';
  const interpretation =
    `【臨床解釈・MNA-SF】\n` +
    `判定基準（14点満点）:\n` +
    `・12-14点: 栄養状態良好（経過観察）\n` +
    `・8-11点: At risk（栄養不良リスクあり、介入検討：栄養指導、経口補助食品、定期再評価）\n` +
    `・0-7点: 低栄養（積極的栄養介入：管理栄養士介入、ONS、原疾患検索）\n` +
    (allSelected ? `本症例: ${total}点 → ${judge}` : '※全6項目選択後に判定が確定します。');
  const copyText = !allSelected ? '' : `MNA-SF: ${total}点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="MNA-SF" result={allSelected ? `${total}点 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((i) => (
        <LikertRow
          key={i.id}
          question={i.q}
          options={i.opts}
          value={v[i.id] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i.id]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// Barthel Index
function Barthel() {
  const items: { id: string; q: string; opts: { value: number; label: string }[] }[] = [
    { id: 'feed', q: '食事', opts: [{ value: 10, label: '10:自立' }, { value: 5, label: '5:部分介助' }, { value: 0, label: '0:全介助' }] },
    { id: 'bath', q: '入浴', opts: [{ value: 5, label: '5:自立' }, { value: 0, label: '0:介助' }] },
    { id: 'groom', q: '整容', opts: [{ value: 5, label: '5:自立' }, { value: 0, label: '0:介助' }] },
    { id: 'dress', q: '更衣', opts: [{ value: 10, label: '10:自立' }, { value: 5, label: '5:部分' }, { value: 0, label: '0:全介助' }] },
    { id: 'bowel', q: '排便コントロール', opts: [{ value: 10, label: '10:正常' }, { value: 5, label: '5:時々失禁' }, { value: 0, label: '0:失禁' }] },
    { id: 'bladder', q: '排尿コントロール', opts: [{ value: 10, label: '10:正常' }, { value: 5, label: '5:時々' }, { value: 0, label: '0:失禁' }] },
    { id: 'toilet', q: 'トイレ動作', opts: [{ value: 10, label: '10:自立' }, { value: 5, label: '5:部分' }, { value: 0, label: '0:不可' }] },
    { id: 'transfer', q: '移乗', opts: [{ value: 15, label: '15:自立' }, { value: 10, label: '10:見守り' }, { value: 5, label: '5:重介助' }, { value: 0, label: '0:不可' }] },
    { id: 'walk', q: '歩行', opts: [{ value: 15, label: '15:自立' }, { value: 10, label: '10:介助' }, { value: 5, label: '5:車椅子' }, { value: 0, label: '0:不可' }] },
    { id: 'stairs', q: '階段', opts: [{ value: 10, label: '10:自立' }, { value: 5, label: '5:介助' }, { value: 0, label: '0:不可' }] },
  ];
  const [v, setV] = useState<Record<string, number>>({});
  const total = items.reduce((s, i) => s + (v[i.id] ?? 0), 0);
  const judge = total >= 95 ? '自立' : total >= 60 ? '部分自立' : total >= 40 ? '部分介助' : '全介助';
  const allDone = items.every((i) => v[i.id] != null);
  const interpretation =
    `【臨床解釈・Barthel Index】\n` +
    `判定（100点満点・ADL自立度）:\n` +
    `・95-100点: 自立\n` +
    `・60-90点: 部分自立（介助一部要、地域生活継続可能なレベル）\n` +
    `・40-55点: 部分介助（中等度介助、施設入所検討域）\n` +
    `・<40点: 全介助（高度ADL障害、24時間介護要レベル）\n` +
    (allDone ? `本症例: ${total}/100点 → ${judge}` : '※全10項目入力で判定が確定します。') +
    `\n※介護保険主治医意見書のADL記載に転用可能`;
  const copyText = !allDone ? '' : `Barthel Index: ${total}/100点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="Barthel Index" result={allDone ? `${total}/100` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((i) => (
        <LikertRow
          key={i.id}
          question={i.q}
          options={i.opts}
          value={v[i.id] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i.id]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// Lawton IADL
function LawtonIadl() {
  // 各項目0-1で計8項目（女性版）。男性は4項目（女性向け項目除く）が一般的だが本ツールは8項目で記録
  const items = [
    '電話の使用',
    '買い物',
    '食事の準備',
    '家事',
    '洗濯',
    '交通手段',
    '服薬管理',
    '金銭管理',
  ];
  const [v, setV] = useState<Record<number, boolean>>({});
  const total = items.reduce((s, _, i) => s + (v[i] ? 1 : 0), 0);
  const interpretation =
    `【臨床解釈・Lawton IADL】\n` +
    `8点満点（各項目の自立=1）。手段的ADL（在宅生活継続に必要な高次機能）の評価。\n` +
    `・8点: 自立（独居可能）\n` +
    `・5-7点: 一部依存（軽度介助・声掛けで対応）\n` +
    `・<5点: 著明な依存（同居支援・介護サービス導入検討）\n` +
    `本症例: ${total}/8点\n` +
    `※認知症のスクリーニングでも有用（特に金銭管理・服薬管理の低下に注目）。`;
  const copyText = `Lawton IADL: ${total}/8点\n${interpretation}`;
  return (
    <ScoreCard title="Lawton IADL" result={`${total}/8`} copyText={copyText} interpretation={interpretation}>
      {items.map((q, i) => (
        <CheckRow
          key={i}
          label={q + '（自立=1）'}
          points={1}
          checked={!!v[i]}
          onChange={(c) => setV((s) => ({ ...s, [i]: c }))}
        />
      ))}
    </ScoreCard>
  );
}

// CAM
function Cam() {
  const [a, setA] = useState(false);
  const [b, setB] = useState(false);
  const [c, setC] = useState(false);
  const [d, setD] = useState(false);
  const positive = a && b && (c || d);
  const interpretation =
    `【臨床解釈・CAM（Confusion Assessment Method）】\n` +
    `判定基準: A（急性発症と変動）+ B（注意散漫）かつ（C 思考解体 または D 意識レベル変化）でせん妄陽性。\n` +
    `感度94%・特異度89%（高齢者対象）。\n` +
    (positive
      ? `本症例: 陽性 → 原因検索（DELIRIUMS：感染・電解質・薬剤・脱水・低酸素・代謝・痛み等）と環境調整・原疾患治療を直ちに開始。\n抗精神病薬（リスペリドン少量等）は最終手段、せん妄リスクのあるBZ/抗コリン薬は中止検討。`
      : `本症例: 陰性 → 経過観察。リスク因子（高齢・認知症・手術後・複数併用薬）あればCAM定期評価を継続。`);
  const copyText = `CAM: ${positive ? 'せん妄陽性' : '陰性'}（A=${a}, B=${b}, C=${c}, D=${d}）\n${interpretation}`;
  return (
    <ScoreCard title="CAM（せん妄）" result={positive ? '陽性' : '陰性'} copyText={copyText} interpretation={interpretation} note="A+Bかつ(CまたはD)で陽性。">
      <CheckRow label="A: 急性発症と変動" points={0} checked={a} onChange={setA} />
      <CheckRow label="B: 注意散漫" points={0} checked={b} onChange={setB} />
      <CheckRow label="C: 思考の解体" points={0} checked={c} onChange={setC} />
      <CheckRow label="D: 意識レベル変化" points={0} checked={d} onChange={setD} />
    </ScoreCard>
  );
}

// PAINAD
function Painad() {
  const items: { id: string; q: string; opts: { value: number; label: string }[] }[] = [
    { id: 'breath', q: '呼吸（声を伴わない）', opts: [{ value: 0, label: '0:正常' }, { value: 1, label: '1:時々努力呼吸' }, { value: 2, label: '2:雑音/過換気' }] },
    { id: 'voc', q: 'ネガティブな発声', opts: [{ value: 0, label: '0:なし' }, { value: 1, label: '1:時々うめき' }, { value: 2, label: '2:繰返し叫び' }] },
    { id: 'face', q: '表情', opts: [{ value: 0, label: '0:微笑/無表情' }, { value: 1, label: '1:悲しい/不安' }, { value: 2, label: '2:しかめ面' }] },
    { id: 'body', q: 'ボディランゲージ', opts: [{ value: 0, label: '0:リラックス' }, { value: 1, label: '1:緊張' }, { value: 2, label: '2:硬直/拳' }] },
    { id: 'console', q: '慰めやすさ', opts: [{ value: 0, label: '0:不要' }, { value: 1, label: '1:声/接触で軽減' }, { value: 2, label: '2:慰め不可' }] },
  ];
  const [v, setV] = useState<Record<string, number>>({});
  const total = items.reduce((s, i) => s + (v[i.id] ?? 0), 0);
  const judge = total <= 1 ? '疼痛なし-軽度' : total <= 3 ? '軽-中等度' : total <= 6 ? '中等度' : '重度';
  const allDone = items.every((i) => v[i.id] != null);
  const interpretation =
    `【臨床解釈・PAINAD】\n` +
    `言語的訴えが困難な認知症患者の疼痛評価ツール（5項目10点満点）。\n` +
    `・0-1点: 疼痛なし-軽度（経過観察）\n` +
    `・2-3点: 軽-中等度（疼痛介入検討、アセトアミノフェン等）\n` +
    `・4-6点: 中等度（積極的鎮痛、原因検索）\n` +
    `・7-10点: 重度（強オピオイド検討、専門医相談、原疾患精査）\n` +
    (allDone ? `本症例: ${total}/10点 → ${judge}` : '※5項目入力で判定が確定します。');
  const copyText = !allDone ? '' : `PAINAD: ${total}/10点（${judge}）\n${interpretation}`;
  return (
    <ScoreCard title="PAINAD" result={allDone ? `${total}/10 ${judge}` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((i) => (
        <LikertRow
          key={i.id}
          question={i.q}
          options={i.opts}
          value={v[i.id] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i.id]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// PPI
function Ppi() {
  const items: { id: string; q: string; opts: { value: number; label: string }[] }[] = [
    {
      id: 'pps',
      q: 'PPS（Palliative Performance Scale）',
      opts: [
        { value: 0, label: '0: PPS 60-100' },
        { value: 2.5, label: '2.5: PPS 30-50' },
        { value: 4, label: '4: PPS 10-20' },
      ],
    },
    {
      id: 'oral',
      q: '経口摂取量',
      opts: [
        { value: 0, label: '0: 普通' },
        { value: 1, label: '1: 中等度減' },
        { value: 2.5, label: '2.5: 著減' },
      ],
    },
    { id: 'edema', q: '浮腫', opts: [{ value: 0, label: '0: なし' }, { value: 1, label: '1: あり' }] },
    {
      id: 'dyspnea',
      q: '安静時呼吸困難',
      opts: [{ value: 0, label: '0: なし' }, { value: 3.5, label: '3.5: あり' }],
    },
    { id: 'delirium', q: 'せん妄', opts: [{ value: 0, label: '0: なし' }, { value: 4, label: '4: あり' }] },
  ];
  const [v, setV] = useState<Record<string, number>>({});
  const total = items.reduce((s, i) => s + (v[i.id] ?? 0), 0);
  const judge = total > 6 ? '3週間以下の予後（参考）' : total > 4 ? '6週間以下の予後（参考）' : '上記基準未満';
  const allDone = items.every((i) => v[i.id] != null);
  const interpretation =
    `【臨床解釈・PPI（Palliative Prognostic Index）】\n` +
    `がん終末期患者の生命予後予測ツール。\n` +
    `・>6点: 3週間以下の予後の可能性（感度83%、特異度85%）\n` +
    `・>4点: 6週間以下の予後の可能性（感度79%、特異度77%）\n` +
    `・≤4点: 上記基準未満（より長い予後可能性）\n` +
    (allDone
      ? `本症例: ${total}点 → ${judge}\n` +
        (total > 6
          ? '【推奨】3週以内に病態急変の可能性。家族とのACP・看取りの場所決定・症状緩和の最適化を急ぐ。'
          : total > 4
            ? '【推奨】6週以内に病態進行の可能性。退院調整・在宅/ホスピス検討、家族へ予後説明。'
            : '【推奨】数か月単位の予後可能性。原疾患治療と緩和を並行、定期再評価。')
      : '※全5項目入力で判定が確定します。') +
    `\n出典: Morita T et al. Support Care Cancer 1999`;
  const copyText = !allDone ? '' : `PPI: ${total}点（${judge}、参考値）\n${interpretation}`;
  return (
    <ScoreCard title="PPI（終末期予後予測）" result={allDone ? `${total}点` : '未完了'} copyText={copyText} interpretation={interpretation}>
      {items.map((i) => (
        <LikertRow
          key={i.id}
          question={i.q}
          options={i.opts}
          value={v[i.id] ?? null}
          onChange={(val) => setV((s) => ({ ...s, [i.id]: val }))}
        />
      ))}
    </ScoreCard>
  );
}

// ポリファーマシー（簡易版：手動入力＋キーワード判定）
const CAUTION_LIST: { keywords: string[]; category: string; risk: string; rec: string }[] = [
  {
    keywords: ['ジアゼパム', 'エチゾラム', 'ロラゼパム', 'アルプラゾラム', 'ブロチゾラム', 'トリアゾラム', 'フルニトラゼパム'],
    category: 'ベンゾジアゼピン系',
    risk: '転倒・骨折、認知機能低下、過鎮静、せん妄、依存',
    rec: '可能な限り使用を控える、減量・中止/非BZ系への切替検討',
  },
  {
    keywords: ['アミトリプチリン', 'イミプラミン', 'クロミプラミン', 'ノルトリプチリン', 'アモキサピン'],
    category: '三環系抗うつ薬',
    risk: '抗コリン作用（口渇/便秘/認知低下/尿閉）、起立性低血圧',
    rec: '可能な限り使用を控える',
  },
  {
    keywords: ['リスペリドン', 'オランザピン', 'クエチアピン', 'ハロペリドール', 'スルピリド'],
    category: '抗精神病薬',
    risk: '錐体外路症状、転倒、過鎮静、誤嚥',
    rec: '使用は最小限・低用量から、定期的な必要性評価',
  },
  {
    keywords: ['ジゴキシン'],
    category: 'ジギタリス',
    risk: '中毒（食欲低下、悪心、徐脈、不整脈）',
    rec: '低用量、血中濃度モニタ',
  },
  {
    keywords: ['フロセミド', 'トリクロルメチアジド', 'ヒドロクロロチアジド'],
    category: '利尿薬',
    risk: '脱水、電解質異常、腎機能悪化、転倒',
    rec: '最小有効量、電解質モニタ',
  },
  {
    keywords: ['プラゾシン', 'タムスロシン', 'ナフトピジル'],
    category: 'α遮断薬',
    risk: '起立性低血圧、転倒',
    rec: '夜間頻尿時は他剤検討',
  },
  {
    keywords: ['クロルフェニラミン', 'プロメタジン', 'ジフェンヒドラミン'],
    category: '第一世代抗ヒスタミン薬',
    risk: '抗コリン作用、認知機能低下、過鎮静',
    rec: '第二世代への切替',
  },
  {
    keywords: ['シメチジン', 'ファモチジン', 'ラニチジン'],
    category: 'H2受容体拮抗薬',
    risk: 'せん妄、認知機能低下',
    rec: 'PPIへの切替検討',
  },
  {
    keywords: ['メトクロプラミド'],
    category: '制吐薬（メトクロプラミド）',
    risk: '錐体外路症状',
    rec: '短期使用に限定',
  },
  {
    keywords: ['センノシド', 'センナ', 'ピコスルファート'],
    category: '刺激性緩下薬',
    risk: '電解質異常、依存',
    rec: '酸化マグネシウム等の浸透圧性を優先',
  },
  {
    keywords: ['ロキソプロフェン', 'ジクロフェナク', 'インドメタシン', 'セレコキシブ'],
    category: 'NSAIDs',
    risk: '腎機能悪化、消化管出血、心血管リスク',
    rec: 'アセトアミノフェン優先、必要時最小量・短期間',
  },
  {
    keywords: ['グリベンクラミド', 'グリクラジド', 'グリメピリド'],
    category: 'スルホニル尿素（SU）',
    risk: '低血糖（特にグリベンクラミド）',
    rec: 'グリベンクラミド回避、他剤への変更検討',
  },
  {
    keywords: ['オキシブチニン', 'ソリフェナシン', 'プロピベリン', 'イミダフェナシン'],
    category: '過活動膀胱治療薬（抗コリン）',
    risk: '抗コリン作用、認知機能低下、口渇、便秘',
    rec: 'ミラベグロン等β3作動薬への切替検討',
  },
];

function Polypharmacy() {
  const [text, setText] = useState('');
  const found = CAUTION_LIST.flatMap((cat) => {
    const hits = cat.keywords.filter((k) => text.includes(k));
    return hits.length > 0 ? [{ ...cat, hits }] : [];
  });
  const copyText = found.length === 0
    ? 'ポリファーマシーチェック: 慎重投与リスト該当薬剤なし'
    : `ポリファーマシーチェック\n` +
      found
        .map(
          (f) =>
            `⚠ ${f.category}（${f.hits.join(', ')}）\n　【リスク】${f.risk}\n　【推奨】${f.rec}`,
        )
        .join('\n') +
      '\n（出典: 高齢者の安全な薬物療法ガイドライン2025）';
  return (
    <ScoreCard
      title="ポリファーマシーチェック（簡易）"
      result={found.length === 0 ? '該当なし' : `${found.length}系統`}
      copyText={copyText}
      note="処方薬剤名を改行/カンマ区切りで貼付してください。GL2025の主要系統を簡易マッチング。"
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'例:\nロキソプロフェン\nファモチジン\nアムロジピン'}
        rows={4}
        style={{
          width: '100%',
          fontSize: 11,
          padding: 6,
          border: '1px solid #ccc',
          borderRadius: 3,
          boxSizing: 'border-box',
        }}
      />
      {found.length > 0 && (
        <div style={{ marginTop: 6 }}>
          {found.map((f, i) => (
            <div key={i} style={{ fontSize: 10, color: '#c62828', marginBottom: 4 }}>
              <strong>⚠ {f.category}</strong>（{f.hits.join(', ')}）<br />
              リスク: {f.risk}<br />
              推奨: {f.rec}
            </div>
          ))}
        </div>
      )}
    </ScoreCard>
  );
}

function ReferenceLinks() {
  return (
    <ScoreCard title="参考情報（評価補助）">
      <div style={{ fontSize: 10, lineHeight: 1.6, color: '#444' }}>
        ・STOPP/START: 欧州由来。潜在的不適切処方/過小処方の検出基準<br />
        ・Beers Criteria: 米国老年医学会、高齢者で潜在的に不適切な薬剤リスト<br />
        ・日本版抗コリン薬リスクスケール（GL2025新規）: 自動算出はv2予定<br />
        <br />
        ※「高齢者の安全な薬物療法ガイドライン2025」ではBeers/STOPP/STARTを評価参考として使用。
      </div>
    </ScoreCard>
  );
}

