# デジカル バーコード受付 — Cowork引き継ぎ資料

## プロジェクト概要

エムスリーデジカル（`https://digikar.jp`）の受付画面で、**バーコードリーダーで患者IDをスキャンするだけで受付が完了する**Chrome拡張機能を作る。

現状の受付フロー（手動5ステップ）:
1. 虫眼鏡アイコンをクリック
2. 患者番号を入力
3. 検索結果から「受付」ボタンをクリック
4. 受付登録ダイアログで内容確認
5. 「登録」ボタンをクリック

→ バーコード1回のスキャンで1〜5を全自動化する。

---

## 完了済み作業

### 1. API構造の調査（完了）

デジカルは公開APIドキュメントを持たない。Chrome DevToolsとネットワーク監視で内部APIを特定した。

**認証方式**: Cookie-based session（`digikar.jp` ドメイン上ならfetchで自動付与）

**特定済みエンドポイント一覧**:

| メソッド | エンドポイント | 用途 |
|---------|--------------|------|
| GET | `/public_api/current_medical_institution/patients?keyword={ID}&limit=100` | 患者検索 |
| GET | `/public_api/patients/{id}` | 患者詳細 |
| GET | `/public_api/patients/{id}/health_insurances/{YYYYMMDD}?target_date={YYYYMMDD}` | 保険情報 |
| GET | `/public_api/patients/{id}/latest_patient_visit` | 直近受付 |
| GET | `/public_api/patients/{id}/other_medical_care_systems/{YYYYMMDD}` | 他医療制度 |
| GET | `/public_api/patient_id/{id}/public_expenses_patient_burdens/{YYYYMMDD}` | 公費負担 |
| GET | `/public_api/patients/{id}/inpatient_periods` | 入院期間 |
| GET | `/public_api/patients/{id}/limit_certificate_related_approval` | 限度額認定 |
| GET | `/public_api/current_medical_institution/reception_list?show_reservations=true&yyyymmdd={YYYYMMDD}` | 受付一覧 |
| GET | `/public_api/current_medical_institution/orca_doctors?yyyymmdd={YYYYMMDD}` | 担当医一覧 |
| GET | `/public_api/current_medical_institution/specialties?yyyymmdd={YYYYMMDD}` | 診療科一覧 |
| POST | `/public_api/patient_visits` | **★ 受付登録（本体）** |
| POST | `/public_api/polling_tasks` | ポーリング |
| POST | `/public_api/jwt` | JWTトークン取得 |
| GET | `/public_api/login_user/auxiliary` | ログインユーザー情報 |

### 2. 患者データ構造（確認済み）

`GET /public_api/current_medical_institution/patients?keyword=9999990&limit=100` のレスポンス:

```json
{
  "patients": [
    {
      "id": <internal-id>,                    // ★ 内部ID（APIで使う）
      "name": "テスト　患者",
      "kana_name": "テスト　カンジャ",
      "birthday": "2011-01-01",
      "age": 15,
      "age_label": "15歳3ヶ月",
      "comment": "",
      "orca_patient_id": "9999990",    // ★ 患者番号（バーコードに印刷する値）
      "last_confirmed_on": "2026-04-13",
      "gender": { "code": 1, "label": "男性" },
      "health_insurances": []
    }
  ],
  "hits_total": 1
}
```

**重要**: `orca_patient_id`（文字列）がバーコードの値、`id`（数値）がAPI内部IDで別物。

### 3. 受付登録ダイアログのフィールド構造（確認済み）

「受付」ボタン押下後に表示されるダイアログの入力フィールド:

| ラベル | DOM要素 | 値の例 | 推定POSTキー |
|--------|---------|--------|-------------|
| 受付日 | 表示のみ | `2026/04/13` | `visited_on` or `yyyymmdd` |
| 患者名 | 表示のみ | `API テスト` | — |
| 担当医 | textbox (placeholder="〇〇 太郎") | `〇〇 太郎` | `doctor_name` / `orca_doctor_id` |
| 診療科 | combobox | value=`131` (内科) | `specialty_id` |
| 医療保険 | combobox | value=`noInsurance` or 保険ID | `health_insurance_id` |
| 公費1〜3 | combobox + number | value=`noExpense`, 金額=`0` | `public_expense_ids[]`, `amounts[]` |
| 労災・自賠責 | combobox | value=`noInsurance` | — |
| 保険証確認 | checkbox | unchecked | `insurance_confirmed` |
| カルテ1号用紙印刷 | checkbox | checked/unchecked | — |
| 受付票印刷 | checkbox | checked/unchecked | — |

