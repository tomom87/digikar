import {
  loadDrugs,
  saveDrugs,
  resetDrugs,
  calcAllDoses
} from './drugs.js';

let drugs = [];
let saveTimer = null;

async function init() {
  drugs = await loadDrugs();
  document.getElementById('add-drug').addEventListener('click', addDrug);
  document.getElementById('reset').addEventListener('click', onReset);
  render();
}

function render() {
  const list = document.getElementById('drug-list');
  list.innerHTML = '';
  drugs.forEach((d, idx) => list.appendChild(buildDrugCard(d, idx)));
}

function buildDrugCard(drug, idx) {
  const tpl = document.getElementById('drug-template');
  const fragment = tpl.content.cloneNode(true);
  const root = fragment.querySelector('.drug-editor');
  root.dataset.idx = String(idx);

  // ラジオボタンに固有のname属性を付与（複数行が混ざらないように）
  const radioName = `mode-${idx}-${Date.now()}`;
  root.querySelector('.mode-weight').name = radioName;
  root.querySelector('.mode-age').name = radioName;

  // === ヘッダー ===
  const nameInput = root.querySelector('.drug-name-input');
  nameInput.value = drug.name || '';
  nameInput.addEventListener('input', () => {
    drugs[idx].name = nameInput.value;
    debouncedSave();
  });

  const enabledInput = root.querySelector('.drug-enabled');
  enabledInput.checked = drug.enabled !== false;
  enabledInput.addEventListener('change', () => {
    drugs[idx].enabled = enabledInput.checked;
    debouncedSave();
  });

  root.querySelector('.drug-up').addEventListener('click', () => moveDrug(idx, -1));
  root.querySelector('.drug-down').addEventListener('click', () => moveDrug(idx, +1));
  root.querySelector('.drug-delete').addEventListener('click', () => deleteDrug(idx));

  // === モード切替 ===
  const isWeight = drug.mode !== 'age';
  const wFields = root.querySelector('.weight-fields');
  const aFields = root.querySelector('.age-fields');
  const modeWeight = root.querySelector('.mode-weight');
  const modeAge = root.querySelector('.mode-age');
  modeWeight.checked = isWeight;
  modeAge.checked = !isWeight;
  wFields.style.display = isWeight ? '' : 'none';
  aFields.style.display = isWeight ? 'none' : '';

  modeWeight.addEventListener('change', () => {
    drugs[idx].mode = 'weight';
    if (!drugs[idx].weight) drugs[idx].weight = { mgPerKg: 10, per: 'day', productMgPerG: 100, roundUnit: 0.05 };
    wFields.style.display = '';
    aFields.style.display = 'none';
    debouncedSave();
    updatePreview(root, idx);
  });
  modeAge.addEventListener('change', () => {
    drugs[idx].mode = 'age';
    if (!drugs[idx].age) drugs[idx].age = { table: [], unsuitableMessage: '' };
    wFields.style.display = 'none';
    aFields.style.display = '';
    renderAgeTable(root.querySelector('.age-table-body'), idx);
    debouncedSave();
    updatePreview(root, idx);
  });

  // === 体重フィールド ===
  const w = drug.weight || {};
  bindNumberField(root.querySelector('.w-mgPerKg'), w.mgPerKg, (v) => {
    ensureWeight(idx);
    drugs[idx].weight.mgPerKg = v;
    debouncedSave();
    updatePreview(root, idx);
  });
  bindSelectField(root.querySelector('.w-per'), w.per || 'day', (v) => {
    ensureWeight(idx);
    drugs[idx].weight.per = v;
    debouncedSave();
    updatePreview(root, idx);
  });
  bindNumberField(root.querySelector('.w-productMgPerG'), w.productMgPerG, (v) => {
    ensureWeight(idx);
    drugs[idx].weight.productMgPerG = v;
    debouncedSave();
    updatePreview(root, idx);
  });
  bindNumberField(root.querySelector('.w-roundUnit'), w.roundUnit ?? 0.05, (v) => {
    ensureWeight(idx);
    drugs[idx].weight.roundUnit = v;
    debouncedSave();
    updatePreview(root, idx);
  });
  bindNumberField(root.querySelector('.w-maxDoseAdultMg'), w.maxDoseAdultMg, (v) => {
    ensureWeight(idx);
    drugs[idx].weight.maxDoseAdultMg = v;
    debouncedSave();
  });
  bindSelectField(root.querySelector('.w-maxDoseAdultPer'), w.maxDoseAdultPer || 'day', (v) => {
    ensureWeight(idx);
    drugs[idx].weight.maxDoseAdultPer = v;
    debouncedSave();
  });

  // === 年齢フィールド ===
  const a = drug.age || { table: [], unsuitableMessage: '' };
  renderAgeTable(root.querySelector('.age-table-body'), idx);
  root.querySelector('.age-row-add').addEventListener('click', () => {
    ensureAge(idx);
    drugs[idx].age.table.push({ minMonths: 0, maxMonths: null, doseLabel: '' });
    renderAgeTable(root.querySelector('.age-table-body'), idx);
    debouncedSave();
    updatePreview(root, idx);
  });
  const aUnsuitable = root.querySelector('.age-unsuitable');
  aUnsuitable.value = a.unsuitableMessage || '';
  aUnsuitable.addEventListener('input', () => {
    ensureAge(idx);
    drugs[idx].age.unsuitableMessage = aUnsuitable.value;
    debouncedSave();
  });

  // === テンプレート ===
  const tplInput = root.querySelector('.template');
  tplInput.value = drug.template || '';
  tplInput.addEventListener('input', () => {
    drugs[idx].template = tplInput.value;
    debouncedSave();
    updatePreview(root, idx);
  });

  updatePreview(root, idx);
  return root;
}

