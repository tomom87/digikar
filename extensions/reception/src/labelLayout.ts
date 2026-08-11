/**
 * 診察券ラベル（18mm × 70mm）のレイアウト計算ユーティリティ
 *
 * サーバ側（FastAPI）と同一のアルゴリズムをクライアント側でも実行し、
 * プレビュー表示に使用する。印字本体はサーバが計算・実行する。
 */

export type LabelMode = 'A' | 'B2' | 'B3';

export interface LabelLayout {
  mode: LabelMode;
  lines: string[];
  fontSize: number;
  paddedId: string;
}

export const LABEL_CONFIG = {
  MAX_FONT: 5.0,             // mm
  NAME_AREA_W: 45.0,         // mm（バーコード廃止後も ID 表示枠確保のため名 45 / ID 22）
  NAME_AREA_H: 12.0,         // mm
  LINE_HEIGHT_RATIO: 1.3,
  MIN_FS_2LINE: 3.5,         // これ未満になるなら 3行へ
  MODE_A_THRESHOLD: 15,      // よみがな字数 <= これ なら モードA
  YOMI_MAX: 60,
} as const;

/**
 * カタカナ（全角・半角）→ ひらがな変換
 * 長音符「ー」や中黒「・」はそのまま通過
 */
export function kanaToHiragana(str: string): string {
  return str
    .normalize('NFKC')
    .replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60),
    );
}

/**
 * 患者ID を表示用に正規化する。
 * バーコード廃止（2026-04-22）後は先頭ゼロを削除して表示する（例: "0099" → "99"）。
 * 全桁が 0 の場合は "0" を返す。
 */
export function padPatientId(id: string): string {
  const stripped = id.replace(/^0+/, '');
  return stripped || '0';
}

/** スペースを除去したひらがな字数 */
function effectiveCharCount(yomi: string): number {
  return yomi.replace(/[\s\u3000]/g, '').length;
}

/**
 * ラベルレイアウト決定アルゴリズム（サーバと一致させる）
 *
 * @param yomi  ひらがな、姓名間はスペース
 * @param name  漢字 or カタカナ、姓名間はスペース
 * @param patientId  数字文字列（1〜4桁）
 */
export function computeLabelLayout(
  yomi: string,
  name: string,
  patientId: string,
): LabelLayout {
  const paddedId = padPatientId(patientId);
  const yomiStripped = yomi.replace(/[\s\u3000]/g, '');
  const n = effectiveCharCount(yomi);

  if (n === 0) {
    throw new Error('YOMI_EMPTY');
  }
  if (n > LABEL_CONFIG.YOMI_MAX) {
    throw new Error('YOMI_TOO_LONG');
  }

  // ── モードA ──
  if (n <= LABEL_CONFIG.MODE_A_THRESHOLD) {
    const fontSize = Math.min(LABEL_CONFIG.MAX_FONT, LABEL_CONFIG.NAME_AREA_W / n);
    return {
      mode: 'A',
      lines: [yomi, name],
      fontSize: round1(fontSize),
      paddedId,
    };
  }

  // ── モードB: 2行案 ──
  const hasBoundary = /[\s\u3000]/.test(yomi);
  let line1_2: string;
  let line2_2: string;
  if (hasBoundary) {
    const parts = yomi.split(/[\s\u3000]+/);
    line1_2 = parts[0];
    line2_2 = parts.slice(1).join('');
  } else {
    const mid = Math.ceil(n / 2);
    line1_2 = yomiStripped.slice(0, mid);
    line2_2 = yomiStripped.slice(mid);
  }

  const maxChars2 = Math.max(line1_2.length, line2_2.length);
  const fs2 = Math.min(
    LABEL_CONFIG.MAX_FONT,
    LABEL_CONFIG.NAME_AREA_W / maxChars2,
    LABEL_CONFIG.NAME_AREA_H / (2 * LABEL_CONFIG.LINE_HEIGHT_RATIO),
  );

  // ── モードB: 3行案（等分）──
  const perLine = Math.ceil(n / 3);
  const lines3 = [
    yomiStripped.slice(0, perLine),
    yomiStripped.slice(perLine, perLine * 2),
    yomiStripped.slice(perLine * 2),
  ];
  const maxChars3 = Math.max(...lines3.map((l) => l.length));
  const fs3 = Math.min(
    LABEL_CONFIG.MAX_FONT,
    LABEL_CONFIG.NAME_AREA_W / maxChars3,
    LABEL_CONFIG.NAME_AREA_H / (3 * LABEL_CONFIG.LINE_HEIGHT_RATIO),
  );

  if (fs2 >= LABEL_CONFIG.MIN_FS_2LINE) {
    return {
      mode: 'B2',
      lines: [line1_2, line2_2],
      fontSize: round1(fs2),
      paddedId,
    };
  }
  return {
    mode: 'B3',
    lines: lines3,
    fontSize: round1(fs3),
    paddedId,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