### 4. Chrome拡張のプロトタイプ（作成済み）

ファイル一式は以下の場所に作成済み。ただし **POSTボディが未確定のため、DOM自動操作モード（Mode A）のみ動作可能**。

---

## 完了済み追加作業（2026-04-13 Cowork実施）

### タスク1: ✅ `POST /public_api/patient_visits` のリクエストボディ捕捉

JSON.stringifyフックにより実機キャプチャ完了。詳細は `DIGIKAR-API.md` の C-1 セクションに記載済み。

### タスク2: ✅ Chrome拡張のMode B（API直接呼び出し）実装

`content.js` の `registerViaAPI()` 関数を捕捉したPOSTボディ構造に基づいて実装完了。
デフォルトモードを `'api'` に変更済み。XSRF-TOKEN対応も追加。

---

## 未完了作業

### タスク3: Chrome拡張のテスト・動作確認

1. `chrome://extensions` → デベロッパーモードON → 「パッケージ化されていない拡張機能を読み込む」でインストール
2. デジカル受付画面を開く
3. テスト患者番号（例: `9999991`）をキーボードで高速入力 + Enter（バーコードリーダーの模擬）
4. 受付が自動的に完了するか確認
5. 実際のバーコードリーダーでも動作確認

### タスク4（任意）: 追加改善

- エラーハンドリングの強化（ネットワークエラー、セッション切れ）
- 音声フィードバック（受付成功時のビープ音）
- 受付済み患者の二重受付防止チェック
- CONFIG設定をChrome拡張のoptions pageで変更可能にする

---

## Chrome拡張ファイル一式

### manifest.json

```json
{
  "manifest_version": 3,
  "name": "デジカル バーコード受付",
  "version": "1.0.0",
  "description": "バーコードリーダーで患者IDを読み取り、デジカルの受付を自動化します",
  "permissions": ["activeTab"],
  "content_scripts": [
    {
      "matches": ["https://digikar.jp/reception/*"],
      "js": ["content.js"],
      "css": ["overlay.css"],
      "run_at": "document_idle"
    }
  ],
  "icons": {
    "48": "icon48.png",
    "128": "icon128.png"
  }
}
```

### content.js（核心ロジック）

