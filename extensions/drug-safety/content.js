/**
 * デジカル併用禁忌チェック - Content Script
 *
 * 戦略:
 *   1. デジカル公開API (/public_api/...) で当日カルテを取得
 *   2. karte.treatments[].items[].drug.name で薬剤名を抽出
 *   3. name-index で各薬剤名 → YJコードに変換
 *   4. interactions マップで併用禁忌の組み合わせを検出
 *   5. 警告オーバーレイをページに挿入
 *
 * ※ DOM スクレイピングではなく公開APIを使うのは
 *    既存 digikar-summary-extension と同じパターン。
 *    SPA画面遷移にロバスト。
 */

(function () {
  'use strict';

  const STATE = {
    enabled: true,
    data: null,           // { nameIndex, interactions, safetyTagSummary }
    lastChecked: null,    // 最後にチェックした薬剤セット（変化検出用）
    overlay: null,
  };

  // ===== ユーティリティ =====
  function getXsrfToken() {
    const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function digikarApi(method, path) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, path, true);
      xhr.setRequestHeader('Accept', 'application/json');
      const tok = getXsrfToken();
      if (tok) xhr.setRequestHeader('X-XSRF-TOKEN', tok);
      xhr.withCredentials = true;
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); }
          catch { resolve(xhr.responseText); }
        } else {
          reject(new Error(`${method} ${path}: ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error(`network error ${path}`));
      xhr.send();
    });
  }

  function todayYYYYMMDD() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  }

  // 現在URLからpatient_idを抽出（デジカルのカルテURL想定: /patients/{id}/...）
  function getCurrentPatientId() {
    const m = location.pathname.match(/\/patients\/(\d+)/);
    return m ? m[1] : null;
  }

  // ===== 名称マッチング =====
  // 検索用の正規化（小文字化・全角半角は最小限）
  function normalizeName(s) {
    if (!s) return '';
    return s.trim().toLowerCase();
  }

  /** drug name → 候補YJコード配列 */
  function resolveYj(drugName) {
    if (!STATE.data || !STATE.data.nameIndex) return [];
    const idx = STATE.data.nameIndex;
    const direct = idx[normalizeName(drugName)];
    if (direct && direct.length) return direct;
    // 規格部分を取り除いて再試行
    const stripped = drugName.replace(/[０-９0-9]+\s*(mg|ｍｇ|μg|ｇ|g|%).*$/i, '').trim();
    if (stripped !== drugName) {
      const r = idx[normalizeName(stripped)];
      if (r) return r;
    }
    // 剤形マーカーまでで切る
    const m = drugName.match(/^(.+?[錠カプセル散末液注顆粒])/);
    if (m) {
      const r = idx[normalizeName(m[1])];
      if (r) return r;
    }
    return [];
  }

  // ===== 禁忌検出 =====
  /**
   * 処方薬リストから併用禁忌の組み合わせを検出
   * @param {Array<{name:string, yjCandidates:string[]}>} prescriptions
   * @returns {Array<{drugA, drugB, reason, classMatch}>}
   */
  function detectContraindications(prescriptions) {
    if (!STATE.data || !STATE.data.interactions) return [];
    const ix = STATE.data.interactions;
    const conflicts = [];

    // 各薬剤について、自分のinteractionsエントリの contraindicated 名と
    // 他の薬剤名/YJ候補が一致するかをチェック
    for (let i = 0; i < prescriptions.length; i++) {
      const A = prescriptions[i];
      for (const yjA of A.yjCandidates) {
        const entry = ix[yjA];
        if (!entry || !entry.contraindicated || !entry.contraindicated.length) continue;
        const banList = entry.contraindicated.map(normalizeName);

        for (let j = 0; j < prescriptions.length; j++) {
          if (i === j) continue;
          const B = prescriptions[j];
          // B の販売名・一般名・候補YJに紐づく名前のいずれかがbanListに含まれるか
          const bNamesLower = [normalizeName(B.name)];
          for (const yjB of B.yjCandidates) {
            const sum = STATE.data.safetyTagSummary[yjB];
            if (sum && sum.brand) bNamesLower.push(normalizeName(sum.brand));
          }
          for (const banName of banList) {
            for (const bn of bNamesLower) {
              if (!bn) continue;
              if (bn.includes(banName) || banName.includes(bn)) {
                conflicts.push({
                  drugA: A.name,
                  drugB: B.name,
                  reason: banName,
                });
                break;
              }
            }
          }
        }
      }
    }
    return conflicts;
  }

  // ===== カルテ取得 =====
  async function getPrescriptionsToday(patientId) {
    const date = todayYYYYMMDD();
    try {
      const data = await digikarApi('GET',
        `/public_api/patients/${patientId}/kartes/daily/${date}?include_reservations=true`);
      const kartes = data.kartes || [];
      const drugs = [];
      for (const k of kartes) {
        for (const t of (k.treatments || [])) {
          for (const it of (t.items || [])) {
            const name = it.drug && it.drug.name;
            if (name && !drugs.find(d => d.name === name)) {
              drugs.push({ name, yjCandidates: resolveYj(name) });
            }
          }
        }
      }
      return drugs;
    } catch (e) {
      console.warn('[drug-safety] karte fetch failed:', e);
      return [];
    }
  }

  // ===== UI: オーバーレイ =====
  function ensureOverlay() {
    if (STATE.overlay) return STATE.overlay;
    const el = document.createElement('div');
    el.id = 'drug-safety-overlay';
    el.innerHTML = `
      <div class="dse-header">
        <span class="dse-title">💊 安全性チェック</span>
        <button class="dse-close" title="閉じる">×</button>
      </div>
      <div class="dse-body"></div>
    `;
    document.body.appendChild(el);
    el.querySelector('.dse-close').addEventListener('click', () => {
      el.style.display = 'none';
    });
    STATE.overlay = el;
    return el;
  }

  function renderOverlay(prescriptions, conflicts) {
    const el = ensureOverlay();
    const body = el.querySelector('.dse-body');
    if (!prescriptions.length) {
      el.style.display = 'none';
      return;
    }

    const parts = [];
    if (conflicts.length) {
      parts.push('<div class="dse-conflicts">');
      parts.push('<div class="dse-warning">⚠ 併用禁忌の可能性</div>');
      const seen = new Set();
      for (const c of conflicts) {
        const key = `${c.drugA}|${c.drugB}|${c.reason}`;
        if (seen.has(key)) continue;
        seen.add(key);
        parts.push(`<div class="dse-conflict">
          <strong>${escapeHtml(c.drugA)}</strong> ✕ <strong>${escapeHtml(c.drugB)}</strong>
          <div class="dse-reason">禁忌対象: ${escapeHtml(c.reason)}</div>
        </div>`);
      }
      parts.push('</div>');
    } else {
      parts.push('<div class="dse-ok">✓ 併用禁忌なし</div>');
    }

    parts.push('<div class="dse-rx-list">');
    parts.push('<div class="dse-rx-title">処方一覧（' + prescriptions.length + '剤）</div>');
    for (const rx of prescriptions) {
      const tags = [];
      for (const yj of rx.yjCandidates) {
        const sum = STATE.data.safetyTagSummary[yj];
        if (sum) {
          for (const t of (sum.tags || [])) tags.push(t);
          break;
        }
      }
      const tagHtml = tags.slice(0, 8).map(t =>
        `<span class="dse-stag dse-${t.color || 'gray'}">${escapeHtml(t.label)}</span>`
      ).join('');
      const unknown = rx.yjCandidates.length === 0
        ? '<span class="dse-unknown">未マッチ</span>' : '';
      parts.push(`<div class="dse-rx">
        <div class="dse-rx-name">${escapeHtml(rx.name)} ${unknown}</div>
        <div class="dse-rx-tags">${tagHtml}</div>
      </div>`);
    }
    parts.push('</div>');

    body.innerHTML = parts.join('');
    el.style.display = 'block';
    el.classList.toggle('dse-has-conflict', conflicts.length > 0);
  }

  function escapeHtml(s) {
    if (!s) return '';
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ===== チェック実行 =====
  async function runCheck() {
    if (!STATE.enabled || !STATE.data) return;
    const pid = getCurrentPatientId();
    if (!pid) return;

    const drugs = await getPrescriptionsToday(pid);
    // 前回と同じならスキップ
    const sig = drugs.map(d => d.name).sort().join('|');
    if (sig === STATE.lastChecked) return;
    STATE.lastChecked = sig;

    const conflicts = detectContraindications(drugs);
    renderOverlay(drugs, conflicts);
  }

  // ===== 起動 =====
  async function init() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'GET_DATA' });
      if (resp && resp.ok) {
        STATE.data = resp.data;
        console.log('[drug-safety] data loaded:',
          Object.keys(STATE.data.nameIndex || {}).length, 'names,',
          Object.keys(STATE.data.interactions || {}).length, 'with CI');
      } else {
        console.warn('[drug-safety] data load failed:', resp && resp.error);
        return;
      }
    } catch (e) {
      console.warn('[drug-safety] init error:', e);
      return;
    }

    // 患者ページなら初回チェック
    runCheck();

    // SPA画面遷移を MutationObserver で監視
    let lastUrl = location.href;
    new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        STATE.lastChecked = null;
        setTimeout(runCheck, 800); // 遷移後の描画待ち
      }
    }).observe(document.body, { subtree: true, childList: true });

    // 定期再チェック（処方追加・削除に対応）
    setInterval(runCheck, 15000);
  }

  // 起動条件: digikar.jp 上のみ
  if (location.hostname.endsWith('digikar.jp')) {
    init();
  }
})();
