/* Digikar Lab Order（旧: 検査依頼オートメーション） (content script) v0.3.8
 *
 * デジカルのカルテ画面でホットキー1発で
 *   保存 → 検査依頼(展開) → ファルコF 検査依頼送信
 * を自動実行する。Stream Deck 等が下記ホットキーを送るだけで完結する。
 *
 * 下部ツールバーはテキスト/ラベルの無いアイコンボタンのため、
 * 保存・検査依頼は **SVGアイコンのパス** で特定する（2026-07-24 実機採取）。
 * 「ファルコF 検査依頼送信」は文字があるのでテキスト照合。
 *
 *   実行(REAL)  = Ctrl+Shift+F9 : 保存→検査依頼→送信まで（＝ラベル印刷）
 *   診断(DIAG)  = Ctrl+Shift+F8 : 検査依頼を展開し各ボタンの検出可否を表示（送信しない）
 */
(() => {
  'use strict';

  // ===== 設定（テストで調整）=====
  const CFG = {
    realKey: { key: 'F9', ctrl: true, alt: false, shift: true },
    diagKey: { key: 'F8', ctrl: true, alt: false, shift: true },

    // 下部ツールバーのアイコンSVGパス（先頭一致で照合）
    savePath:  'M17 3H3v18h18V7zm-5 16c-1.66 0-3-1.34-3-3',                 // 保存（フロッピー）
    orderPath: 'M17.75 20v-2.25h-3A2.25 2.25 0 0 0 12.5 20v1.5a3.75',       // 検査依頼

    // 展開後に出る送信ボタン（文字照合）
    sendLabels: ['ファルコ', '検査依頼送信'],

    // 送信クリック後の最終確認ダイアログ「…依頼送信しますか？」の確定ボタン（テキスト完全一致）
    sendConfirmText: '送信',
    sendDialogText: '依頼送信しますか',  // 確認ダイアログ本文の目印（出現・消滅の判定に使用）
    confirmSettleMs: 350,   // 確認ダイアログを押してから再確認するまでの間（早すぎ空振り対策）

    // 保存時の警告モーダル（適応症警告など）: 中断せず、モーダル内「保存」で確定して進む
    warnModalSel: '.digikar-ui-modal-flag',
    warnConfirmText: '保存',

    // ステータス変更（→ボタン→「検査中」選択→決定）
    arrowPath: 'M12.61 21 22 12l-9.39-9',   // 右下「→」アイコンのSVGパス先頭一致
    statusRadioValue: 'TESTING',            // 検査中
    statusConfirmText: '決定',
    statusPopupText: '次のステータス',

    saveSettleMs: 900,   // 保存確定までの待ち（実機で調整）
    waitButtonMs: 8000,  // 送信ボタンが現れるまで待つ上限
    pollMs: 200,

    pathPattern: /\/(karte|patients)\//,  // このパスでのみ動作（誤爆防止）
  };

  // ===== ユーティリティ =====
  const norm = (s) => (s || '').replace(/[\s　]/g, '');
  const nspace = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isClickable(el) {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
    return true;
  }

  // --- テキスト照合（送信ボタン用）---
  function accName(el) {
    let s = el.textContent || '';
    s += ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '');
    if (el instanceof HTMLInputElement) s += ' ' + (el.value || '');
    return norm(s);
  }
  function findButton(labels, includeDisabled) {
    const cands = document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]');
    for (const el of cands) {
      if (!includeDisabled && !isClickable(el)) continue;
      const name = accName(el);
      if (labels.every((l) => name.includes(norm(l)))) return el;
    }
    return null;
  }
  // 送信確定ダイアログの「送信」ボタン（テキスト完全一致。「ファルコF 検査依頼送信」の<a>とは別物）
  function findSendConfirm() {
    for (const el of document.querySelectorAll('button, [role="button"], a')) {
      if (!isClickable(el)) continue;
      if (norm(el.textContent) === norm(CFG.sendConfirmText)) return el;
    }
    return null;
  }

  // --- アイコンSVGパス照合（ツールバーのアイコンボタン用）---
  function iconPath(el) {
    const p = el.querySelector('svg path');
    return p ? nspace(p.getAttribute('d')) : '';
  }
  function findByIconPath(prefix) {
    const cands = document.querySelectorAll('button, a, [role="button"]');
    for (const el of cands) {
      if (!isClickable(el)) continue;
      if (iconPath(el).startsWith(prefix)) return el;
    }
    return null;
  }
  // 検査依頼: パス優先 → ダメなら「保存アイコンと同じ行の、保存のすぐ左のアイコンボタン」
  function findOrderButton() {
    const byPath = findByIconPath(CFG.orderPath);
    if (byPath) return byPath;
    const save = findByIconPath(CFG.savePath);
    if (save) {
      const sr = save.getBoundingClientRect();
      const row = [...document.querySelectorAll('button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.height > 0 && Math.abs(r.y - sr.y) < 14 && r.x < sr.x &&
               b.querySelector('svg') && !b.textContent.trim();
      }).sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x);
      if (row.length) return row[row.length - 1]; // 保存の直左
    }
    return null;
  }

  // --- 保存時の警告モーダル（適応症警告など）---
  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.offsetParent !== null;
  }
  function findWarnModal() {
    for (const m of document.querySelectorAll(CFG.warnModalSel)) {
      if (isVisible(m)) return m;
    }
    return null;
  }
  // モーダル内の「保存」ボタン（＝警告を確認して保存し先へ進む。「追加」や×は押さない）
  function findWarnConfirm() {
    const m = findWarnModal();
    if (!m) return null;
    for (const b of m.querySelectorAll('button, a, [role="button"]')) {
      if (norm(b.textContent) === norm(CFG.warnConfirmText) && isVisible(b)) return b;
    }
    return null;
  }
  // 保存後、警告モーダルが出たら「保存」で確定して進む（中断しない）。
  // 戻り値: 'confirmed'（確定した） | 'none'（モーダル無し） | 'no-button'（確定ボタン不明）
  async function passWarnModalIfAny(waitMs) {
    const start = Date.now();
    let modal = null;
    while (Date.now() - start < waitMs) {
      modal = findWarnModal();
      if (modal) break;
      await sleep(150);
    }
    if (!modal) return 'none';
    const btn = findWarnConfirm();
    if (!btn) return 'no-button';
    realClick(btn);
    return 'confirmed';
  }
  // 送信確認ダイアログ本文が見えているか（「…依頼送信しますか？」）
  function sendDialogVisible() {
    return (document.body.innerText || '').includes(CFG.sendDialogText);
  }
  async function waitUntil(cond, ms) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (cond()) return true;
      await sleep(CFG.pollMs);
    }
    return false;
  }
  // 送信確認: ①ダイアログ本文が出るまで待つ → ②本文が消える（＝送信確定）まで「送信」を押す
  async function confirmSend() {
    const appeared = await waitUntil(sendDialogVisible, CFG.waitButtonMs);
    if (!appeared) return false;               // 確認ダイアログが出てこない
    for (let i = 0; i < 15; i++) {
      if (!sendDialogVisible()) return true;   // 本文が消えた＝送信確定
      const b = findSendConfirm();
      if (b) realClick(b);
      await sleep(CFG.confirmSettleMs);
    }
    return !sendDialogVisible();
  }

  // --- ステータス変更（→ → 検査中 → 決定）---
  function statusPopupVisible() {
    return (document.body.innerText || '').includes(CFG.statusPopupText);
  }
  function findStatusConfirm() {
    for (const el of document.querySelectorAll('button, [role="button"], a')) {
      if (isClickable(el) && norm(el.textContent) === norm(CFG.statusConfirmText)) return el;
    }
    return null;
  }
  // 戻り値: 'done' | 'no-arrow' | 'no-popup' | 'no-radio' | 'popup-stuck'
  async function changeStatusToTesting() {
    const arrow = findByIconPath(CFG.arrowPath);
    if (!arrow) return 'no-arrow';
    realClick(arrow);
    const appeared = await waitUntil(statusPopupVisible, CFG.waitButtonMs);
    if (!appeared) return 'no-popup';
    const radio = document.querySelector('input[type="radio"][value="' + CFG.statusRadioValue + '"]');
    if (!radio) return 'no-radio';
    realClick(radio.closest('label') || radio);   // 検査中を選択
    await sleep(CFG.confirmSettleMs);
    for (let i = 0; i < 10; i++) {                 // 決定をポップアップが消えるまで押す
      if (!statusPopupVisible()) return 'done';
      const kettei = findStatusConfirm();
      if (kettei) realClick(kettei);
      await sleep(CFG.confirmSettleMs);
    }
    return statusPopupVisible() ? 'popup-stuck' : 'done';
  }

  function waitFor(finder, timeoutMs) {
    const start = Date.now();
    return new Promise((resolve) => {
      let done = false;
      const finish = (el) => { if (done) return; done = true; obs.disconnect(); clearInterval(poll); resolve(el); };
      const tick = () => {
        const el = finder();
        if (el) return finish(el);
        if (Date.now() - start > timeoutMs) return finish(null);
      };
      const obs = new MutationObserver(tick);
      const poll = setInterval(tick, CFG.pollMs);
      obs.observe(document.body, { childList: true, subtree: true });
      tick();
    });
  }

  // ===== 画面表示 =====
  function toast(msg, color = '#1976d2', ms = 2600) {
    let t = document.getElementById('kensa-auto-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'kensa-auto-toast';
      t.style.cssText =
        'position:fixed;top:16px;right:16px;z-index:2147483647;padding:10px 16px;' +
        'border-radius:8px;color:#fff;font:bold 13px/1.5 sans-serif;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:360px;white-space:pre-wrap;';
      document.body.appendChild(t);
    }
    t.style.background = color;
    t.textContent = msg;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.remove(), ms);
  }
  // 実マウス相当のクリック（デジカルは単純clickだけでは展開しないため）
  function realClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    try { el.focus({ preventScroll: true }); } catch (e) {}
    try { el.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerId: 1, isPrimary: true, pointerType: 'mouse' })); } catch (e) {}
    el.dispatchEvent(new MouseEvent('mousedown', o));
    try { el.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerId: 1, isPrimary: true, pointerType: 'mouse' })); } catch (e) {}
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.dispatchEvent(new MouseEvent('click', o));
  }

  function highlight(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const box = document.createElement('div');
    box.style.cssText =
      'position:fixed;z-index:2147483646;border:3px solid #e53935;border-radius:6px;' +
      'pointer-events:none;box-shadow:0 0 0 4px rgba(229,57,53,.25);' +
      `left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;`;
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4500);
  }

  // ===== 実行（本番）=====
  let running = false;
  async function runReal() {
    if (running) return;
    running = true;
    try {
      // 1. 保存
      const saveBtn = findByIconPath(CFG.savePath);
      if (!saveBtn) { toast('保存アイコンが見つからず中断（安全のため送信しません）', '#e53935', 4500); return; }
      realClick(saveBtn);

      // 2. 保存時の警告モーダル（適応症警告など）が出たら「保存」で確定して進む（中断しない）
      const warn = await passWarnModalIfAny(2000);
      if (warn === 'no-button') { toast('警告モーダルの「保存」ボタンが見つからず中断', '#e53935', 4500); return; }
      toast(warn === 'confirmed' ? '警告を確認して保存（適応症等）。検査依頼へ…' : '保存OK。検査依頼へ…', '#ff9800');
      await sleep(CFG.saveSettleMs);

      // 3. 検査依頼（展開）
      const orderBtn = findOrderButton();
      if (!orderBtn) { toast('「検査依頼」アイコンが見つかりません', '#e53935', 4000); return; }
      realClick(orderBtn);

      // 4. 送信（展開後の「ファルコF 検査依頼送信」）
      const sendBtn = await waitFor(() => findButton(CFG.sendLabels), CFG.waitButtonMs);
      if (!sendBtn) { toast('「検査依頼送信」ボタンが出てきません', '#e53935', 4000); return; }
      realClick(sendBtn);

      // 5. 最終確認ダイアログ「…依頼送信しますか？」→「送信」で確定（本文が消えるまで）
      const sent = await confirmSend();
      if (!sent) { toast('送信確認の「送信」押下に失敗（未送信の可能性）。手動でご確認ください', '#e53935', 5000); return; }

      // 6. ステータスを「検査中」に変更（→ボタン → 検査中 → 決定）
      const st = await changeStatusToTesting();
      if (st === 'done') toast('✓ 検査オーダー完了（送信＋ラベル印刷＋ステータス→検査中）', '#4caf50', 4000);
      else toast('送信＆印刷は完了。ステータス変更でつまずき（' + st + '）。手動でご確認ください', '#ff9800', 6000);
    } catch (e) {
      console.error('[検査依頼オート]', e);
      toast('エラー: ' + (e && e.message), '#e53935', 4000);
    } finally {
      running = false;
    }
  }

  // ===== 診断（保存＋展開まで確認。送信はしない）=====
  // 送信ボタンは「保存後」に現れる仕様のため、診断でも保存→展開まで行う（送信は押さない）。
  async function runDiag() {
    const save = findByIconPath(CFG.savePath);
    if (save) { realClick(save); }     // 保存（安全・毎回の操作と同じ）
    const warn = await passWarnModalIfAny(2000); // 警告モーダルが出たら「保存」で確定
    await sleep(CFG.saveSettleMs);
    const order = findOrderButton();
    if (!order) { toast('診断: 「検査依頼」アイコンが見つかりません', '#e53935', 5000); return; }
    highlight(order); highlight(save);
    realClick(order); // 展開のみ（送信ではない）
    const send = await waitFor(() => findButton(CFG.sendLabels, true), CFG.waitButtonMs);
    highlight(send);
    const warnLabel = warn === 'confirmed' ? '出た→「保存」で確定' : (warn === 'no-button' ? '出たが確定ボタン不明' : 'なし');
    const lines = [
      '診断（保存＋展開まで。送信していません）',
      '保存: ' + (save ? 'OK' : '✗ 見つからない'),
      '警告モーダル: ' + warnLabel,
      '検査依頼: OK（' + (findByIconPath(CFG.orderPath) ? 'アイコン一致' : '並び順で特定') + '）',
      '送信: ' + (send
        ? `OK <${send.tagName.toLowerCase()}>「${norm(send.textContent).slice(0, 16)}」`
        : '✗ 未検出（sendLabels要調整）'),
    ];
    toast(lines.join('\n'), (save && send && warn !== 'no-button') ? '#4caf50' : '#ff9800', 9000);
    console.log('[検査依頼オート][診断]', { save, order, send, warn });
  }

  // ===== ホットキー =====
  function matches(e, def) {
    return (e.key === def.key || e.code === def.key) &&
      e.ctrlKey === def.ctrl && e.altKey === def.alt && e.shiftKey === def.shift;
  }
  window.addEventListener('keydown', (e) => {
    if (!CFG.pathPattern.test(location.pathname)) return;
    if (matches(e, CFG.realKey)) { e.preventDefault(); e.stopImmediatePropagation(); runReal(); }
    else if (matches(e, CFG.diagKey)) { e.preventDefault(); e.stopImmediatePropagation(); runDiag(); }
  }, true);

  toast('検査オーダー v0.3.8: 有効（Ctrl+Shift+F8=診断 / Ctrl+Shift+F9=実行）', '#1976d2', 2500);
  console.log('[検査オーダー] v0.3.8 loaded on', location.pathname);
})();