```javascript
/**
 * デジカル バーコード受付 Chrome Extension
 * 
 * 動作モード:
 *   Mode A (DOM): UIクリック自動化（デフォルト、POST body不要）
 *   Mode B (API): patient_visits APIを直接叩く（高速、要POST bodyテンプレート）
 */

(function () {
  'use strict';

  const CONFIG = {
    BARCODE_MAX_INTER_KEY_MS: 80,   // キー間の最大間隔(ms)
    BARCODE_MIN_LENGTH: 4,          // バーコードの最小文字数
    BARCODE_TIMEOUT_MS: 150,        // バッファリセットまでの待機(ms)
    POLL_INTERVAL_MS: 100,
    POLL_MAX_WAIT_MS: 5000,
    PATIENT_SEARCH_URL: '/public_api/current_medical_institution/patients',
    PATIENT_VISITS_URL: '/public_api/patient_visits',
    MODE: 'dom',       // 'dom' or 'api'
    AUTO_SUBMIT: true,  // 登録ボタンを自動クリックするか
  };

  // === UI オーバーレイ ===
  function createOverlay() {
    const overlay = document.createElement('div');
    overlay.id = 'digikar-barcode-overlay';
    overlay.innerHTML = '<div id="digikar-barcode-status" class="idle">🔍 バーコード待機中</div>';
    document.body.appendChild(overlay);

    const buffer = document.createElement('div');
    buffer.id = 'digikar-barcode-buffer';
    document.body.appendChild(buffer);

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

  // === バーコードリーダー入力検知 ===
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

    if (e.key === 'Enter' && barcodeBuffer.length >= CONFIG.BARCODE_MIN_LENGTH) {
      e.preventDefault();
      e.stopPropagation();
      const scannedValue = barcodeBuffer;
      resetBuffer();
      hideBuffer();
      processBarcode(scannedValue);
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (barcodeBuffer.length > 0 && timeSinceLastKey > CONFIG.BARCODE_MAX_INTER_KEY_MS) {
        resetBuffer();
      }
      barcodeBuffer += e.key;
      lastKeyTime = now;

      if (barcodeBuffer.length >= 2 && timeSinceLastKey < CONFIG.BARCODE_MAX_INTER_KEY_MS) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (barcodeBuffer.length >= 2) showBuffer(barcodeBuffer);

      clearTimeout(bufferTimeoutId);
      bufferTimeoutId = setTimeout(() => { resetBuffer(); hideBuffer(); }, CONFIG.BARCODE_TIMEOUT_MS);
    }
  }

  function resetBuffer() {
    barcodeBuffer = '';
    lastKeyTime = 0;
    clearTimeout(bufferTimeoutId);
  }

  // === バーコード処理メイン ===
  async function processBarcode(patientNumber) {
    if (isProcessing) return;
    isProcessing = true;
    showStatus('scanning', `🔍 検索中: ${patientNumber}`);

    try {
      const patient = await searchPatient(patientNumber);
      if (!patient) {
        showStatus('error', `❌ 患者が見つかりません: ${patientNumber}`);
        setTimeout(() => hideStatus(), 4000);
        isProcessing = false;
        return;
      }
      showStatus('processing', `📋 受付中: ${patient.kana_name || patient.name}`);

      if (CONFIG.MODE === 'api') {
        await registerViaAPI(patient);
      } else {
        await registerViaDOM(patientNumber, patient);
      }
      showStatus('success', `✅ 受付完了: ${patient.kana_name || patient.name}`);
      setTimeout(() => hideStatus(), 4000);
    } catch (err) {
      showStatus('error', `❌ エラー: ${err.message}`);
      setTimeout(() => hideStatus(), 5000);
    } finally {
      isProcessing = false;
    }
  }

  // === 患者検索API ===
  async function searchPatient(keyword) {
    const url = `${CONFIG.PATIENT_SEARCH_URL}?keyword=${encodeURIComponent(keyword)}&limit=10`;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`患者検索失敗: ${res.status}`);
    const data = await res.json();
    if (!data.patients || data.patients.length === 0) return null;
    return data.patients.find(p => p.orca_patient_id === keyword) || data.patients[0];
  }

  // === Mode A: DOM自動操作 ===
  async function registerViaDOM(patientNumber, patient) {
    // 既存ダイアログを閉じる
    const existingDialog = document.querySelector('[role="dialog"] h2, dialog h2');
    if (existingDialog) {
      const closeBtn = existingDialog.parentElement.querySelector('button');
      if (closeBtn && !closeBtn.textContent.trim()) {
        closeBtn.click();
        await wait(300);
      }
    }

    // 検索ボタンクリック
    const searchBtn = findSearchButton();
    if (!searchBtn) throw new Error('検索ボタンが見つかりません');
    searchBtn.click();

    // 検索入力欄を待つ
    const searchInput = await waitForElement(
      () => document.querySelector('[role="dialog"] input[placeholder*="患者番号"], dialog input[placeholder*="患者番号"]'),
      '検索入力欄'
    );

    // 患者番号入力（React対応）
    setNativeValue(searchInput, patientNumber);
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(800);

    // 受付ボタンクリック
    const receptionBtn = await waitForElement(() => findReceptionButton(patientNumber), '受付ボタン');
    receptionBtn.click();

    // 受付登録ダイアログを待つ
    const registerDialog = await waitForElement(() => {
      const dialogs = document.querySelectorAll('[role="dialog"], dialog');
      for (const d of dialogs) {
        const heading = d.querySelector('h2, h3, [role="heading"]');
        if (heading && heading.textContent.includes('受付登録')) return d;
      }
      return null;
    }, '受付登録ダイアログ');

    // 登録ボタンクリック
    if (CONFIG.AUTO_SUBMIT) {
      await wait(500);
      const submitBtn = await waitForElement(() => {
        const buttons = registerDialog.querySelectorAll('button');
        for (const btn of buttons) {
          if (btn.textContent.trim() === '登録') return btn;
        }
        return null;
      }, '登録ボタン');
      submitBtn.click();
      await wait(1000);
    }
  }

  function findSearchButton() {
    const headerButtons = document.querySelectorAll('nav button, header button, [role="banner"] button');
    for (const btn of headerButtons) {
      const path = btn.querySelector('svg path');
      if (!path) continue;
      const d = path.getAttribute('d') || '';
      if (d.includes('6.383') || d.includes('M15.357')) return btn;
    }
    return headerButtons[4] || null;
  }

  function findReceptionButton(patientNumber) {
    const dialog = document.querySelector('[role="dialog"], dialog');
    if (!dialog) return null;
    for (const el of dialog.querySelectorAll('*')) {
      if (el.children.length > 0 || el.textContent.trim() !== patientNumber) continue;
      let row = el.closest('tr') || el.parentElement?.parentElement?.parentElement || el.parentElement?.parentElement;
      if (!row) continue;
      for (const btn of row.querySelectorAll('button')) {
        if (btn.textContent.trim() === '受付') return btn;
      }
    }
    return null;
  }

  // === Mode B: API直接（★ POSTボディ確定後に完成させる） ===
  async function registerViaAPI(patient) {
    const template = localStorage.getItem('digikar_barcode_visit_template');
    if (!template) throw new Error('APIモード未設定: DOMモードで1回受付してテンプレートを学習してください');

    const body = JSON.parse(template);
    body.patient_id = patient.id;
    const today = new Date();
    const yyyymmdd = `${today.getFullYear()}${String(today.getMonth()+1).padStart(2,'0')}${String(today.getDate()).padStart(2,'0')}`;
    if (body.visited_on) body.visited_on = yyyymmdd;
    if (body.yyyymmdd) body.yyyymmdd = yyyymmdd;

    const res = await fetch(CONFIG.PATIENT_VISITS_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`受付API失敗: ${res.status}`);
    window.location.reload();
  }

  // === POSTボディ自動学習（fetch intercept） ===
  function installPostBodyCapture() {
    const origFetch = window.fetch;
    window.fetch = function(input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      const method = (init?.method || '').toUpperCase();
      if (method === 'POST' && url.includes('patient_visits')) {
        try {
          if (typeof init?.body === 'string') {
            localStorage.setItem('digikar_barcode_visit_template', init.body);
            console.log('[DigiKar Barcode] POSTテンプレート学習完了');
          }
        } catch (e) {}
      }
      return origFetch.call(this, input, init);
    };
  }

  // === ユーティリティ ===
  function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

  function waitForElement(finder, label, maxWait) {
    maxWait = maxWait || CONFIG.POLL_MAX_WAIT_MS;
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const check = () => {
        const el = finder();
        if (el) return resolve(el);
        if (Date.now() - start > maxWait) return reject(new Error(`${label}タイムアウト`));
        setTimeout(check, CONFIG.POLL_INTERVAL_MS);
      };
      check();
    });
  }

  function setNativeValue(element, value) {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // === 初期化 ===
  function init() {
    createOverlay();
    initBarcodeDetection();
    installPostBodyCapture();
    console.log('[DigiKar Barcode] 初期化完了');
  }

  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init);
})();
```

