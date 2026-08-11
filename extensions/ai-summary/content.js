/**
 * デジカル AI サマリー - Content Script
 * デジカル画面にUI を注入し、カルテ取得→LLM要約→サマリー書き込みを行う
 */

(function () {
  'use strict';

  // ===== 設定 =====
  const CONFIG = {
    LM_STUDIO_ENDPOINT: 'http://127.0.0.1:1234',
    SUMMARY_HEADER_PREFIX: 'AI要約',
    SUMMARY_HEADER_SUFFIX: '【医師要確認】'
  };

  // ===== ユーティリティ =====

  /** XSRF-TOKEN を Cookie から取得 */
  function getXsrfToken() {
    const cookies = document.cookie.split(';').map(c => c.trim());
    const xsrf = cookies.find(c => c.startsWith('XSRF-TOKEN='));
    return xsrf ? decodeURIComponent(xsrf.split('=')[1]) : null;
  }

  /** 今日の日付を YYYYMMDD 形式で返す */
  function todayYYYYMMDD() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  /** 今日の日付を YYYY/M/D 形式で返す */
  function todayDisplay() {
    const d = new Date();
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  /** デジカルAPIを呼ぶ（認証付きXHR） */
  function digikarApi(method, path, body = null) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, path, true);
      xhr.setRequestHeader('Accept', 'application/json, text/plain, */*');
      xhr.setRequestHeader('Content-Type', 'application/json');
      const token = getXsrfToken();
      if (token) xhr.setRequestHeader('X-XSRF-TOKEN', token);
      xhr.withCredentials = true;
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch (e) {
            resolve(xhr.responseText);
          }
        } else {
          reject(new Error(`API ${method} ${path}: ${xhr.status} ${xhr.statusText}`));
        }
      };
      xhr.onerror = () => reject(new Error(`Network error: ${method} ${path}`));
      xhr.send(body ? JSON.stringify(body) : null);
    });
  }

  // ===== API関数 =====

  /** 当日の受付リストを取得 */
  async function getReceptionList() {
    const date = todayYYYYMMDD();
    const data = await digikarApi('GET',
      `/public_api/current_medical_institution/reception_list?show_reservations=true&yyyymmdd=${date}`);
    return data.patient_visits || [];
  }

  /** 患者情報を取得 */
  async function getPatientInfo(patientId) {
    return await digikarApi('GET', `/public_api/patients/${patientId}`);
  }

  /** 当日のカルテを取得 */
  async function getKarte(patientId, date) {
    const data = await digikarApi('GET',
      `/public_api/patients/${patientId}/kartes/daily/${date}?include_reservations=true&renew_masters_for=${date}&include_reference=true`);
    return data.kartes || [];
  }

  /** サマリーを取得 */
  async function getSummary(patientId) {
    const data = await digikarApi('GET', `/public_api/patients/${patientId}/summary`);
    return data.patient_summary || null;
  }

  /** アレルギー情報を取得 */
  async function getAllergies(patientId) {
    try {
      const data = await digikarApi('GET', `/public_api/patients/${patientId}/allergies`);
      return data.allergies || [];
    } catch (e) {
      console.warn('アレルギー取得失敗:', e);
      return [];
    }
  }

  /** 副作用歴を取得 */
  async function getSideEffects(patientId) {
    try {
      const data = await digikarApi('GET', `/public_api/patients/${patientId}/side_effects`);
      return data.side_effects || [];
    } catch (e) {
      console.warn('副作用歴取得失敗:', e);
      return [];
    }
  }

  /** 既往歴を取得 */
  async function getAnamneses(patientId) {
    try {
      const data = await digikarApi('GET', `/public_api/patients/${patientId}/anamneses`);
      return data.anamneses || [];
    } catch (e) {
      console.warn('既往歴取得失敗:', e);
      return [];
    }
  }

  /** 傷病名を取得 */
  async function getDiseaseNames(patientId) {
    try {
      const data = await digikarApi('GET', `/public_api/patients/${patientId}/patient_disease_names`);
      return data.patient_disease_names || [];
    } catch (e) {
      console.warn('傷病名取得失敗:', e);
      return [];
    }
  }

  /** サマリーを書き込む（既存の場合はPUT、新規の場合はPOST） */
  async function writeSummary(patientId, summaryObj, newText) {
    if (summaryObj && summaryObj.id) {
      // 更新
      return await digikarApi('PUT', `/public_api/patients/${patientId}/summary`, {
        patient_summary: {
          summary: newText,
          patient_id: patientId,
          id: summaryObj.id,
          lock_version: summaryObj.lock_version
        }
      });
    } else {
      // 新規作成
      return await digikarApi('POST', `/public_api/patients/${patientId}/summary`, {
        patient_summary: {
          summary: newText,
          patient_id: patientId
        }
      });
    }
  }

  // ===== データ整形（API応答→LLM入力テキスト） =====

  /** HTMLタグを除去してプレーンテキストに変換 */
  function htmlToText(html) {
    if (!html) return '';
    const div = document.createElement('div');
    div.innerHTML = html;
    return div.textContent || div.innerText || '';
  }

  /** 患者情報を整形 */
  function formatPatientInfo(patient) {
    if (!patient) return { name: '不明', age_label: '不明', gender: '', comment: '' };
    return {
      name: `${patient.family_name || ''} ${patient.given_name || ''}`.trim() || '不明',
      age_label: patient.age_label || patient.age || '不明',
      gender: patient.gender_label || patient.gender || '',
      comment: patient.comment || ''
    };
  }

  /** アレルギー一覧をテキスト化 */
  function formatAllergies(allergies) {
    if (!allergies || allergies.length === 0) return '';
    return allergies.map(a => {
      const name = a.allergy_name || a.name || '不明';
      const symptom = a.symptom || '';
      return symptom ? `${name}（${symptom}）` : name;
    }).join('\n');
  }

  /** 副作用歴をテキスト化 */
  function formatSideEffects(sideEffects) {
    if (!sideEffects || sideEffects.length === 0) return '';
    return sideEffects.map(s => {
      const drug = s.drug_name || s.name || '不明';
      const symptom = s.symptom || s.side_effect || '';
      return symptom ? `${drug}→${symptom}` : drug;
    }).join('\n');
  }

  /** 既往歴をテキスト化 */
  function formatAnamneses(anamneses) {
    if (!anamneses || anamneses.length === 0) return '';
    return anamneses.map(a => {
      const name = a.disease_name || a.name || '不明';
      const note = a.note || a.memo || '';
      return note ? `${name}（${note}）` : name;
    }).join('\n');
  }

  /** 傷病名一覧をテキスト化 */
  function formatDiseaseNames(diseaseNames) {
    if (!diseaseNames || diseaseNames.length === 0) return '';
    return diseaseNames.map(d => {
      const name = d.disease_name || d.name || '不明';
      const start = d.start_date || '';
      const status = d.is_main ? '（主）' : '';
      const ended = d.end_date ? '（転帰済）' : '';
      return `${name}${status}${ended}${start ? ' ' + start + '〜' : ''}`;
    }).join('\n');
  }

  /** カルテデータからテキストを生成 */
  function karteToText(kartes) {
    if (!kartes || kartes.length === 0) return '';

    const parts = [];
    for (const karte of kartes) {
      // 主訴・所見 (SOAP)
      if (karte.diagnostic_impression && karte.diagnostic_impression.description) {
        parts.push('【主訴・所見】');
        parts.push(htmlToText(karte.diagnostic_impression.description));
      }

      // 投薬・処置
      if (karte.treatments && karte.treatments.length > 0) {
        for (const treatment of karte.treatments) {
          const typeLabel = treatment.treatment_type ? treatment.treatment_type.label : '処置';
          parts.push(`【${typeLabel}】`);

          if (treatment.items) {
            for (const item of treatment.items) {
              const drugName = item.drug ? item.drug.name : '不明';
              const amount = item.amount || '';
              parts.push(`  ${drugName} ${amount}`);
            }
          }

          if (treatment.medication_usage) {
            const usage = treatment.medication_usage;
            const whenLabel = usage.medication_usage_when ? usage.medication_usage_when.label : '';
            const days = usage.days || usage.amount || '';
            if (whenLabel) parts.push(`  用法: ${whenLabel} ${days}日分`);
          }
        }
      }
    }

    return parts.join('\n');
  }

  // ===== サマリー構築ロジック =====

  /** AI要約ヘッダーを生成 */
  function makeHeader(date) {
    return `${CONFIG.SUMMARY_HEADER_PREFIX}（${date}）${CONFIG.SUMMARY_HEADER_SUFFIX}`;
  }

  /** 既存サマリーからAI要約セクションとそれ以外を分離 */
  function parseSummary(summaryText) {
    if (!summaryText || !summaryText.trim()) {
      return { manualPart: '', aiPart: '' };
    }

    // AI要約ヘッダーの位置を探す
    const headerRegex = new RegExp(
      `${escapeRegex(CONFIG.SUMMARY_HEADER_PREFIX)}（[^）]*）${escapeRegex(CONFIG.SUMMARY_HEADER_SUFFIX)}`
    );
    const match = summaryText.match(headerRegex);

    if (match) {
      const idx = summaryText.indexOf(match[0]);
      const manualPart = summaryText.substring(0, idx).trim();
      return { manualPart, aiPart: summaryText.substring(idx).trim() };
    }

    // AI要約がない場合、全体を手動部分として扱う
    return { manualPart: summaryText.trim(), aiPart: '' };
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 新しいサマリーテキストを構築
   * LLMが構造化テキスト全体を出力するので、ヘッダーを付けて既存の手動記載と合成する
   */
  function buildNewSummary(existingSummary, aiSummaryText) {
    const { manualPart } = parseSummary(existingSummary);
    const header = makeHeader(todayDisplay());
    const newAiSection = `${header}\n${aiSummaryText}`;

    if (manualPart) {
      return `${manualPart}\n\n${newAiSection}`;
    }
    return newAiSection;
  }

  // ===== UI =====

  let panelEl, overlayEl, logEl, bodyEl;

  function injectUI() {
    // フローティングボタン
    const btn = document.createElement('button');
    btn.id = 'digikar-ai-summary-btn';
    btn.title = 'AI サマリー生成';
    btn.textContent = 'AI';
    btn.addEventListener('click', openPanel);
    document.body.appendChild(btn);

    // オーバーレイ
    overlayEl = document.createElement('div');
    overlayEl.id = 'digikar-ai-overlay';
    overlayEl.addEventListener('click', closePanel);
    document.body.appendChild(overlayEl);

    // パネル
    panelEl = document.createElement('div');
    panelEl.id = 'digikar-ai-panel';
    panelEl.innerHTML = `
      <div id="digikar-ai-panel-header">
        <span>デジカル AI サマリー</span>
        <button id="digikar-ai-close-btn">&times;</button>
      </div>
      <div id="digikar-ai-panel-body">
        <p>当日の全患者カルテを取得し、ローカルLLMで要約を生成します。</p>
        <div class="dai-progress" style="display:none">
          <div class="dai-progress-bar" style="width:0%"></div>
        </div>
        <div id="digikar-ai-patients"></div>
        <div id="digikar-ai-log"></div>
      </div>
      <div id="digikar-ai-panel-footer">
        <button class="dai-btn dai-btn-secondary" id="digikar-ai-cancel-btn">閉じる</button>
        <button class="dai-btn dai-btn-primary" id="digikar-ai-run-btn">実行</button>
      </div>
    `;
    document.body.appendChild(panelEl);

    bodyEl = document.getElementById('digikar-ai-patients');
    logEl = document.getElementById('digikar-ai-log');

    document.getElementById('digikar-ai-close-btn').addEventListener('click', closePanel);
    document.getElementById('digikar-ai-cancel-btn').addEventListener('click', closePanel);
    document.getElementById('digikar-ai-run-btn').addEventListener('click', runSummarization);
  }

  function openPanel() {
    overlayEl.classList.add('visible');
    panelEl.classList.add('visible');
    bodyEl.innerHTML = '<p style="color:#888">「実行」を押すと処理を開始します</p>';
    logEl.innerHTML = '';
    document.getElementById('digikar-ai-run-btn').disabled = false;
  }

  function closePanel() {
    overlayEl.classList.remove('visible');
    panelEl.classList.remove('visible');
  }

  function addLog(msg, type = '') {
    const entry = document.createElement('div');
    entry.className = `dai-log-entry ${type}`;
    entry.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logEl.appendChild(entry);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function setProgress(current, total) {
    const bar = panelEl.querySelector('.dai-progress');
    const fill = panelEl.querySelector('.dai-progress-bar');
    bar.style.display = 'block';
    fill.style.width = `${Math.round((current / total) * 100)}%`;
  }

  function addPatientCard(patientName, patientId, status, content = '') {
    const card = document.createElement('div');
    card.className = 'dai-patient-card';
    card.id = `dai-card-${patientId}`;

    const statusClass = {
      'pending': 'dai-status-pending',
      'done': 'dai-status-done',
      'skip': 'dai-status-skip',
      'error': 'dai-status-error'
    }[status] || 'dai-status-pending';

    const statusLabel = {
      'pending': '処理中…',
      'done': '完了',
      'skip': 'スキップ',
      'error': 'エラー'
    }[status] || status;

    card.innerHTML = `
      <div class="dai-patient-card-header">
        <span>${patientName} (ID: ${patientId})</span>
        <span class="dai-status ${statusClass}">${statusLabel}</span>
      </div>
      ${content ? `<div class="dai-patient-card-body">${content}</div>` : ''}
    `;
    bodyEl.appendChild(card);
    return card;
  }

  function updatePatientCard(patientId, status, content = '') {
    const card = document.getElementById(`dai-card-${patientId}`);
    if (!card) return;

    const statusClass = {
      'pending': 'dai-status-pending',
      'done': 'dai-status-done',
      'skip': 'dai-status-skip',
      'error': 'dai-status-error'
    }[status] || 'dai-status-pending';

    const statusLabel = {
      'pending': '処理中…',
      'done': '完了',
      'skip': 'スキップ',
      'error': 'エラー'
    }[status] || status;

    card.querySelector('.dai-status').className = `dai-status ${statusClass}`;
    card.querySelector('.dai-status').textContent = statusLabel;

    if (content) {
      let body = card.querySelector('.dai-patient-card-body');
      if (!body) {
        body = document.createElement('div');
        body.className = 'dai-patient-card-body';
        card.appendChild(body);
      }
      body.textContent = content;
    }
  }

  // ===== メイン処理 =====

  async function runSummarization() {
    const runBtn = document.getElementById('digikar-ai-run-btn');
    const fabBtn = document.getElementById('digikar-ai-summary-btn');
    runBtn.disabled = true;
    fabBtn.classList.add('running');
    bodyEl.innerHTML = '';
    logEl.innerHTML = '';

    try {
      // 1. LM Studio 接続確認
      addLog('LM Studio 接続確認中…');
      const healthResult = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          { type: 'LLM_HEALTH_CHECK', endpoint: CONFIG.LM_STUDIO_ENDPOINT },
          response => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (response.success) {
              resolve(response.data);
            } else {
              reject(new Error(response.error));
            }
          }
        );
      });
      const modelName = healthResult.data && healthResult.data.length > 0
        ? healthResult.data[0].id : 'default';
      addLog(`LM Studio 接続OK (model: ${modelName})`, 'success');

      // 2. 受付リスト取得
      addLog('受付リスト取得中…');
      const visits = await getReceptionList();
      addLog(`当日の患者数: ${visits.length}名`, 'success');

      if (visits.length === 0) {
        addLog('当日の受付患者がいません。', 'error');
        runBtn.disabled = false;
        fabBtn.classList.remove('running');
        return;
      }

      // 3. 各患者を処理
      const date = todayYYYYMMDD();

      for (let i = 0; i < visits.length; i++) {
        const visit = visits[i];
        const patientId = visit.patient_id;
        const patientName = visit.patient
          ? `${visit.patient.family_name} ${visit.patient.given_name}`
          : `患者ID: ${patientId}`;

        setProgress(i, visits.length);
        addLog(`[${i + 1}/${visits.length}] ${patientName} 処理中…`);
        addPatientCard(patientName, patientId, 'pending');

        try {
          // カルテ取得
          const kartes = await getKarte(patientId, date);
          if (!kartes || kartes.length === 0) {
            addLog(`  ${patientName}: カルテなし → スキップ`);
            updatePatientCard(patientId, 'skip', 'カルテ記載なし');
            continue;
          }

          // カルテをテキスト化
          const karteText = karteToText(kartes);
          if (!karteText.trim()) {
            addLog(`  ${patientName}: カルテ内容が空 → スキップ`);
            updatePatientCard(patientId, 'skip', 'カルテ内容なし');
            continue;
          }

          // 患者の追加情報を並列取得
          addLog(`  ${patientName}: 患者情報取得中…`);
          const [patientData, allergies, sideEffects, anamneses, diseaseNames, summaryObj] =
            await Promise.all([
              getPatientInfo(patientId),
              getAllergies(patientId),
              getSideEffects(patientId),
              getAnamneses(patientId),
              getDiseaseNames(patientId),
              getSummary(patientId)
            ]);

          const patientInfo = formatPatientInfo(patientData);
          const existingSummary = summaryObj ? (summaryObj.summary || '') : '';

          // LLMで要約生成（構造化データをすべて渡す）
          addLog(`  ${patientName}: LLM要約生成中…`);
          const aiResult = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage(
              {
                type: 'LLM_SUMMARIZE',
                payload: {
                  endpoint: CONFIG.LM_STUDIO_ENDPOINT,
                  karteText: karteText,
                  patientInfo: patientInfo,
                  diseaseNames: formatDiseaseNames(diseaseNames),
                  allergies: formatAllergies(allergies),
                  sideEffects: formatSideEffects(sideEffects),
                  anamneses: formatAnamneses(anamneses),
                  existingSummary: existingSummary
                }
              },
              response => {
                if (chrome.runtime.lastError) {
                  reject(new Error(chrome.runtime.lastError.message));
                } else if (response.success) {
                  resolve(response.data);
                } else {
                  reject(new Error(response.error));
                }
              }
            );
          });

          addLog(`  ${patientName}: LLM応答取得`, 'success');

          // 新しいサマリーを構築（LLMが構造化テキスト全体を出力するのでヘッダーを付けるだけ）
          const newSummaryText = buildNewSummary(existingSummary, aiResult);

          // サマリー書き込み
          await writeSummary(patientId, summaryObj, newSummaryText);

          const displayText = `${makeHeader(todayDisplay())}\n${aiResult}`;
          updatePatientCard(patientId, 'done', displayText);
          addLog(`  ${patientName}: サマリー更新完了`, 'success');

        } catch (err) {
          addLog(`  ${patientName}: エラー - ${err.message}`, 'error');
          updatePatientCard(patientId, 'error', err.message);
        }
      }

      setProgress(visits.length, visits.length);
      addLog('全患者の処理が完了しました。', 'success');

    } catch (err) {
      addLog(`致命的エラー: ${err.message}`, 'error');
    } finally {
      runBtn.disabled = false;
      fabBtn.classList.remove('running');
    }
  }

  // ===== 初期化 =====
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectUI);
  } else {
    injectUI();
  }

})();