function renderAgeTable(tbody, drugIdx) {
  tbody.innerHTML = '';
  const drug = drugs[drugIdx];
  if (!drug.age) drug.age = { table: [], unsuitableMessage: '' };
  drug.age.table.forEach((row, rIdx) => {
    const tr = document.createElement('tr');
    tr.appendChild(numericCell(row.minMonths, (v) => {
      drug.age.table[rIdx].minMonths = v;
      debouncedSave();
      refreshPreviewByIdx(drugIdx);
    }));
    tr.appendChild(numericCell(row.maxMonths, (v) => {
      drug.age.table[rIdx].maxMonths = v;
      debouncedSave();
      refreshPreviewByIdx(drugIdx);
    }, '∞'));
    tr.appendChild(textCell(row.doseLabel, (v) => {
      drug.age.table[rIdx].doseLabel = v;
      debouncedSave();
      refreshPreviewByIdx(drugIdx);
    }));
    const tdBtn = document.createElement('td');
    const delBtn = document.createElement('button');
    delBtn.className = 'age-row-del';
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', () => {
      drug.age.table.splice(rIdx, 1);
      renderAgeTable(tbody, drugIdx);
      debouncedSave();
      refreshPreviewByIdx(drugIdx);
    });
    tdBtn.appendChild(delBtn);
    tr.appendChild(tdBtn);
    tbody.appendChild(tr);
  });
}

function numericCell(value, onChange, placeholder = '') {
  const td = document.createElement('td');
  const input = document.createElement('input');
  input.type = 'number';
  input.value = (value == null || value === '') ? '' : String(value);
  input.placeholder = placeholder;
  input.addEventListener('input', () => {
    const v = input.value === '' ? null : Number(input.value);
    onChange(v);
  });
  td.appendChild(input);
  return td;
}

function textCell(value, onChange) {
  const td = document.createElement('td');
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value || '';
  input.addEventListener('input', () => onChange(input.value));
  td.appendChild(input);
  return td;
}

function bindNumberField(input, value, onChange) {
  input.value = (value == null || value === '') ? '' : String(value);
  input.addEventListener('input', () => {
    const v = input.value === '' ? null : Number(input.value);
    onChange(v);
  });
}

function bindSelectField(select, value, onChange) {
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
}

function ensureWeight(idx) {
  if (!drugs[idx].weight) drugs[idx].weight = {};
}
function ensureAge(idx) {
  if (!drugs[idx].age) drugs[idx].age = { table: [], unsuitableMessage: '' };
}

function refreshPreviewByIdx(idx) {
  const root = document.querySelector(`.drug-editor[data-idx="${idx}"]`);
  if (root) updatePreview(root, idx);
}

function updatePreview(root, idx) {
  const span = root.querySelector('.preview-text');
  const drug = drugs[idx];
  // 体重10kg, 36か月でサンプル計算
  const sample = calcAllDoses([drug], 10, 36);
  span.textContent = sample[0] ? sample[0].text : '---';
}

function debouncedSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await saveDrugs(drugs);
      showStatus('保存しました', 'success');
    } catch (e) {
      showStatus('保存失敗: ' + (e.message || e), 'error');
    }
  }, 400);
}

function showStatus(msg, type) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = 'status ' + type;
  clearTimeout(showStatus._t);
  showStatus._t = setTimeout(() => el.classList.add('hidden'), 1800);
}

function moveDrug(idx, dir) {
  const newIdx = idx + dir;
  if (newIdx < 0 || newIdx >= drugs.length) return;
  const tmp = drugs[idx];
  drugs[idx] = drugs[newIdx];
  drugs[newIdx] = tmp;
  saveDrugs(drugs).then(() => showStatus('並べ替えました', 'success'));
  render();
}

function deleteDrug(idx) {
  if (!confirm(`「${drugs[idx].name || '無題'}」を削除しますか？`)) return;
  drugs.splice(idx, 1);
  saveDrugs(drugs).then(() => showStatus('削除しました', 'success'));
  render();
}

function addDrug() {
  drugs.push({
    id: 'custom_' + Date.now(),
    name: '新規薬剤',
    enabled: true,
    mode: 'weight',
    template: '新規薬剤　1日{dose}　分3 毎食後',
    weight: { mgPerKg: 10, per: 'day', productMgPerG: 100, roundUnit: 0.05, maxDoseAdultMg: null, maxDoseAdultPer: 'day' }
  });
  saveDrugs(drugs).then(() => showStatus('追加しました', 'success'));
  render();
}

async function onReset() {
  if (!confirm('全ての薬剤を初期値（片山クリニック準拠の7薬剤）に戻します。\nカスタム追加した薬剤は削除されます。よろしいですか？')) return;
  await resetDrugs();
  drugs = await loadDrugs();
  render();
  showStatus('初期値に戻しました', 'success');
}

init();