### overlay.css

```css
#digikar-barcode-overlay {
  position: fixed;
  top: 12px;
  right: 12px;
  z-index: 99999;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  pointer-events: none;
}

#digikar-barcode-status {
  padding: 10px 16px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  opacity: 0;
  transform: translateY(-10px);
  transition: opacity 0.25s ease, transform 0.25s ease;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
  white-space: nowrap;
  pointer-events: auto;
}

#digikar-barcode-status.visible { opacity: 1; transform: translateY(0); }
#digikar-barcode-status.idle { background: #334155; }
#digikar-barcode-status.scanning { background: #2563eb; }
#digikar-barcode-status.success { background: #16a34a; }
#digikar-barcode-status.error { background: #dc2626; }
#digikar-barcode-status.processing { background: #d97706; }

#digikar-barcode-buffer {
  position: fixed;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 99999;
  background: rgba(0,0,0,0.85);
  color: #fff;
  padding: 12px 24px;
  border-radius: 10px;
  font-size: 28px;
  font-family: 'SF Mono', 'Consolas', monospace;
  letter-spacing: 3px;
  opacity: 0;
  transition: opacity 0.15s ease;
  pointer-events: none;
  box-shadow: 0 6px 24px rgba(0,0,0,0.3);
}

#digikar-barcode-buffer.visible { opacity: 1; }
```

