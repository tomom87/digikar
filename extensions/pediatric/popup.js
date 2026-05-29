import { detectPatientFromActiveTab } from './digikar.js';
import {
  loadDrugs,
  calcAllDoses,
  globalAlerts,
  calcAgeMonths,
  formatAgeShort
} from './drugs.js';

let currentDrugs = [];
let lastDoses = [];

async function init() {
  currentDrugs = await loadDrugs();

  document.getElementById('open-options').addEventListener('click', () => {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open(chrome.runtime.getURL('options.html'));
    }
  });

  document.getElementById('birth-date').addEventListener('input', recalc);
  document.getElementById('weight').addEventListener('input', recalc);
  document.getElementById('fetch-karte').addEventListener('click', onFetchKarte);
  document.getElementById('copy-all').addEventListener('click', onCopyAll);

  // 設定画面で編集された薬剤を即反映
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'sync' && changes.pediatric_drugs_v1) {
      currentDrugs = await loadDrugs();
      recalc();
    }
  });

  recalc();
}

async function onFetchKarte() {
  const btn = document.getElementById('fetch-karte');
  const msg = document.getElementById('fetch-msg');
  btn.disabled = true;
  btn.textContent = '...';
  msg.classList.remove('hidden');
  msg.className = 'msg';
  msg.textContent = '取得中...';
  try {
    const r = await detectPatientFromActiveTab();
    if (!r.ok) {
      msg.textContent = r.error;
      msg.className = 'msg error';
      return;
    }
    document.getElementById('birth-date').value = r.birthDate;
    const parts = [`生年月日 ${r.birthDate}`];
    if (r.weightKg != null) {
      document.getElementById('weight').value = String(r.weightKg);
      const dateLabel = r.vitalsDate ? `（測定 ${formatVitalsDate(r.vitalsDate)}）` : '';
      parts.push(`体重 ${r.weightKg}kg${dateLabel}`);
    } else {
      parts.push('体重: バイタル未記録');
    }
    msg.textContent = `取得: ${r.name || '患者'} / ${parts.join(' / ')}`;
    msg.className = 'msg success';
    recalc();
  } catch (e) {
    msg.textContent = (e && e.message) ? e.message : String(e);
    msg.className = 'msg error';
  } finally {
    btn.disabled = false;
    btn.textContent = 'カルテから';
  }
}

function recalc() {
  const birthDate = document.getElementById('birth-date').value;
  const weightStr = document.getElementById('weight').value;
  const weight = parseFloat(weightStr);
  const validWeight = !isNaN(weight) && weight > 0 ? weight : null;

  const ageMonths = calcAgeMonths(birthDate);
  const ageLabel = formatAgeShort(birthDate);

  const ageDisplay = document.getElementById('age-display');
  if (ageLabel) {
    ageDisplay.classList.remove('hidden');
    ageDisplay.innerHTML = `年齢: <strong></strong>`;
    ageDisplay.querySelector('strong').textContent = ageLabel;
  } else {
    ageDisplay.classList.add('hidden');
    ageDisplay.textContent = '';
  }

  const alerts = globalAlerts(validWeight, ageMonths);
  const alertsDiv = document.getElementById('alerts');
  alertsDiv.innerHTML = '';
  alerts.forEach((a) => {
    const div = document.createElement('div');
    div.className = 'alert';
    div.textContent = '⚠ ' + a;
    alertsDiv.appendChild(div);
  });

  lastDoses = calcAllDoses(currentDrugs, validWeight, ageMonths);
  renderDoses(lastDoses);
}

function renderDoses(doses) {
  const container = document.getElementById('doses');
  container.innerHTML = '';
  doses.forEach((d) => {
    const card = document.createElement('div');
    card.className = 'drug-card' + (d.unsuitable ? ' unsuitable' : '');

    const name = document.createElement('div');
    name.className = 'drug-name';
    name.textContent = d.label;
    card.appendChild(name);

    const text = document.createElement('div');
    text.className = 'drug-text';
    text.textContent = d.text;
    card.appendChild(text);

    d.warnings.forEach((w) => {
      const wd = document.createElement('div');
      wd.className = 'warn';
      wd.textContent = '※ ' + w;
      card.appendChild(wd);
    });

    const btn = document.createElement('button');
    btn.className = 'copy-one';
    btn.textContent = 'この行をコピー';
    btn.disabled = !!d.unsuitable;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(d.text);
        btn.textContent = 'コピー済';
        setTimeout(() => { btn.textContent = 'この行をコピー'; }, 1500);
      } catch (e) {
        // ignore
      }
    });
    card.appendChild(btn);
    container.appendChild(card);
  });
}

async function onCopyAll() {
  const text = lastDoses
    .filter((d) => !d.unsuitable)
    .map((d) => d.text)
    .join('\n');
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById('copy-all');
    btn.textContent = 'コピー済';
    setTimeout(() => { btn.textContent = '全行をコピー'; }, 1500);
  } catch (e) {
    // ignore
  }
}

function formatVitalsDate(d) {
  // ISO 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm:ss...' を 'YYYY/MM/DD' に整形
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}/${m[2]}/${m[3]}` : String(d);
}

init();
