/**
 * ブラウザ印刷（本経路）
 *
 * 印刷ボタン押下でラベル内容を @page 70×18mm の HTML に焼いて新規タブに開き、
 * ブラウザの標準印刷ダイアログを自動起動する。ユーザは P-touch プリンタを
 * 選んで印刷する。b-PAC も lbx テンプレートも不要。
 *
 * 流れ：
 *   1. ラベル内容からレイアウト計算 & SVG 構築
 *   2. @page size 70mm×18mm の HTML を blob URL で新規タブに開く
 *   3. 新規タブ側で window.onload → window.print()
 *   4. ユーザは印刷ダイアログで Brother PT-P750W を選択して印字
 *
 * 初回セットアップ：P-touch ドライバの印刷設定で
 * 「用紙サイズ: 18mm 連続長テープ」にしておくこと（24mm になっていると潰れる）。
 *
 * レイアウト（2026-04-22 バーコード廃止、ID 大きく目視表示）：
 *   - 氏名エリア：x=3〜48（幅 45mm × 高 12mm、中央 x=25.5）
 *   - ID 表示エリア：x=48〜67（幅 約19mm × 高 12mm、中央 x=57.5）
 *   - 非印字マージン：上下左右 3mm
 */

import { computeLabelLayout, type LabelLayout } from './labelLayout';

interface BrowserPrintInput {
  yomi: string;       // ひらがな（スペース可）
  name: string;       // 漢字（スペース可）
  patientId: string;  // 数字文字列（1〜4桁）
}

/** LabelLayout から印刷用 SVG 文字列を生成 */
function buildLabelSvg(layout: LabelLayout): string {
  const { mode, lines, fontSize, paddedId } = layout;

  const yPositions =
    mode === 'B3'
      ? [5 + fontSize * 0.25, 9 + fontSize * 0.25, 13 + fontSize * 0.25]
      : [6 + fontSize * 0.25, 12 + fontSize * 0.25];

  // テキスト要素（氏名エリア x=3〜48 の中央 = x=25.5）
  const textElements = lines
    .map(
      (line, i) =>
        `<text x="25.5" y="${yPositions[i]}" text-anchor="middle" ` +
        `font-size="${fontSize}" font-weight="700" fill="#000" ` +
        `font-family='&quot;Hiragino Kaku Gothic ProN&quot;, &quot;Yu Gothic&quot;, &quot;Meiryo&quot;, sans-serif'>` +
        `${escapeXml(line)}</text>`,
    )
    .join('');

  // 患者ID 大きく目視表示（x=48〜67 の中央 = x=57.5、垂直中央 y=11.5 付近）
  // 4桁・monospace・fontSize=6.5mm なら 19mm 幅に収まる
  const idText =
    `<text x="57.5" y="11.5" text-anchor="middle" ` +
    `font-size="6.5" font-weight="800" fill="#000" ` +
    `font-family="Consolas, &quot;Courier New&quot;, monospace" ` +
    `letter-spacing="0.2">${escapeXml(paddedId)}</text>`;

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="70mm" height="18mm" viewBox="0 0 70 18" shape-rendering="crispEdges">
  ${textElements}
  ${idText}
</svg>`.trim();
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 印刷用の完全な HTML を生成 */
function buildPrintHtml(labelSvg: string, title: string): string {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<title>${escapeXml(title)}</title>
<style>
  @page {
    size: 70mm 18mm;
    margin: 0;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff;
  }
  body {
    width: 70mm;
    height: 18mm;
    overflow: hidden;
  }
  .label-wrapper {
    width: 70mm;
    height: 18mm;
    display: block;
  }
  .label-wrapper svg {
    display: block;
    width: 70mm;
    height: 18mm;
  }
  .hint {
    display: none;
  }
  @media screen {
    body {
      background: #f3f3f3;
      padding: 24px;
      width: auto;
      height: auto;
    }
    .label-wrapper {
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
      background: #fff;
      margin-bottom: 12px;
    }
    .hint {
      display: block;
      max-width: 320px;
      font-family: "Yu Gothic UI", "Meiryo UI", sans-serif;
      font-size: 13px;
      color: #333;
      line-height: 1.6;
      background: #fffbea;
      border-left: 4px solid #f1c40f;
      padding: 8px 12px;
    }
  }
</style>
</head>
<body>
  <div class="label-wrapper">${labelSvg}</div>
  <div class="hint">
    印刷ダイアログが自動で開かない場合は <b>Ctrl + P</b> を押してください。<br>
    プリンタは <b>Brother PT-P750W</b>、用紙サイズは <b>18mm × 70mm</b> を選択してください。
  </div>
  <script>
    // 少し遅らせないと Firefox などで print() がレンダリング前に呼ばれてしまう
    window.addEventListener('load', function() {
      setTimeout(function() { window.print(); }, 250);
    });
  </script>
</body>
</html>`;
}

/**
 * 印刷エントリポイント：新規タブを開いて自動で印刷ダイアログを出す。
 *
 * レイアウト計算エラー（よみがな空欄・60字超など）はそのまま投げる。
 */
export async function openBrowserPrintTab(input: BrowserPrintInput): Promise<void> {
  const layout = computeLabelLayout(input.yomi, input.name, input.patientId);
  const labelSvg = buildLabelSvg(layout);
  const html = buildPrintHtml(labelSvg, `ラベル ${layout.paddedId}`);

  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);

  // Chrome 拡張では chrome.tabs.create が使える（side panel からも OK）
  await chrome.tabs.create({ url, active: true });

  // Blob URL はタブの寿命（実質的にはブラウザが解放）に任せる。
  // 明示 revoke すると新規タブが空白になる可能性があるのでしない。
}
