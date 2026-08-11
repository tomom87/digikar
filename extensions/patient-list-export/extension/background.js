// 島津 患者リスト出力 — background service worker
//
// フロー:
//   1) 開いているデジカルタブを探す（アクティブでなくてOK / ログイン済みであること）
//   2) そのタブの MAIN world で全患者をページング取得（cookie + XSRF 認証）
//   3) {患者ID(orca_patient_id), 氏名(name)} に整形
//   4) Native Messaging でローカルホストへ渡す → ホストが G:\...\Shimazu に CSV を書く
//
// 手動: ポップアップの「今すぐ出力」ボタン
// 自動: chrome.alarms で 1日1回（既定: 7時以降・未実行なら実行）

const HOST_NAME = 'com.digikar.patient_list_export';
const DIGIKAR_RE = /^https:\/\/([^/]+\.)?(digikar\.jp|digikar\.co\.jp)\//;
const AUTO_TARGET_HOUR = 7; // この時刻以降に、その日まだ未実行なら自動実行

/**
 * デジカルページの MAIN world で実行される自己完結関数。
 * 全患者を current_medical_institution/patients でページング取得し、
 * { id: orca_patient_id, name } の配列に整形して返す。
 * 注: executeScript で文字列化して注入されるため、外側のスコープを参照しないこと。
 */
function fetchAllDigikarPatients() {
  return new Promise(async (resolve) => {
    try {
      const cookies = document.cookie.split(';').map((c) => c.trim());
      const xsrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='));
      const xsrfHeader = xsrf ? decodeURIComponent(xsrf.split('=')[1] || '') : '';

      const apiGet = async (path) => {
        const headers = { Accept: 'application/json' };
        if (xsrfHeader) headers['X-XSRF-TOKEN'] = xsrfHeader;
        const r = await fetch(path, { credentials: 'include', headers });
        if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + path);
        return r.json();
      };

      // この検索APIは「上位100件固定・offset/page無効」。keywordごとに hits_total
      // （その語の総ヒット数）を返すので、それで切り捨てを検知しつつ語を分割して全件を集める。
      const search = async (keyword) => {
        const url =
          '/public_api/current_medical_institution/patients?keyword=' +
          encodeURIComponent(keyword) +
          '&limit=100';
        const d = await apiGet(url);
        const arr = d && Array.isArray(d.patients) ? d.patients : Array.isArray(d) ? d : [];
        const total = d && typeof d.hits_total === 'number' ? d.hits_total : arr.length;
        return { arr, total };
      };

      const byId = new Map(); // デジカル内部id -> 患者（重複排除）
      const addAll = (arr) => {
        for (const p of arr) {
          if (p && p.id != null) byId.set(String(p.id), p);
        }
      };

      // 0) ブランク検索 = 上位100件 + 全患者数(=目標)
      const base = await search('');
      addAll(base.arr);
      const target = base.total;

      // 検索語シード: 全カタカナ + 全ひらがな + 数字（氏名カナ/番号いずれかに必ずヒット）
      const KATA = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンガギグゲゴザジズゼゾダヂヅデドバビブベボパピプペポヴーャュョッ';
      const HIRA = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゔーゃゅょっ';
      const DIG = '0123456789';
      const seeds = (KATA + HIRA + DIG).split('');

      // BFS: 各語を検索。切り捨て(total>取得数)なら1文字延長して細分化。
      const queue = seeds.slice();
      const tried = new Set();
      let guard = 0;
      const MAX_QUERIES = 4000; // 暴走防止
      while (queue.length > 0 && guard < MAX_QUERIES) {
        if (target && byId.size >= target) break; // 全員集まったら早期終了
        const term = queue.shift();
        if (tried.has(term)) continue;
        tried.add(term);
        guard++;
        let r;
        try {
          r = await search(term);
        } catch (e) {
          continue; // 個別失敗は無視して継続
        }
        addAll(r.arr);
        if (r.total > r.arr.length && term.length < 4) {
          for (const c of seeds) queue.push(term + c); // さらに細分化
        }
      }

      // 患者ID = orca_patient_id（デジカル患者番号）, 氏名 = name（デジカル表記そのまま）
      const patients = Array.from(byId.values())
        .map((p) => ({
          id: p && p.orca_patient_id != null ? String(p.orca_patient_id) : '',
          name: p && p.name ? String(p.name).trim() : '',
        }))
        .filter((x) => x.id !== '' && x.name !== '');

      resolve({ success: true, patients, target, collected: byId.size, queries: guard });
    } catch (e) {
      resolve({ success: false, error: String((e && e.message) || e) });
    }
  });
}

async function findDigikarTab() {
  const tabs = await chrome.tabs.query({});
  return tabs.find((t) => t.url && DIGIKAR_RE.test(t.url)) || null;
}

/** 取得 → ネイティブホスト送信 までの一連。結果オブジェクトを返す（throwしない）。 */
async function runExport(trigger) {
  const startedAt = new Date().toISOString();
  try {
    const tab = await findDigikarTab();
    if (!tab) {
      return {
        ok: false,
        trigger,
        startedAt,
        error: 'デジカルのタブが見つかりません。デジカルにログインして開いた状態で実行してください。',
      };
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: fetchAllDigikarPatients,
    });
    const res = results && results[0] && results[0].result;
    if (!res || !res.success) {
      return { ok: false, trigger, startedAt, error: (res && res.error) || '患者取得に失敗しました' };
    }
    if (!res.patients.length) {
      return { ok: false, trigger, startedAt, error: 'デジカルから有効な患者が0件でした（空のCSVは作りません）' };
    }

    // Native Messaging でローカルホストへ
    let resp;
    try {
      resp = await chrome.runtime.sendNativeMessage(HOST_NAME, { patients: res.patients });
    } catch (e) {
      return {
        ok: false,
        trigger,
        startedAt,
        error:
          'ローカルホスト呼び出しに失敗: ' +
          String((e && e.message) || e) +
          '（install.ps1 でレジストリ登録済みか確認してください）',
      };
    }
    if (!resp || !resp.ok) {
      return { ok: false, trigger, startedAt, error: (resp && resp.error) || 'ローカルホストがエラーを返しました' };
    }
    return {
      ok: true,
      trigger,
      startedAt,
      count: resp.count,
      path: resp.path,
      target: res.target,
      collected: res.collected,
    };
  } catch (e) {
    return { ok: false, trigger, startedAt, error: String((e && e.message) || e) };
  }
}

// ===== ポップアップからの手動トリガー =====
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.action === 'export') {
    runExport('manual').then((r) => {
      chrome.storage.local.set({ lastResult: r });
      sendResponse(r);
    });
    return true; // 非同期応答
  }
  return false;
});

// ===== 日次自動実行 =====
function ensureAlarm() {
  chrome.alarms.create('dailyCheck', { periodInMinutes: 30 });
}
chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'dailyCheck') return;
  const now = new Date();
  if (now.getHours() < AUTO_TARGET_HOUR) return;
  const today = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate();
  const store = await chrome.storage.local.get('lastAutoDate');
  if (store.lastAutoDate === today) return; // 今日は実行済み

  const r = await runExport('auto');
  if (r.ok) {
    // 成功した日だけ記録 → 失敗時は次のtickで自動リトライ
    await chrome.storage.local.set({ lastAutoDate: today, lastResult: r });
  } else {
    await chrome.storage.local.set({ lastResult: r });
  }
});
