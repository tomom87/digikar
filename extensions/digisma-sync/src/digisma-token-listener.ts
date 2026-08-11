/**
 * デジスマSPA(console.digikar-smart.jp) 用 リクエスト横取り content_script
 *
 * manifest.json で
 *   - matches: *.digikar-smart.jp/*
 *   - run_at: document_start
 *   - world: MAIN
 * として読ませる前提。SPAコードより先に XHR/fetch をフックして、
 * `api.console.digikar-smart.jp` へ実際に投げられた **完全なヘッダセット** を
 * 横取りし、window.__digismaLiveToken / __digismaLiveHeaders に最新のものを残す。
 *
 * popup 側の runDigismaScript は、まずこのキャッシュを読みに行く。
 * Authorization 以外に必要なヘッダ(x-*系など) がある場合でも、SPAが投げていたものを
 * そのまま再送できるようにする。
 */
(() => {
  type HeaderPair = [string, string];

  type DigismaLiveCapture = {
    token: string; // "Bearer eyJ..." 形式（便宜上コピー）
    headers: HeaderPair[]; // SPA が送っていた全ヘッダ（hop-by-hop を除外済み）
    capturedAt: number; // Date.now()
    source: 'xhr' | 'fetch';
    url: string; // どの URL から拾ったか
    method: string; // GET/POST 等
  };

  const w = window as unknown as {
    __digismaLiveToken?: DigismaLiveCapture;
    __digismaLiveHeaders?: DigismaLiveCapture;
    __digismaHookInstalled?: boolean;
  };

  if (w.__digismaHookInstalled) return;
  w.__digismaHookInstalled = true;

  const API_HOST_RE = /^https?:\/\/api\.console\.digikar-smart\.jp\//i;
  const API_PATH_RE = /\/v1\/institution\//;

  // ブラウザが自動付与する／書き換えを禁止しているヘッダは取り除く
  // https://fetch.spec.whatwg.org/#forbidden-header-name
  const FORBIDDEN = new Set([
    'accept-charset',
    'accept-encoding',
    'access-control-request-headers',
    'access-control-request-method',
    'connection',
    'content-length',
    'cookie',
    'cookie2',
    'date',
    'dnt',
    'expect',
    'host',
    'keep-alive',
    'origin',
    'referer',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'user-agent',
    'via',
    'sec-fetch-mode',
    'sec-fetch-site',
    'sec-fetch-dest',
    'sec-ch-ua',
    'sec-ch-ua-mobile',
    'sec-ch-ua-platform',
  ]);

  const matchUrl = (u: string | undefined | null): boolean => {
    if (!u) return false;
    return API_HOST_RE.test(u) || API_PATH_RE.test(u);
  };

  const sanitizeHeaders = (pairs: HeaderPair[]): HeaderPair[] => {
    return pairs.filter(([n]) => !FORBIDDEN.has(String(n).toLowerCase()));
  };

  const stash = (
    headerPairs: HeaderPair[],
    source: 'xhr' | 'fetch',
    url: string,
    method: string,
  ) => {
    const auth = headerPairs.find(([n]) => n.toLowerCase() === 'authorization');
    if (!auth) return; // Authorization がないものはトークン回収用途で無価値
    if (!/^Bearer /.test(auth[1])) return;
    const capture: DigismaLiveCapture = {
      token: auth[1],
      headers: sanitizeHeaders(headerPairs),
      capturedAt: Date.now(),
      source,
      url,
      method,
    };
    w.__digismaLiveToken = capture;
    w.__digismaLiveHeaders = capture;
  };

  // --- XMLHttpRequest フック
  try {
    const xhrOpen = XMLHttpRequest.prototype.open;
    const xhrSet = XMLHttpRequest.prototype.setRequestHeader;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (XMLHttpRequest.prototype as any).open = function (
      this: any,
      method: string,
      url: string,
    ) {
      try {
        this.__digismaUrl = String(url);
        this.__digismaMethod = String(method || 'GET').toUpperCase();
        this.__digismaHeaders = [] as HeaderPair[];
      } catch {
        /* noop */
      }
      // eslint-disable-next-line prefer-rest-params
      return (xhrOpen as unknown as (...a: unknown[]) => unknown).apply(
        this,
        arguments as unknown as unknown[],
      );
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    XMLHttpRequest.prototype.setRequestHeader = function (
      this: any,
      name: string,
      value: string,
    ) {
      try {
        if (Array.isArray(this.__digismaHeaders)) {
          (this.__digismaHeaders as HeaderPair[]).push([String(name), String(value)]);
        }
      } catch {
        /* noop */
      }
      return xhrSet.apply(this, [name, value] as never);
    };

    // send() のタイミングで確定したヘッダ一式を stash する
    const xhrSend = XMLHttpRequest.prototype.send;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    XMLHttpRequest.prototype.send = function (this: any) {
      try {
        const u: string = this.__digismaUrl || '';
        if (matchUrl(u) && Array.isArray(this.__digismaHeaders)) {
          stash(
            this.__digismaHeaders as HeaderPair[],
            'xhr',
            u,
            String(this.__digismaMethod || 'GET'),
          );
        }
      } catch {
        /* noop */
      }
      // eslint-disable-next-line prefer-rest-params
      return xhrSend.apply(this, arguments as unknown as never);
    };
  } catch {
    /* XHR not available? */
  }

  // --- window.fetch フック
  try {
    const origFetch = window.fetch;

    const collectFromHeaders = (h: HeadersInit | undefined): HeaderPair[] => {
      const out: HeaderPair[] = [];
      if (!h) return out;
      if (h instanceof Headers) {
        h.forEach((v, k) => out.push([k, v]));
      } else if (Array.isArray(h)) {
        for (const p of h as [string, string][]) out.push([String(p[0]), String(p[1])]);
      } else {
        for (const k of Object.keys(h as Record<string, string>)) {
          out.push([k, (h as Record<string, string>)[k]]);
        }
      }
      return out;
    };

    const collectFromRequest = (r: Request): HeaderPair[] => {
      const out: HeaderPair[] = [];
      r.headers.forEach((v, k) => out.push([k, v]));
      return out;
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      try {
        const urlStr =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : (input as Request).url;

        if (matchUrl(urlStr)) {
          const collected: HeaderPair[] = [];
          // Request 由来のヘッダ
          if (input instanceof Request) {
            for (const p of collectFromRequest(input)) collected.push(p);
          }
          // init.headers 由来のヘッダ（上書き優先）
          for (const p of collectFromHeaders(init?.headers)) {
            const idx = collected.findIndex(([n]) => n.toLowerCase() === p[0].toLowerCase());
            if (idx >= 0) collected[idx] = p;
            else collected.push(p);
          }
          const method =
            (init?.method ||
              (input instanceof Request ? input.method : 'GET') ||
              'GET').toUpperCase();
          stash(collected, 'fetch', urlStr || '', method);
        }
      } catch {
        /* noop */
      }
      // eslint-disable-next-line prefer-rest-params
      return origFetch.apply(this, arguments as unknown as [RequestInfo | URL, RequestInit?]);
    };
  } catch {
    /* fetch not available? */
  }
})();
