import { computeLabelLayout, type LabelLayout } from './labelLayout';

interface PatientLabelProps {
  /** ひらがな（姓名間スペース可） */
  yomi: string;
  /** 漢字 or カタカナ（姓名間スペース可） */
  name: string;
  /** 数字文字列（1〜4桁、内部でゼロパディング） */
  patientId: string;
  /** プレビュー拡大倍率 */
  scale?: number;
}

/**
 * 診察券ラベル（18mm × 70mm）のプレビュー表示
 *
 * ブラウザ印刷（browserPrint.ts）と同一のアルゴリズムでレイアウトを
 * 計算し、サイドパネル上で SVG として表示する。ここで見た内容が
 * そのまま P-touch P750W で印刷される。
 *
 * レイアウト（2026-04-22 バーコード廃止、ID 大きく目視表示）：
 *   - 氏名エリア：x=3〜48（幅 45mm × 高 12mm、中央 x=25.5）
 *   - ID 表示エリア：x=48〜67（幅 約19mm × 高 12mm、中央 x=57.5）
 */
export default function PatientLabel({
  yomi,
  name,
  patientId,
  scale = 3.5,
}: PatientLabelProps) {
  let layout: LabelLayout | null = null;
  let layoutError: string | null = null;
  try {
    layout = computeLabelLayout(yomi, name, patientId);
  } catch (err) {
    layoutError = err instanceof Error ? err.message : 'LAYOUT_ERROR';
  }

  if (layoutError || !layout) {
    return (
      <div style={{ color: '#e53935', fontSize: 12, padding: 8 }}>
        レイアウト計算エラー: {layoutError ?? '不明'}
      </div>
    );
  }

  const { mode, lines, fontSize, paddedId } = layout;

  // 各モードの y 座標
  const yPositions = (() => {
    if (mode === 'A' || mode === 'B2') {
      // 2段：上下中心 6mm, 12mm（テキスト baseline 用に +0.25*fontSize）
      return [6 + fontSize * 0.25, 12 + fontSize * 0.25];
    }
    // B3：3段：中心 5, 9, 13
    return [
      5 + fontSize * 0.25,
      9 + fontSize * 0.25,
      13 + fontSize * 0.25,
    ];
  })();

  const W_MM = 70;
  const H_MM = 18;
  const w = W_MM * scale;
  const h = H_MM * scale;

  return (
    <div>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 4 }}>
        モード {mode} / フォント {fontSize}mm / ID {paddedId}
      </div>
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${W_MM} ${H_MM}`}
        style={{ border: '1px solid #bbb', background: '#fff' }}
      >
        {/* テープ下地 */}
        <rect x="0" y="0" width={W_MM} height={H_MM} fill="#fffef8" />
        {/* 非印字マージン */}
        <rect x="0" y="0" width={W_MM} height="3" fill="#eee" />
        <rect x="0" y="15" width={W_MM} height="3" fill="#eee" />
        <rect x="0" y="0" width="3" height={H_MM} fill="#eee" />
        <rect x="67" y="0" width="3" height={H_MM} fill="#eee" />

        {/* 氏名エリアのテキスト（x=3〜48 の中央 = 25.5） */}
        {lines.map((line, i) => (
          <text
            key={i}
            x="25.5"
            y={yPositions[i]}
            textAnchor="middle"
            fontSize={fontSize}
            fontWeight="700"
            fill="#000"
            fontFamily='"Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif'
          >
            {line}
          </text>
        ))}

        {/* 患者ID 大きく目視表示（x=48〜67 中央 = 57.5） */}
        <text
          x="57.5"
          y="11.5"
          textAnchor="middle"
          fontSize="6.5"
          fontWeight="800"
          fill="#000"
          fontFamily='Consolas, "Courier New", monospace'
          letterSpacing="0.2"
        >
          {paddedId}
        </text>
      </svg>
    </div>
  );
}
