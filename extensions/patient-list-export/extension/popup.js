const runBtn = document.getElementById('run');
const statusEl = document.getElementById('status');
const lastEl = document.getElementById('last');

function fmt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderResult(el, r, prefix) {
  if (!r) {
    el.textContent = '';
    el.className = 'status muted';
    return;
  }
  const when = fmt(r.startedAt);
  const trig = r.trigger === 'auto' ? '自動' : '手動';
  if (r.ok) {
    const cov =
      r.target && r.count < r.target
        ? `\n⚠ 目標 ${r.target} 件中 ${r.count} 件（取りこぼしの可能性）`
        : r.target
        ? `（全 ${r.target} 件）`
        : '';
    el.className = 'status ok';
    el.textContent = `${prefix}${when}（${trig}）\n✓ ${r.count} 件を出力しました${cov}`;
  } else {
    el.className = 'status err';
    el.textContent = `${prefix}${when}（${trig}）\n✗ ${r.error || 'エラー'}`;
  }
}

async function loadLast() {
  const { lastResult } = await chrome.storage.local.get('lastResult');
  renderResult(lastEl, lastResult, '前回: ');
}

runBtn.addEventListener('click', async () => {
  runBtn.disabled = true;
  statusEl.className = 'status muted';
  statusEl.textContent = 'デジカルから患者を取得中...';
  try {
    const r = await chrome.runtime.sendMessage({ action: 'export' });
    renderResult(statusEl, r, '');
  } catch (e) {
    statusEl.className = 'status err';
    statusEl.textContent = '✗ ' + String((e && e.message) || e);
  } finally {
    runBtn.disabled = false;
    loadLast();
  }
});

loadLast();
