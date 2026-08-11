/**
 * デジカル「月計表」PDF パーサ
 *
 * 月計表PDFは以下の構造（実観測ベース）:
 *   - 1ページ目に「YYYY年M月」のヘッダ
 *   - 表ヘッダ列: 日 / 曜 / 初診 / 再診 / 件数 / 点数 / 医療収益 / 自費金額 / 患者請求額 / 入金額 / 調整金額
 *   - 1日〜末日の行（休診日も0で出る場合あり）
 *   - 末尾に「合計」行
 *
 * pdfjs-dist でテキスト＋座標を取り、Y座標で行グルーピング → X座標でソートしてセル化する。
 */

import * as pdfjsLib from 'pdfjs-dist';

// Chrome拡張内で worker を使わずに済ませる（小〜中サイズPDFなら問題なし）
// 大きなPDFでも月計表は数十KBなのでメインスレッドで十分
pdfjsLib.GlobalWorkerOptions.workerSrc = '';

export interface DailyRow {
  visitDate: string;          // YYYY-MM-DD
  weekday?: string;           // 月/火/水/木/金/土/日
  firstVisitCount: number;
  revisitCount: number;
  totalVisits: number;
  points: number;
  medicalRevenue: number;
  selfPayAmount: number;
  patientChargedAmount: number;
  paidAmount: number;
  adjustmentAmount: number;
}

export interface ParsedMonthlySummary {
  yearMonth: string;          // YYYY-MM
  rows: DailyRow[];
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
}

/** ページから (x, y, str) のテキストアイテムを取り出す */
async function extractTextItems(pdfDoc: pdfjsLib.PDFDocumentProxy, pageNum: number): Promise<PdfTextItem[]> {
  const page = await pdfDoc.getPage(pageNum);
  const tc = await page.getTextContent();
  const items: PdfTextItem[] = [];
  for (const it of tc.items as Array<{ str: string; transform: number[] }>) {
    if (!it.str || !it.str.trim()) continue;
    items.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
  }
  return items;
}

/** Y座標が近い（同じ行）を判定するしきい値 */
const ROW_Y_TOLERANCE = 3;

/** items を行ごとにグループ化 */
function groupByRow(items: PdfTextItem[]): PdfTextItem[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: PdfTextItem[][] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - it.y) <= ROW_Y_TOLERANCE) {
      last.push(it);
    } else {
      rows.push([it]);
    }
  }
  // 各行内でX昇順
  for (const r of rows) r.sort((a, b) => a.x - b.x);
  return rows;
}

/** "1,234" → 1234 の数値変換（カンマ・全角・空文字を許容、不正は0） */
function toInt(s: string): number {
  if (!s) return 0;
  const cleaned = s
    .replace(/[,\s ]/g, '')
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xFEE0));
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** ヘッダから「YYYY年M月」を抽出 */
function extractYearMonth(rows: PdfTextItem[][]): string | null {
  for (const r of rows.slice(0, 10)) {
    const text = r.map((c) => c.str).join('');
    const m = text.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/);
    if (m) {
      const yyyy = m[1];
      const mm = String(Number(m[2])).padStart(2, '0');
      return `${yyyy}-${mm}`;
    }
  }
  return null;
}

/**
 * 「日」列にある値（1〜31）から始まる行を data row として拾い、
 * 直後の 9 つの数値（曜日+9数値=10カラム、または曜日込み11カラム）を割り当てる。
 *
 * 期待される行構成:
 *   [日, 曜, 初診, 再診, 件数, 点数, 医療収益, 自費, 患者請求, 入金, 調整]
 */
function parseDailyRows(rows: PdfTextItem[][], yearMonth: string): DailyRow[] {
  const [yyyy, mm] = yearMonth.split('-').map(Number);
  const lastDay = new Date(yyyy, mm, 0).getDate();
  const result: DailyRow[] = [];

  for (const row of rows) {
    if (row.length < 5) continue;
    const cells = row.map((c) => c.str.trim());

    // 1セル目が日付（1〜31）か?
    const dayCell = cells[0];
    const dayMatch = dayCell.match(/^(\d{1,2})$/);
    if (!dayMatch) continue;
    const day = Number(dayMatch[1]);
    if (day < 1 || day > lastDay) continue;

    // 2セル目が曜日（漢字1文字、月/火/水/木/金/土/日）か?
    const weekdayCell = cells[1] || '';
    const isWeekday = /^[月火水木金土日]$/.test(weekdayCell);

    // 数値列の先頭インデックス
    const numStart = isWeekday ? 2 : 1;
    const nums = cells.slice(numStart).map(toInt);

    // 9つの数値が揃わない行はスキップ（ヘッダ・合計行など）
    if (nums.length < 9) continue;

    const visitDate = `${yyyy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    result.push({
      visitDate,
      weekday: isWeekday ? weekdayCell : undefined,
      firstVisitCount: nums[0],
      revisitCount: nums[1],
      totalVisits: nums[2],
      points: nums[3],
      medicalRevenue: nums[4],
      selfPayAmount: nums[5],
      patientChargedAmount: nums[6],
      paidAmount: nums[7],
      adjustmentAmount: nums[8],
    });
  }

  // 同じ日付が複数回検出された場合は最初の1件のみ採用
  const dedup = new Map<string, DailyRow>();
  for (const r of result) {
    if (!dedup.has(r.visitDate)) dedup.set(r.visitDate, r);
  }
  return Array.from(dedup.values()).sort((a, b) => a.visitDate.localeCompare(b.visitDate));
}

/** 月計表 PDF をパース */
export async function parseMonthlySummary(file: File): Promise<ParsedMonthlySummary> {
  const buf = await file.arrayBuffer();
  const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;

  const allRows: PdfTextItem[][] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const items = await extractTextItems(pdfDoc, p);
    const rows = groupByRow(items);
    allRows.push(...rows);
  }

  const yearMonth = extractYearMonth(allRows);
  if (!yearMonth) {
    throw new Error('YYYY年M月 のヘッダが見つかりません。月計表PDFか確認してください');
  }

  const rows = parseDailyRows(allRows, yearMonth);
  if (rows.length === 0) {
    throw new Error('日別行を抽出できませんでした。月計表PDFか確認してください');
  }

  return { yearMonth, rows };
}

/** ファイル名から digikar_job_id（UUIDっぽい文字列）を抽出する補助 */
export function extractJobIdFromFilename(filename: string): string | undefined {
  const m = filename.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m ? m[0] : undefined;
}
