const $ = id => document.getElementById(id);

function fmtDate(ts) {
  if (!ts) return '未取得';
  const d = new Date(ts);
  return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

async function renderStats() {
  const cache = await chrome.storage.local.get([
    'nameIndex', 'interactions', 'safetyTagSummary', 'fetchedAt'
  ]);
  const lines = [
    `<div><span>名称インデックス</span><strong>${Object.keys(cache.nameIndex || {}).length} 件</strong></div>`,
    `<div><span>併用禁忌マップ</span><strong>${Object.keys(cache.interactions || {}).length} 件</strong></div>`,
    `<div><span>安全性データ</span><strong>${Object.keys(cache.safetyTagSummary || {}).length} 件</strong></div>`,
    `<div><span>最終更新</span><strong>${fmtDate(cache.fetchedAt)}</strong></div>`,
  ];
  $('stats').innerHTML = lines.join('');
}

$('refresh').addEventListener('click', async () => {
  $('status').textContent = '更新中...';
  $('refresh').disabled = true;
  try {
    const r = await chrome.runtime.sendMessage({ type: 'REFRESH_DATA' });
    if (r && r.ok) {
      $('status').textContent = '✓ 更新完了';
      await renderStats();
    } else {
      $('status').textContent = '✗ 失敗: ' + (r && r.error);
    }
  } catch (e) {
    $('status').textContent = '✗ エラー: ' + e;
  } finally {
    $('refresh').disabled = false;
  }
});

$('open-site').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://tomom87.github.io/drug-indication-db/' });
});

renderStats();