---

## デジカルUI構造メモ（DOM操作に必要な知識）

### ページURL構造
- 受付画面: `https://digikar.jp/reception/{YYYYMMDD}`
- カルテ画面: `https://digikar.jp/karte/patients/{patient_id}/{YYYYMMDD}?visitId={visit_id}`

### フロントエンド技術スタック
- **フレームワーク**: React（emotion CSS-in-JS使用、`css-` プレフィックスのクラス名）
- **ルーティング**: SPA、JSファイルは `/reception_karte/` 配下
- **主要JSファイル**:
  - `index-BuG3lhKf.js` — エントリーポイント
  - `ReceptionPage-Bt_MARUG.js` — 受付画面ロジック（104KB、minified）
  - `ReceptionBase-C6Ppdzan.js` — 受付基盤コンポーネント
- **エラー監視**: Sentry (`sentry.io`)
- **通知**: ポーリング方式（`/agent/dsps/channel/` 経由のlong polling）

### ヘッダーボタン配置（左→右、banner内）
| index | アイコン | 機能 |
|-------|---------|------|
| 0 | 💬 吹き出し | 通知/お知らせ |
| 1 | 📋 書類 | カルテ関連 |
| 2 | Rx | 処方関連 |
| 3 | 🔄 更新 | リフレッシュ |
| **4** | **🔍 虫眼鏡** | **★ 患者検索（これをクリックする）** |
| 5 | 🩺 聴診器 | 医師関連 |
| 6 | 🔔 ベル+数字 | 通知バッジ |

虫眼鏡のSVG path: `d` 属性の先頭が `M15.357 6.33a6.383`

### 検索ダイアログ構造
- `<dialog>` or `<div role="dialog">`
- `<h2>` = 「患者検索」
- `<input placeholder="患者番号、フリガナ、名前、生年月日...">` = 検索欄
- テーブル行: 患者番号 | フリガナ | 名前 | 生年月日 | 最終受付日 | [表示] [受付] [予約]

### 受付登録ダイアログ構造
- `<h2>` = 「受付登録」
- 最下部の `<button>登録</button>` が確定ボタン

---

## テスト用患者データ

| orca_patient_id | 内部id | 名前 | 用途 |
|----------------|--------|------|------|
| 9999990 | <internal-id> | テスト 患者 | 基本テスト |
| 9999991 | <internal-id> | テスト 内科 | 受付テスト |
| 9999992 | <internal-id> | API テスト | API検証用 |
| 9999993 | <internal-id> | API2 テスト2 | API検証用 |
| 9999994 | <internal-id> | API直接 テスト | API直接モード検証用 |

---

## 技術的注意点

1. **React管理下のinput**: `element.value = 'xxx'` だけではReactのstateが更新されない。`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set` を使って内部setterを呼び、`input` イベントをdispatchする必要がある。

2. **バーコードリーダーの検知**: HIDキーボードとして動作し、50ms未満の間隔で文字列 + Enterを送信する。通常のタイピング（100ms以上）と区別するために `BARCODE_MAX_INTER_KEY_MS: 80` をしきい値にしている。

3. **CSRF**: デジカルのPOSTリクエストにCSRFトークンが必要かどうかは未確認。POSTボディ捕捉時に `X-CSRF-Token` ヘッダーやbody内の `authenticity_token` の有無を確認すること。

4. **セッション切れ**: 長時間放置するとセッションが切れる。APIが401を返した場合のリダイレクト処理が必要。

5. **デジカルのUI更新**: SVGパス値でボタンを特定しているため、アイコンが変更されると壊れる。フォールバックとしてボタンの位置インデックス（4番目）も使用している。
