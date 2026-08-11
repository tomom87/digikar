/**
 * デジカル画面上で動作するバーコードスキャナー検出 Content Script
 *
 * - 高速な連続キー入力（50ms以内）+ Enter を「スキャン」として検出
 * - 入力欄/テキストエリアにフォーカスがある場合は無視
 * - スキャンされた患者番号からデジカル内部IDを取得し、
 *   `/patients/{id}` に遷移（受付確認画面）
 * - 遷移先で「受付」ボタンを自動押下し、「登録」の直前まで進める
 *   （登録は人間の確認後にクリックしてもらう）
 */

const KEY_INTERVAL_MS = 50;
const MIN_LENGTH = 4;
const AUTO_RECEPTION_KEY = 'dr-ext-auto-reception';
const BUTTON_WAIT_MS = 8000;
const BUTTON_POLL_MS = 250;

let buffer = '';
let lastKeyTime = 0;
let processing = false;

function isInInputField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}

function showToast(message: string, color: string = '#1976d2') {
  const existing = document.getElementById('dr-ext-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'dr-ext-toast';
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed; top: 20px; right: 20px; z-index: 99999;
    background: ${color}; color: white;
    padding: 12px 20px; border-radius: 6px;
    font-family: sans-serif; font-size: 14px; font-weight: bold;
    box-shadow: 0 4px 12px rgba(0,0,0,0.2);
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function digikarApi(method: string, path: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, path, true);
    xhr.setRequestHeader('Accept', 'application/json');
    const cookies = document.cookie.split(';').map((c) => c.trim());
    const xsrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='));
    if (xsrf) {
      xhr.setRequestHeader('X-XSRF-TOKEN', decodeURIComponent(xsrf.split('=')[1] || ''));
    }
    xhr.withCredentials = true;
    xhr.onload = () => {
      try {
        const json = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        if (xhr.status >= 200 && xhr.status < 300) resolve(json);
        else reject({ status: xhr.status, body: json });
      } catch {
        reject({ status: xhr.status });
      }
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send();
  });
}

/**
 * 画面内から「受付」ボタンを探す。
 *
 * デジカルの DOM 構造は m3 側の変更で揺れる可能性があるため、
 * 固定の CSS セレクタではなく「テキストが『受付』の押下可能要素」を走査する。
 * 「受付一覧」「受付解除」等は前方後方文字列の一致で除外される。
 */
function findReceptionButton(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    'button, a, [role="button"], input[type="button"], input[type="submit"]',
  );
  for (const el of Array.from(candidates)) {
    const raw =
      el instanceof HTMLInputElement
        ? el.value
        : el.textContent || '';
    const text = raw.replace(/[\s\u3000]/g, '');
    if (text !== '受付') continue;
    // disabled はスキップ
    if (
      (el as HTMLButtonElement).disabled ||
      el.getAttribute('aria-disabled') === 'true'
    ) {
      continue;
    }
    // 非表示はスキップ
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') {
      continue;
    }
    return el;
  }
  return null;
}

/**
 * 受付ボタンが現れるまで待ってクリックする。
 * - 最大 BUTTON_WAIT_MS 待つ
 * - MutationObserver と setInterval の二段構え
 */
function waitAndClickReception(): Promise<boolean> {
  const start = Date.now();
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearInterval(poll);
      resolve(ok);
    };

    const tryClick = (): boolean => {
      const btn = findReceptionButton();
      if (btn) {
        btn.click();
        showToast('受付ボタンを押しました（登録前）', '#4caf50');
        finish(true);
        return true;
      }
      if (Date.now() - start > BUTTON_WAIT_MS) {
        showToast('受付ボタンが見つかりませんでした', '#e53935');
        finish(false);
        return true;
      }
      return false;
    };

    const observer = new MutationObserver(() => {
      tryClick();
    });
    const poll = setInterval(tryClick, BUTTON_POLL_MS);

    if (!tryClick()) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  });
}

/**
 * ページ読込時に auto-reception フラグをチェックし、
 * /patients/{id} にいれば受付ボタンを押す。
 */
async function handleAutoReceptionOnLoad() {
  const flag = sessionStorage.getItem(AUTO_RECEPTION_KEY);
  if (!flag) return;
  // /patients/{数字}(/...)? のパターンのみ対象
  if (!/^\/patients\/\d+(\/|$)/.test(location.pathname)) return;
  sessionStorage.removeItem(AUTO_RECEPTION_KEY);
  await waitAndClickReception();
}

async function handleScan(scanned: string) {
  if (processing) return;
  processing = true;

  try {
    showToast(`スキャン: ${scanned} を検索中...`, '#ff9800');

    // デジカルAPIで患者検索（orca_patient_id で検索）
    const data = await digikarApi(
      'GET',
      `/public_api/current_medical_institution/patients?keyword=${encodeURIComponent(scanned)}&limit=10`,
    );

    // レスポンス形式は配列 or { patients: [...] } の可能性
    const list = Array.isArray(data) ? data : ((data as { patients?: unknown[] })?.patients as unknown[]) || [];

    // 完全一致する orca_patient_id を探す
    const matched = list.find((p) => {
      const pp = p as { orca_patient_id?: string; orcaPatientId?: string };
      return pp.orca_patient_id === scanned || pp.orcaPatientId === scanned;
    });

    const patient = matched || list[0];
    if (!patient) {
      showToast(`患者が見つかりません: ${scanned}`, '#e53935');
      return;
    }

    const internalId = (patient as { id?: number }).id;
    if (!internalId) {
      showToast('患者IDの取得に失敗しました', '#e53935');
      return;
    }

    const targetPath = `/patients/${internalId}`;

    // 既に同じ患者ページにいるなら遷移せず、その場で受付ボタンを押す
    if (
      location.pathname === targetPath ||
      location.pathname.startsWith(targetPath + '/')
    ) {
      showToast('受付ボタンを探しています...', '#4caf50');
      void waitAndClickReception();
      return;
    }

    // 遷移先で自動的に受付ボタンを押すためフラグをセット
    sessionStorage.setItem(AUTO_RECEPTION_KEY, String(internalId));
    showToast('受付画面へ遷移します...', '#4caf50');
    window.location.href = targetPath;
  } catch (err) {
    console.error('[Barcode Scan] Error:', err);
    showToast('エラーが発生しました', '#e53935');
  } finally {
    processing = false;
  }
}

// ── 初期化 ──

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void handleAutoReceptionOnLoad();
  });
} else {
  void handleAutoReceptionOnLoad();
}

document.addEventListener(
  'keydown',
  (e) => {
    // 入力欄にフォーカスがある時はスキャナー検出しない
    if (isInInputField(e.target)) return;

    const now = Date.now();
    const interval = now - lastKeyTime;

    if (e.key === 'Enter') {
      if (buffer.length >= MIN_LENGTH && /^[A-Za-z0-9]+$/.test(buffer)) {
        e.preventDefault();
        e.stopPropagation();
        const scanned = buffer;
        buffer = '';
        void handleScan(scanned);
      } else {
        buffer = '';
      }
      return;
    }

    // 1文字キーのみ対象
    if (e.key.length !== 1) {
      buffer = '';
      return;
    }

    // 前のキーとの間隔が長い → 新しい入力開始
    if (interval > KEY_INTERVAL_MS) {
      buffer = '';
    }

    buffer += e.key;
    lastKeyTime = now;
  },
  true, // capture phase
);

console.log('[dr-extension] Barcode listener activated');
