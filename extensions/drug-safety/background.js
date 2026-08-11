/**
 * デジカル併用禁忌チェック - Service Worker (Manifest V3)
 *
 * 役割:
 *   1. インストール時/起動時に GitHub Pages の API から
 *      name-index.json と interactions.json をフェッチ
 *   2. chrome.storage.local にキャッシュ（24時間TTL）
 *   3. content script からのデータ取得要求に応答
 */

const DATA_BASE = 'https://tomom87.github.io/drug-indication-db/api';
const TTL_MS = 24 * 60 * 60 * 1000; // 24時間

async function fetchJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`fetch ${url} -> ${r.status}`);
  return r.json();
}

async function loadData(force = false) {
  const cache = await chrome.storage.local.get([
    'nameIndex', 'interactions', 'fetchedAt', 'safetyTagSummary'
  ]);
  const fresh = cache.fetchedAt && (Date.now() - cache.fetchedAt) < TTL_MS;
  if (!force && fresh && cache.nameIndex && cache.interactions) {
    return cache;
  }

  const [nameIndex, interactions, drugs] = await Promise.all([
    fetchJson(`${DATA_BASE}/name-index.json`),
    fetchJson(`${DATA_BASE}/interactions.json`),
    fetchJson(`${DATA_BASE}/drugs.json`),
  ]);

  // YJ → safety_tags の軽量サマリー（カード表示用）
  const safetyTagSummary = {};
  for (const d of drugs) {
    if (d.has_safety) {
      safetyTagSummary[d.yj_code] = {
        brand: d.name,
        tags: d.safety_tags || [],
        ci_count: d.contraindicated_count || 0,
      };
    }
  }

  const payload = {
    nameIndex,
    interactions,
    safetyTagSummary,
    fetchedAt: Date.now(),
  };
  await chrome.storage.local.set(payload);
  return payload;
}

chrome.runtime.onInstalled.addListener(() => {
  loadData(true).catch(e => console.warn('initial load failed:', e));
});
chrome.runtime.onStartup.addListener(() => {
  loadData().catch(e => console.warn('startup load failed:', e));
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_DATA') {
    loadData().then(d => sendResponse({ ok: true, data: d }))
      .catch(e => sendResponse({ ok: false, error: String(e) }));
    return true; // async
  }
  if (msg.type === 'REFRESH_DATA') {
    loadData(true).then(d => sendResponse({ ok: true, data: d }))
      .catch(e => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === 'GET_SAFETY_DETAIL') {
    fetchJson(`${DATA_BASE}/safety/${msg.yjCode}.json`)
      .then(d => sendResponse({ ok: true, data: d }))
      .catch(e => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
});
