/**
 * デジカル バーコード受付 Chrome Extension
 * 
 * バーコードリーダーの入力を検知し、デジカルの受付を自動化する。
 * 
 * 動作モード:
 *   Mode A (DOM): UIクリック自動化（デフォルト、POST body不要）
 *   Mode B (API): patient_visits APIを直接叩く（高速、要POST bodyテンプレート）
 * 
 * バーコードリーダーはHIDキーボードとして動作するため、
 * 高速連続キー入力 + Enter をバーコードスキャンとして検知する。
 */

(function () {
  'use strict';

  // ============================================================
  // 設定
  // ============================================================
  const CONFIG = {
    // バーコード検知パラメータ
    BARCODE_MAX_INTER_KEY_MS: 80,   // キー間の最大間隔(ms) — これより速い連続入力をバーコードと判定
    BARCODE_MIN_LENGTH: 4,          // バーコードの最小文字数
    BARCODE_TIMEOUT_MS: 150,        // バッファリセットまでの待機時間(ms)

    // DOM待機
    POLL_INTERVAL_MS: 100,          // DOM要素のポーリング間隔
    POLL_MAX_WAIT_MS: 5000,         // 最大待機時間

    // API
    PATIENT_SEARCH_URL: '/public_api/current_medical_institution/patients',
    PATIENT_VISITS_URL: '/public_api/patient_visits',

    // 動作モード: 'dom' or 'api'
    // api = 高速（約200ms）、dom = UI操作経由（2-3秒）
    MODE: 'api',

    // DOM自動操作後にダイアログ内の「登録」を自動クリックするか
    AUTO_SUBMIT: true,
  };

  // ============================================================
  // UI オーバーレイ
  // ============================================================
  function createOverlay() {
    const overlay = document.createElement('div');
    overlay.id = 'digikar-barcode-overlay';
    overlay.innerHTML = `
      <div id="digikar-barcode-status" class="idle">🔍 バーコード待機中</div>
    `;
    document.body.appendChild(overlay);

    const buffer = document.createElement('div');
    buffer.id = 'digikar-barcode-buffer';
    document.body.appendChild(buffer);

    // 初期表示（3秒後にフェードアウト）
    showStatus('idle', '🔍 バーコード待機中');
    setTimeout(() => hideStatus(), 3000);
  }

  function showStatus(type, message) {
    const el = document.getElementById('digikar-barcode-status');
    if (!el) return;
    el.className = `${type} visible`;
    el.textContent = message;
  }

  function hideStatus() {
    const el = document.getElementById('digikar-barcode-status');
    if (el) el.classList.remove('visible');
  }

  function showBuffer(text) {
    const el = document.getElementById('digikar-barcode-buffer');
    if (!el) return;
    el.textContent = text;
    el.classList.add('visible');
  }

  function hideBuffer() {
    const el = document.getElementById('digikar-barcode-buffer');
    if (el) el.classList.remove('visible');
  }

  // ============================================================
  // バーコードリーダー入力検知
  // ============================================================
  let barcodeBuffer = '';
  let lastKeyTime = 0;
  let bufferTimeoutId = null;
  let isProcessing = false;

  function initBarcodeDetection() {
    document.addEventListener('keydown', handleKeyDown, true);
  }

  function handleKeyDown(e) {
    if (isProcessing) return;

    const now = Date.now();
    const timeSinceLastKey = now - lastKeyTime;

    // Enter キー = バーコード確定
    if (e.key === 'Enter' && barcodeBuffer.length >= CONFIG.BARCODE_MIN_LENGTH) {
      e.preventDefault();
      e.stopPropagation();
      const scannedValue = barcodeBuffer;
      resetBuffer();
      hideBuffer();
      processBarcode(scannedValue);
      return;
    }

    // 通常の文字入力
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // 前回のキーから時間が空きすぎていたらバッファリセット
      if (barcodeBuffer.length > 0 && timeSinceLastKey > CONFIG.BARCODE_MAX_INTER_KEY_MS) {
        resetBuffer();
      }

      barcodeBuffer += e.key;
      lastKeyTime = now;

      // バーコード入力中にフォーカスがテキスト入力にある場合、入力を抑制
      // （受付画面のテーブル上ではフォーカス対象がないケースが多い）
      if (barcodeBuffer.length >= 2 && timeSinceLastKey < CONFIG.BARCODE_MAX_INTER_KEY_MS) {
        // 高速入力 = バーコード → イベント消費してページに渡さない
        e.preventDefault();
        e.stopPropagation();
      }

      // バッファ表示
      if (barcodeBuffer.length >= 2) {
        showBuffer(barcodeBuffer);
      }

      // タイムアウトリセット
      clearTimeout(bufferTimeoutId);
      bufferTimeoutId = setTimeout(() => {
        resetBuffer();
        hideBuffer();
      }, CONFIG.BARCODE_TIMEOUT_MS);
    }
  }

  function resetBuffer() {
    barcodeBuffer = '';
    lastKeyTime = 0;
    clearTimeout(bufferTimeoutId);
  }

  // ============================================================
  // バーコード処理メイン
  // ============================================================
  async function processBarcode(patientNumber) {
    if (isProcessing) return;
    isProcessing = true;

    console.log(`[DigiKar Barcode] スキャン検知: ${patientNumber}`);
    showStatus('scanning', `🔍 検索中: ${patientNumber}`);

    try {
      // Step 1: 患者検索
      const patient = await searchPatient(patientNumber);
      if (!patient) {
        showStatus('error', `❌ 患者が見つかりません: ${patientNumber}`);
        setTimeout(() => hideStatus(), 4000);
        isProcessing = false;
        return;
      }

      console.log(`[DigiKar Barcode] 患者発見: ${patient.name} (ID: ${patient.id})`);
      showStatus('processing', `📋 受付中: ${patient.kana_name || patient.name}`);

      // Step 2: 受付実行
      if (CONFIG.MODE === 'api') {
        await registerViaAPI(patient);
      } else {
        await registerViaDOM(patientNumber, patient);
      }

      showStatus('success', `✅ 受付完了: ${patient.kana_name || patient.name}`);
      setTimeout(() => hideStatus(), 4000);

    } catch (err) {
      console.error('[DigiKar Barcode] エラー:', err);
      showStatus('error', `❌ エラー: ${err.message}`);
      setTimeout(() => hideStatus(), 5000);
    } finally {
      isProcessing = false;
    }
  }

  // ============================================================
  // API: 患者検索
  // ============================================================
  async function searchPatient(keyword) {
    const url = `${CONFIG.PATIENT_SEARCH_URL}?keyword=${encodeURIComponent(keyword)}&limit=10`;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`患者検索API失敗: ${res.status}`);

    const data = await res.json();
    if (!data.patients || data.patients.length === 0) return null;

    // orca_patient_id が完全一致するものを探す
    const exact = data.patients.find(p => p.orca_patient_id === keyword);
    return exact || data.patients[0];
  }

  // ============================================================
  // Mode A: DOM自動操作による受付
  // ============================================================
  async function registerViaDOM(patientNumber, patient) {
    // 1. 検索ダイアログが開いていたら閉じる
    const existingDialog = document.querySelector('[role="dialog"] h2, dialog h2');
    if (existingDialog) {
      const closeBtn = existingDialog.parentElement.querySelector('button');
      if (closeBtn && !closeBtn.textContent.trim()) {
        closeBtn.click();
        await wait(300);
      }
    }

    // 2. 虫眼鏡（検索）ボタンをクリック
    const searchBtn = findSearchButton();
    if (!searchBtn) throw new Error('検索ボタンが見つかりません');
    searchBtn.click();

    // 3. 検索ダイアログの出現を待つ
    const searchInput = await waitForElement(
      () => document.querySelector('[role="dialog"] input[placeholder*="患者番号"], dialog input[placeholder*="患者番号"]'),
      '検索入力欄'
    );

    // 4. 患者番号を入力
    setNativeValue(searchInput, patientNumber);
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    searchInput.dispatchEvent(new Event('change', { bubbles: true }));

    // 5. 検索結果の更新を待つ（デバウンス考慮）
    await wait(800);

    // 6. 該当行の「受付」ボタンを探してクリック
    const receptionBtn = await waitForElement(
      () => findReceptionButton(patientNumber),
      '受付ボタン'
    );
    receptionBtn.click();

    // 7. 受付登録ダイアログの出現を待つ
    const registerDialog = await waitForElement(
      () => {
        const dialogs = document.querySelectorAll('[role="dialog"], dialog');
        for (const d of dialogs) {
          const heading = d.querySelector('h2, h3, [role="heading"]');
          if (heading && heading.textContent.includes('受付登録')) return d;
        }
        return null;
      },
      '受付登録ダイアログ'
    );

    // 8. AUTO_SUBMIT なら「登録」ボタンをクリック
    if (CONFIG.AUTO_SUBMIT) {
      await wait(500); // 保険情報の読み込みを待つ

      const submitBtn = await waitForElement(
        () => {
          const buttons = registerDialog.querySelectorAll('button');
          for (const btn of buttons) {
            if (btn.textContent.trim() === '登録') return btn;
          }
          return null;
        },
        '登録ボタン'
      );

      submitBtn.click();
      console.log('[DigiKar Barcode] 登録ボタンクリック完了');

      // 受付一覧のリロードを待つ
      await wait(1000);
    }
  }

  /**
   * ヘッダー内の虫眼鏡（患者検索）ボタンを見つける。
   * SVGパスの先頭文字列で同定する。
   */
  function findSearchButton() {
    const headerButtons = document.querySelectorAll('nav button, header button, [role="banner"] button');
    for (const btn of headerButtons) {
      const svg = btn.querySelector('svg');
      if (!svg) continue;
      const path = svg.querySelector('path');
      if (!path) continue;
      const d = path.getAttribute('d') || '';
      // 虫眼鏡アイコンの特徴: 円弧 + 対角線（検索アイコンの典型パターン）
      if (d.includes('6.383') || d.includes('search') || d.includes('M15.357')) {
        return btn;
      }
    }
    // フォールバック: 5番目のヘッダーボタン（観察に基づく位置）
    return headerButtons[4] || null;
  }

  /**
   * 検索結果テーブル内で、指定した患者番号の行にある「受付」ボタンを探す。
   */
  function findReceptionButton(patientNumber) {
    const dialog = document.querySelector('[role="dialog"], dialog');
    if (!dialog) return null;

    // テーブルの全セルを走査
    const allElements = dialog.querySelectorAll('*');
    for (const el of allElements) {
      if (el.children.length > 0) continue;
      if (el.textContent.trim() !== patientNumber) continue;

      // 患者番号セルを含む行を見つける
      let row = el.closest('tr');
      if (!row) {
        // tr がない場合（CSS Grid等）、親を2-3階層遡って同レベルのボタンを探す
        row = el.parentElement?.parentElement?.parentElement || el.parentElement?.parentElement;
      }
      if (!row) continue;

      const buttons = row.querySelectorAll('button');
      for (const btn of buttons) {
        if (btn.textContent.trim() === '受付') return btn;
      }
    }
    return null;
  }

  // ============================================================
  // Mode B: API直接呼び出しによる受付 ★実装済み
  // ============================================================

  /**
   * デフォルトの担当医・診療科設定。
   * 複数医師がいるクリニックでは CONFIG に設定値を追加するか、
   * fetchDacilities() で動的取得した値を使う。
   */
  const API_DEFAULTS = {
    orca_doctor_id: 0,   // ★自院の値に置き換える        // 〇〇 太郎
    specialty_id: 0,     // ★自院の値に置き換える          // 内科
    visit_type: 'outpatient',   // 外来
  };

  /**
   * XSRF-TOKEN をCookieから取得する。
   * デジカルのPOSTリクエストに必要。
   */
  function getXsrfToken() {
    const cookies = document.cookie.split(';').map(c => c.trim());
    const xsrf = cookies.find(c => c.startsWith('XSRF-TOKEN='));
    return xsrf ? decodeURIComponent(xsrf.split('=')[1]) : null;
  }

  /**
   * 担当医一覧を取得する。
   * 将来の複数医師対応に備えたヘルパー関数。
   */
  async function fetchDoctors(yyyymmdd) {
    const url = `/public_api/current_medical_institution/orca_doctors?yyyymmdd=${yyyymmdd}`;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) return [];
    const data = await res.json();
    return data.orca_doctors || [];
  }

  /**
   * Mode B: patient_visits APIを直接呼び出して受付登録する。
   * DOMモードの2-3秒に対し、約200msで完了する。
   */
  async function registerViaAPI(patient) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const acceptedAt = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    const body = {
      patient_visit: {
        orca_doctor_id: API_DEFAULTS.orca_doctor_id,
        specialty_id: API_DEFAULTS.specialty_id,
        patient_id: patient.id,
        accepted_at: acceptedAt,
        insurance_confirmed: false,
        limit_certificate_related_approval: false,
        enable_electronic_prescription: false,
        expense_and_burdens: [],
        electronic_prescription: false,
        past_prescription_approval: false,
        visit_type: API_DEFAULTS.visit_type,
      }
    };

    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };

    // XSRF-TOKEN が必要な場合
    const xsrf = getXsrfToken();
    if (xsrf) {
      headers['X-XSRF-TOKEN'] = xsrf;
    }

    console.log('[DigiKar Barcode] API受付リクエスト:', JSON.stringify(body));

    const res = await fetch(CONFIG.PATIENT_VISITS_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('[DigiKar Barcode] API受付エラー:', res.status, errText);
      throw new Error(`受付API失敗: ${res.status} ${errText.substring(0, 200)}`);
    }

    const result = await res.json();
    console.log('[DigiKar Barcode] API受付成功:', result.patientVisit?.id);

    // 受付一覧を更新するためリロード
    window.location.reload();
  }

  // ============================================================
  // POSTボディ学習機能（API直接呼び出し準備用）
  // ============================================================
  function installPostBodyCapture() {
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      const method = (init?.method || '').toUpperCase();

      if (method === 'POST' && url.includes('patient_visits')) {
        try {
          const bodyStr = typeof init?.body === 'string' ? init.body : null;
          if (bodyStr) {
            localStorage.setItem('digikar_barcode_visit_template', bodyStr);
            console.log('[DigiKar Barcode] POST bodyテンプレートを学習しました:', bodyStr.substring(0, 200));
          }
        } catch (e) { /* ignore */ }
      }

      return origFetch.call(this, input, init);
    };
  }

  // ============================================================
  // ユーティリティ
  // ============================================================
  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 要素の出現をポーリングで待つ
   */
  function waitForElement(finder, label, maxWait) {
    maxWait = maxWait || CONFIG.POLL_MAX_WAIT_MS;
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const check = () => {
        const el = finder();
        if (el) return resolve(el);
        if (Date.now() - start > maxWait) {
          return reject(new Error(`${label}が見つかりません（タイムアウト）`));
        }
        setTimeout(check, CONFIG.POLL_INTERVAL_MS);
      };
      check();
    });
  }

  /**
   * React管理下のinput要素にネイティブな値をセットする。
   * React内部のstate更新をトリガーするために、value setterを直接呼ぶ。
   */
  function setNativeValue(element, value) {
    const valueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype, 'value'
    ).set;
    valueSetter.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // ============================================================
  // 初期化
  // ============================================================
  function init() {
    console.log('[DigiKar Barcode] 拡張機能を初期化中...');
    createOverlay();
    initBarcodeDetection();
    installPostBodyCapture();

    console.log('[DigiKar Barcode] 初期化完了 — バーコードスキャンを待機中');
    console.log(`[DigiKar Barcode] モード: ${CONFIG.MODE}, 自動登録: ${CONFIG.AUTO_SUBMIT}`);
  }

  // ページ読み込み完了後に初期化
  if (document.readyState === 'complete') {
    init();
  } else {
    window.addEventListener('load', init);
  }
})();
