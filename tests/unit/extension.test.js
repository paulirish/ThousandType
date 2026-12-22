const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');

const EXTENSION_SRC_DIR = path.resolve(__dirname, '../../extension/src');
const SUB5_FONT_PATH = path.resolve(__dirname, '../../tests/fonts/sub5.ttf');

const MANAGED_GLOBALS = [
  'indexedDB',
  'window',
  'document',
  'chrome',
  'self',
  'fetch',
  'FontFace',
  'CSSStyleSheet',
  'MutationObserver',
  'Node',
  'URL'
];

function clearExtensionRequireCache() {
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(EXTENSION_SRC_DIR + path.sep)) {
      delete require.cache[key];
    }
  }
}

function setupGlobalGuard(t) {
  const saved = {};
  for (const key of MANAGED_GLOBALS) {
    saved[key] = {
      existed: Object.prototype.hasOwnProperty.call(globalThis, key),
      desc: Object.getOwnPropertyDescriptor(globalThis, key)
    };
  }
  const origConsoleLog = console.log;
  const origConsoleError = console.error;
  const origConsoleWarn = console.warn;
  const origUrlCtor = globalThis.URL;
  const origCreateObjectURLDesc = Object.getOwnPropertyDescriptor(origUrlCtor, 'createObjectURL');

  t.after(() => {
    clearExtensionRequireCache();
    console.log = origConsoleLog;
    console.error = origConsoleError;
    console.warn = origConsoleWarn;

    if (origCreateObjectURLDesc) {
      Object.defineProperty(origUrlCtor, 'createObjectURL', origCreateObjectURLDesc);
    } else {
      delete origUrlCtor.createObjectURL;
    }

    for (const key of MANAGED_GLOBALS) {
      if (saved[key].existed && saved[key].desc) {
        Object.defineProperty(globalThis, key, saved[key].desc);
      } else {
        delete globalThis[key];
      }
    }
  });
}

function createFakeIndexedDB(options = {}) {
  const stores = new Map();
  const state = {
    failOpen: Boolean(options.failOpen),
    failGet: Boolean(options.failGet),
    failPut: Boolean(options.failPut),
    failCount: Boolean(options.failCount),
    failGetAll: Boolean(options.failGetAll),
    openCount: 0,
    stores
  };

  function makeRequest(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => executor(req));
    return req;
  }

  function makeObjectStore(storeName) {
    const map = stores.get(storeName);
    return {
      get(key) {
        return makeRequest((req) => {
          if (state.failGet) {
            req.error = new Error('IDB get error');
            req.onerror?.({ target: req });
            return;
          }
          req.result = map.get(key);
          req.onsuccess?.({ target: req });
        });
      },
      put(value) {
        return makeRequest((req) => {
          if (state.failPut) {
            req.error = new Error('IDB put error');
            req.onerror?.({ target: req });
            return;
          }
          map.set(value.url, value);
          req.result = value.url;
          req.onsuccess?.({ target: req });
        });
      },
      count() {
        return makeRequest((req) => {
          if (state.failCount) {
            req.error = new Error('IDB count error');
            req.onerror?.({ target: req });
            return;
          }
          req.result = map.size;
          req.onsuccess?.({ target: req });
        });
      },
      getAll() {
        return makeRequest((req) => {
          if (state.failGetAll) {
            req.error = new Error('IDB getAll error');
            req.onerror?.({ target: req });
            return;
          }
          req.result = Array.from(map.values());
          req.onsuccess?.({ target: req });
        });
      },
      delete(key) {
        return makeRequest((req) => {
          map.delete(key);
          req.onsuccess?.({ target: req });
        });
      }
    };
  }

  const fakeIndexedDB = {
    open() {
      state.openCount++;
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null
      };
      queueMicrotask(() => {
        if (state.failOpen) {
          req.error = new Error('IDB open error');
          req.onerror?.({ target: req });
          return;
        }
        const db = {
          objectStoreNames: {
            contains: (name) => stores.has(name)
          },
          createObjectStore: (name) => {
            if (!stores.has(name)) stores.set(name, new Map());
            return {};
          },
          transaction: () => ({
            objectStore: (name) => makeObjectStore(name)
          })
        };
        if (!stores.has('fonts')) {
          req.onupgradeneeded?.({ target: { result: db } });
        }
        req.result = db;
        req.onsuccess?.({ target: req });
      });
      return req;
    }
  };

  return { fakeIndexedDB, state };
}

function flushMicrotasks(turns = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) {
    p = p.then(() => new Promise(resolve => setImmediate(resolve)));
  }
  return p;
}

async function waitFor(predicate, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

function bufferToBase64(ab) {
  return Buffer.from(ab).toString('base64');
}

function base64ToArrayBuffer(b64) {
  const buf = Buffer.from(b64, 'base64');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

// ============================================================================
// 1. extension/src/boundaries.js
// ============================================================================
test('extension/src/boundaries.js', async (t) => {
  setupGlobalGuard(t);
  clearExtensionRequireCache();
  const {
    extractFontFaceRules,
    isAllowedStylesheetUrl,
    normalizeFontBuffer,
    makeFontCacheKey
  } = require('../../extension/src/boundaries.js');

  await t.test('stylesheet requests are limited to stylesheets attached to the document', () => {
    const documentLike = {
      baseURI: 'https://example.test/page/index.html',
      styleSheets: [
        { href: 'https://cdn.example.test/fonts.css' },
        { href: '/assets/local.css' },
        { href: 'http://insecure.example.test/fonts.css' },
        { href: 'http://[invalid-sheet-href' },
        { href: null }
      ]
    };

    assert.equal(isAllowedStylesheetUrl(documentLike, 'https://cdn.example.test/fonts.css'), true);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'https://example.test/assets/local.css'), true);
    assert.equal(isAllowedStylesheetUrl(documentLike, '/assets/local.css'), true);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'http://insecure.example.test/fonts.css'), true);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'https://private.example.test/secrets'), false);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'data:text/css,@font-face{}'), false);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'file:///etc/passwd'), false);
    assert.equal(isAllowedStylesheetUrl(documentLike, 'http://[malformed'), false);
    assert.equal(isAllowedStylesheetUrl({ baseURI: 'https://example.test/page' }, 'https://example.test/a.css'), false);
  });

  await t.test('privileged CSS responses expose only font-face rules and handle quotes, escapes, nested braces, and unclosed blocks', () => {
    const css = [
      ':root { --private-token: "do-not-return"; }',
      '@font-face { font-family: Example; src: url(example.woff2); }',
      '.account-name { background: url(/users/alice); }',
      `@font-face { font-family: "Quoted\\"}{'"; content: '}'; src: url('font.woff2'); nested: { a: 1; }; }`,
      'body { color: red; }',
      '@font-face { font-family: Unclosed; src: url(broken.woff2);'
    ].join('\n');

    const result = extractFontFaceRules(css);
    assert.match(result, /@font-face/);
    assert.match(result, /example\.woff2/);
    assert.match(result, /font\.woff2/);
    assert.match(result, /nested: \{ a: 1; \}/);
    assert.doesNotMatch(result, /private-token|account-name|alice|color: red|Unclosed/);
    assert.equal(extractFontFaceRules('body { margin: 0; }'), '');
  });

  await t.test('normalizeFontBuffer handles ArrayBuffer pass-through, ArrayBufferView subarrays, and non-buffers', () => {
    const raw = Uint8Array.from([10, 20, 30]).buffer;
    assert.equal(normalizeFontBuffer(raw), raw);

    const backing = Uint8Array.from([99, 99, 1, 2, 3, 4, 88]);
    const view = new Uint8Array(backing.buffer, 2, 4);
    assert.deepEqual([...new Uint8Array(normalizeFontBuffer(view))], [1, 2, 3, 4]);

    assert.throws(() => normalizeFontBuffer(null), TypeError);
    assert.throws(() => normalizeFontBuffer('not a buffer'), TypeError);
    assert.throws(() => normalizeFontBuffer({ byteLength: 4 }), TypeError);
  });

  await t.test('font cache keys are stable, option-specific, nested-order-independent, and versioned', () => {
    const url = 'https://cdn.example.test/font.woff2';
    const first = makeFontCacheKey(url, { space: 'calt', underscore: null });
    const reordered = makeFontCacheKey(url, { underscore: null, space: 'calt' });
    const different = makeFontCacheKey(url, { space: null, underscore: 'calt' });
    const defaultOpts = makeFontCacheKey(url);

    assert.equal(first, reordered);
    assert.notEqual(first, different);
    assert.match(first, /^v2:/);
    assert.equal(defaultOpts, 'v2:https://cdn.example.test/font.woff2:{}');

    const nestedA = makeFontCacheKey(url, {
      features: { b: 2, a: 1 },
      list: [{ z: 1, a: 2 }, 'x', null]
    });
    const nestedB = makeFontCacheKey(url, {
      list: [{ a: 2, z: 1 }, 'x', null],
      features: { a: 1, b: 2 }
    });
    assert.equal(nestedA, nestedB);
  });
});

// ============================================================================
// 2. extension/src/cache.js
// ============================================================================
test('extension/src/cache.js', async (t) => {
  setupGlobalGuard(t);
  clearExtensionRequireCache();
  console.error = () => {};

  const { fakeIndexedDB, state } = createFakeIndexedDB();
  globalThis.indexedDB = fakeIndexedDB;

  const { getCachedFont, cacheFont } = require('../../extension/src/cache.js');

  await t.test('cache miss returns null', async () => {
    const result = await getCachedFont('v2:https://example.test/missing.woff2:{}');
    assert.equal(result, null);
  });

  await t.test('cacheFont and getCachedFont round-trip buffer and update timestamp', async () => {
    const key = 'v2:https://example.test/font.woff2:{}';
    const buf = Uint8Array.from([1, 2, 3, 4]).buffer;

    await cacheFont(key, buf);
    const stored = state.stores.get('fonts').get(key);
    assert.ok(stored);
    stored.timestamp = 1000;

    const hit = await getCachedFont(key);
    assert.equal(hit, buf);
    await flushMicrotasks();
    assert.ok(state.stores.get('fonts').get(key).timestamp > 1000);
  });

  await t.test('inserting more than MAX_CACHE_ITEMS (50) evicts oldest 10% (5 entries)', async () => {
    state.stores.get('fonts').clear();
    const fontsMap = state.stores.get('fonts');
    for (let i = 0; i < 50; i++) {
      const url = `v2:https://example.test/f${i}.woff2:{}`;
      fontsMap.set(url, {
        url,
        patchedBuffer: new Uint8Array([i]).buffer,
        timestamp: 1000 + i
      });
    }

    const newestBuf = new Uint8Array([99]).buffer;
    await cacheFont('v2:https://example.test/f50.woff2:{}', newestBuf);
    await flushMicrotasks();

    // 50 - 5 evicted + 1 newly inserted = 46 entries remaining
    assert.equal(fontsMap.size, 46);
    for (let i = 0; i < 5; i++) {
      assert.equal(await getCachedFont(`v2:https://example.test/f${i}.woff2:{}`), null);
    }
    for (let i = 5; i < 50; i++) {
      const val = await getCachedFont(`v2:https://example.test/f${i}.woff2:{}`);
      assert.ok(val instanceof ArrayBuffer);
    }
    assert.equal(await getCachedFont('v2:https://example.test/f50.woff2:{}'), newestBuf);
    await flushMicrotasks();
  });

  await t.test('handles indexedDB.open and request errors cleanly', async () => {
    state.failOpen = true;
    assert.equal(await getCachedFont('v2:err:{}'), null);
    await assert.doesNotReject(() => cacheFont('v2:err:{}', new ArrayBuffer(4)));
    state.failOpen = false;

    state.failCount = true;
    await assert.doesNotReject(() => cacheFont('v2:err-count:{}', new ArrayBuffer(4)));
    state.failCount = false;

    // Trigger getAll error branch during purge (>= 50 items)
    const fontsMap = state.stores.get('fonts');
    while (fontsMap.size < 50) {
      const idx = fontsMap.size + 100;
      fontsMap.set(`pad-${idx}`, { url: `pad-${idx}`, patchedBuffer: new ArrayBuffer(1), timestamp: idx });
    }
    state.failGetAll = true;
    await assert.doesNotReject(() => cacheFont('v2:err-getall:{}', new ArrayBuffer(4)));
    state.failGetAll = false;

    state.failGet = true;
    assert.equal(await getCachedFont('v2:https://example.test/f10.woff2:{}'), null);
    state.failGet = false;

    state.failPut = true;
    await assert.doesNotReject(() => cacheFont('v2:err-put:{}', new ArrayBuffer(4)));
    state.failPut = false;
  });
});

// ============================================================================
// 3. extension/src/content.js
// ============================================================================
test('extension/src/content.js', async (t) => {
  setupGlobalGuard(t);
  clearExtensionRequireCache();
  console.log = () => {};

  const messageListeners = [];
  const postedMessages = [];
  const sentMessages = [];
  let nextSendHandler = null;

  const fakeWindow = {
    addEventListener(type, fn) {
      if (type === 'message') messageListeners.push(fn);
    },
    postMessage(msg, targetOrigin, transferables) {
      postedMessages.push({ msg, targetOrigin, transferables });
    }
  };

  globalThis.window = fakeWindow;
  globalThis.document = {
    baseURI: 'https://example.test/app',
    styleSheets: [{ href: 'https://cdn.example.test/fonts.css' }]
  };
  globalThis.chrome = {
    runtime: {
      lastError: null,
      sendMessage(payload, cb) {
        sentMessages.push(payload);
        if (nextSendHandler) nextSendHandler(payload, cb);
      }
    }
  };

  require('../../extension/src/content.js');
  assert.equal(messageListeners.length, 1);
  const onMessage = messageListeners[0];

  await t.test('ignores messages with wrong source, missing data, wrong data.source, or unknown type', () => {
    onMessage({ source: {}, data: { source: 'ThousandType-Inject', type: 'FETCH_CSS', id: '1' } });
    onMessage({ source: fakeWindow, data: null });
    onMessage({ source: fakeWindow, data: { source: 'Other', type: 'FETCH_CSS', id: '2' } });
    onMessage({ source: fakeWindow, data: { source: 'ThousandType-Inject', type: 'UNKNOWN', id: '3' } });

    assert.equal(sentMessages.length, 0);
    assert.equal(postedMessages.length, 0);
  });

  await t.test('blocks FETCH_CSS for unattached stylesheet URL without calling chrome.runtime.sendMessage', () => {
    postedMessages.length = 0;
    sentMessages.length = 0;

    onMessage({
      source: fakeWindow,
      data: {
        source: 'ThousandType-Inject',
        id: 'req-blocked',
        type: 'FETCH_CSS',
        url: 'https://evil.example.test/secret.css'
      }
    });

    assert.equal(sentMessages.length, 0);
    assert.equal(postedMessages.length, 1);
    assert.deepEqual(postedMessages[0].msg, {
      source: 'ThousandType-Content',
      id: 'req-blocked',
      success: false,
      error: 'Stylesheet URL is not attached to this document'
    });
  });

  await t.test('forwards allowed FETCH_CSS and relays cssText', () => {
    postedMessages.length = 0;
    sentMessages.length = 0;
    nextSendHandler = (_payload, cb) => cb({ success: true, cssText: '@font-face { font-family: A; }' });

    onMessage({
      source: fakeWindow,
      data: {
        source: 'ThousandType-Inject',
        id: 'req-css',
        type: 'FETCH_CSS',
        url: 'https://cdn.example.test/fonts.css'
      }
    });

    assert.equal(sentMessages.length, 1);
    assert.equal(postedMessages.length, 1);
    assert.deepEqual(postedMessages[0].msg, {
      source: 'ThousandType-Content',
      id: 'req-css',
      success: true,
      cssText: '@font-face { font-family: A; }'
    });
    assert.deepEqual(postedMessages[0].transferables, []);
  });

  await t.test('forwards PATCH_FONT encoding buffer to base64 and decoding base64PatchedBuffer into transferables', () => {
    postedMessages.length = 0;
    sentMessages.length = 0;

    // > 8192 bytes to cover multi-chunk loop in arrayBufferToBase64
    const inputBytes = new Uint8Array(9000);
    for (let i = 0; i < inputBytes.length; i++) inputBytes[i] = i & 0xff;
    const outputBytes = Uint8Array.from([5, 6, 7, 8]);

    nextSendHandler = (_payload, cb) => {
      cb({
        success: true,
        base64PatchedBuffer: bufferToBase64(outputBytes.buffer)
      });
    };

    onMessage({
      source: fakeWindow,
      data: {
        source: 'ThousandType-Inject',
        id: 'req-patch',
        type: 'PATCH_FONT',
        buffer: inputBytes.buffer
      }
    });

    assert.equal(sentMessages.length, 1);
    assert.equal('buffer' in sentMessages[0], false);
    assert.equal(sentMessages[0].base64Buffer, bufferToBase64(inputBytes.buffer));

    assert.equal(postedMessages.length, 1);
    const posted = postedMessages[0];
    assert.equal(posted.msg.source, 'ThousandType-Content');
    assert.equal(posted.msg.id, 'req-patch');
    assert.equal(posted.msg.success, true);
    assert.equal('base64PatchedBuffer' in posted.msg, false);
    assert.ok(posted.msg.patchedBuffer instanceof ArrayBuffer);
    assert.deepEqual([...new Uint8Array(posted.msg.patchedBuffer)], [5, 6, 7, 8]);
    assert.equal(posted.transferables.length, 1);
    assert.equal(posted.transferables[0], posted.msg.patchedBuffer);
  });

  await t.test('handles chrome.runtime.lastError, { success: false, error }, and undefined response', () => {
    postedMessages.length = 0;

    globalThis.chrome.runtime.lastError = { message: 'Extension context invalidated' };
    nextSendHandler = (_payload, cb) => cb({ success: true });
    onMessage({
      source: fakeWindow,
      data: { source: 'ThousandType-Inject', id: 'err-last', type: 'PATCH_FONT', url: 'https://cdn.example.test/a.woff2' }
    });
    globalThis.chrome.runtime.lastError = null;

    nextSendHandler = (_payload, cb) => cb({ success: false, error: 'Bad font' });
    onMessage({
      source: fakeWindow,
      data: { source: 'ThousandType-Inject', id: 'err-fail', type: 'PATCH_FONT', url: 'https://cdn.example.test/b.woff2' }
    });

    nextSendHandler = (_payload, cb) => cb(undefined);
    onMessage({
      source: fakeWindow,
      data: { source: 'ThousandType-Inject', id: 'err-undef', type: 'PATCH_FONT', url: 'https://cdn.example.test/c.woff2' }
    });

    assert.deepEqual(
      postedMessages.map(p => p.msg),
      [
        { source: 'ThousandType-Content', id: 'err-last', success: false, error: 'Extension context invalidated' },
        { source: 'ThousandType-Content', id: 'err-fail', success: false, error: 'Bad font' },
        { source: 'ThousandType-Content', id: 'err-undef', success: false, error: 'Unknown background error' }
      ]
    );
  });
});

// ============================================================================
// 4. extension/src/background.js
// ============================================================================
test('extension/src/background.js', async (t) => {
  setupGlobalGuard(t);
  clearExtensionRequireCache();
  console.log = () => {};
  console.error = () => {};

  const { fakeIndexedDB } = createFakeIndexedDB();
  globalThis.indexedDB = fakeIndexedDB;

  const selfListeners = {};
  const fakeSelf = {
    addEventListener(type, fn) {
      selfListeners[type] = fn;
    }
  };
  globalThis.self = fakeSelf;

  const messageListeners = [];
  globalThis.chrome = {
    runtime: {
      onMessage: {
        addListener(fn) {
          messageListeners.push(fn);
        }
      }
    }
  };

  const sub5NodeBuf = fs.readFileSync(SUB5_FONT_PATH);
  const sub5ArrayBuf = sub5NodeBuf.buffer.slice(sub5NodeBuf.byteOffset, sub5NodeBuf.byteOffset + sub5NodeBuf.byteLength);

  const fetchCalls = [];
  let fetchResponder = async () => ({ ok: false, status: 404 });

  globalThis.fetch = async (url) => {
    if (typeof url === 'string' && url.startsWith('data:application/octet-stream;base64,')) {
      return { ok: true, status: 200 };
    }
    fetchCalls.push(url);
    return fetchResponder(url);
  };

  require('../../extension/src/background.js');

  assert.equal(messageListeners.length, 1);
  const onMessage = messageListeners[0];

  function dispatchMessage(msg) {
    return new Promise((resolve) => {
      let ret;
      const sendResponse = (resp) => resolve({ ret, resp });
      ret = onMessage(msg, {}, sendResponse);
      if (ret !== true) {
        // Synchronous handler (or ignored)
        queueMicrotask(() => resolve({ ret, resp: undefined }));
      }
    });
  }

  await t.test('ignores falsy messages and invokes self global error listeners', () => {
    const ret = onMessage(null, {}, () => {});
    assert.equal(ret, undefined);

    selfListeners.error({ message: 'synthetic error' });
    selfListeners.unhandledrejection({ reason: 'synthetic rejection' });
    assert.ok(fakeSelf.swLogs.some(l => l.text.includes('SW Global Error:')));
    assert.ok(fakeSelf.swLogs.some(l => l.text.includes('SW Unhandled Rejection:')));
  });

  await t.test('PATCH_FONT with base64Buffer patches sub5.ttf and appends TT suffix', async () => {
    const { ret, resp } = await dispatchMessage({
      type: 'PATCH_FONT',
      base64Buffer: bufferToBase64(sub5ArrayBuf)
    });

    assert.equal(ret, true);
    assert.equal(resp.success, true);
    assert.equal(typeof resp.base64PatchedBuffer, 'string');

    const patchedAb = base64ToArrayBuffer(resp.base64PatchedBuffer);
    const parsed = opentype.parse(patchedAb);
    assert.ok(parsed.names.windows.fontFamily.en.endsWith('TT'));
  });

  await t.test('PATCH_FONT with url fetches+patches+caches on miss and serves from cache on hit', async () => {
    fetchCalls.length = 0;
    const fontUrl = 'https://cdn.example.test/sub5.ttf?delay=1';
    fetchResponder = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => sub5ArrayBuf.slice(0)
    });

    const first = await dispatchMessage({ type: 'PATCH_FONT', url: fontUrl });
    assert.equal(first.resp.success, true);
    assert.equal(fetchCalls.length, 1);

    const second = await dispatchMessage({ type: 'PATCH_FONT', url: fontUrl });
    assert.equal(second.resp.success, true);
    assert.equal(fetchCalls.length, 1, 'second request should hit IndexedDB cache without fetching');
    assert.equal(second.resp.base64PatchedBuffer, first.resp.base64PatchedBuffer);
  });

  await t.test('PATCH_FONT missing both url and buffer returns error', async () => {
    const { ret, resp } = await dispatchMessage({ type: 'PATCH_FONT' });
    assert.equal(ret, true);
    assert.equal(resp.success, false);
    assert.match(resp.error, /Both url and buffer are missing/);
  });

  await t.test('PATCH_FONT handles HTTP 404', async () => {
    fetchResponder = async () => ({ ok: false, status: 404 });
    const { ret, resp } = await dispatchMessage({
      type: 'PATCH_FONT',
      url: 'https://cdn.example.test/missing.ttf'
    });
    assert.equal(ret, true);
    assert.equal(resp.success, false);
    assert.match(resp.error, /Status 404/);
  });

  await t.test('FETCH_CSS strips non-@font-face rules and handles HTTP error', async () => {
    fetchResponder = async () => ({
      ok: true,
      status: 200,
      text: async () => 'body { color: red; }\n@font-face { font-family: Sub5; src: url(sub5.ttf); }\n.secret { display: none; }'
    });

    const okRes = await dispatchMessage({
      type: 'FETCH_CSS',
      url: 'https://cdn.example.test/fonts.css'
    });
    assert.equal(okRes.ret, true);
    assert.equal(okRes.resp.success, true);
    assert.match(okRes.resp.cssText, /@font-face/);
    assert.doesNotMatch(okRes.resp.cssText, /color: red|secret/);

    fetchResponder = async () => ({ ok: false, status: 500 });
    const errRes = await dispatchMessage({
      type: 'FETCH_CSS',
      url: 'https://cdn.example.test/fail.css'
    });
    assert.equal(errRes.ret, true);
    assert.equal(errRes.resp.success, false);
    assert.match(errRes.resp.error, /500/);
  });

  await t.test('GET_SW_LOGS returns logs synchronously', () => {
    let syncResp;
    const ret = onMessage({ type: 'GET_SW_LOGS' }, {}, (r) => { syncResp = r; });
    assert.equal(ret, undefined);
    assert.equal(syncResp.success, true);
    assert.ok(Array.isArray(syncResp.logs));
    assert.ok(syncResp.logs.length > 0);
  });
});

// ============================================================================
// 5. extension/src/inject.js
// ============================================================================
test('extension/src/inject.js', async (t) => {
  setupGlobalGuard(t);
  clearExtensionRequireCache();
  console.log = () => {};
  console.warn = () => {};

  const windowListeners = { message: [], DOMContentLoaded: [], load: [] };
  const patchRequests = [];
  const cssRequests = [];
  let blobCounter = 0;
  const observerInstances = [];

  class FakeFontFace {
    constructor(family, source, descriptors) {
      this.family = family;
      this.source = source;
      this.descriptors = descriptors;
      this.loadCalls = 0;
      this.status = 'unloaded';
    }
    load() {
      this.loadCalls++;
      this.status = 'loaded';
      return Promise.resolve(this);
    }
  }

  class FakeFontFaceSet {
    constructor() {
      this._set = new Set();
    }
    add(font) {
      this._set.add(font);
      return this;
    }
    has(font) {
      return this._set.has(font);
    }
    delete(font) {
      return this._set.delete(font);
    }
    clear() {
      this._set.clear();
    }
    keys() {
      return this._set.values();
    }
    values() {
      return this._set.values();
    }
    entries() {
      return this._set.entries();
    }
    forEach(cb, thisArg) {
      for (const font of this._set) {
        cb.call(thisArg, font, font, this);
      }
    }
    [Symbol.iterator]() {
      return this._set.values();
    }
  }

  class FakeCSSStyleSheet {
    constructor(href = null) {
      this.href = href;
      this.rules = [];
      this.replacedWith = null;
      this.replacedSyncWith = null;
    }
    insertRule(rule, index) {
      this.rules.push({ rule, index });
      return 0;
    }
    replace(cssText) {
      this.replacedWith = cssText;
      return Promise.resolve(this);
    }
    replaceSync(cssText) {
      this.replacedSyncWith = cssText;
    }
  }

  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      observerInstances.push(this);
    }
    observe(target, options) {
      this.observed = { target, options };
    }
  }

  function createFakeElement(tagName) {
    return {
      nodeType: 1,
      nodeName: tagName.toUpperCase(),
      tagName: tagName.toUpperCase(),
      id: '',
      rel: '',
      children: [],
      textContent: '',
      listeners: {},
      appendChild(child) {
        this.children.push(child);
        if (child.textContent) this.textContent += child.textContent;
        return child;
      },
      addEventListener(type, fn) {
        (this.listeners[type] ||= []).push(fn);
      }
    };
  }

  const fakeHead = createFakeElement('head');
  const fakeDocElement = createFakeElement('html');
  const fakeFontFaceSet = new FakeFontFaceSet();

  const corsSheet = {
    href: 'https://cross.example.test/fonts.css',
    get cssRules() {
      throw new Error('Cannot access rules');
    }
  };
  const sameOriginSheet = {
    href: 'https://example.test/styles.css',
    cssRules: [
      { cssText: '@font-face { font-family: "Material Icons"; src: url("icons.woff2"); }' },
      { cssText: '@font-face { font-family: "Roboto"; src: url("fonts/roboto.woff2"); }' }
    ]
  };
  const inlineStyleNode = {
    id: 'inline-fonts',
    textContent: '@font-face { font-family: "InlineFont"; src: url("/inline.woff2"); }'
  };
  const inlineSheet = { href: null, ownerNode: inlineStyleNode };
  const overridesOwnSheet = { href: null, ownerNode: { id: 'thousandtype-overrides', textContent: 'x' } };
  const noFontFaceSheet = { href: null, ownerNode: { id: 'plain', textContent: 'body { color: black; }' } };

  const fakeDocument = {
    baseURI: 'https://example.test/app/page.html',
    head: fakeHead,
    documentElement: fakeDocElement,
    fonts: fakeFontFaceSet,
    styleSheets: [sameOriginSheet, corsSheet, inlineSheet, overridesOwnSheet, noFontFaceSheet],
    createElement: (tag) => createFakeElement(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: text })
  };

  const fakeWindow = {
    baseURI: 'https://example.test/app/page.html',
    FontFace: FakeFontFace,
    addEventListener(type, fn) {
      (windowListeners[type] ||= []).push(fn);
    },
    postMessage(data) {
      if (!data || data.source !== 'ThousandType-Inject') return;
      queueMicrotask(() => {
        for (const fn of windowListeners.message) {
          if (data.type === 'PATCH_FONT') {
            patchRequests.push(data);
            if (data.url && data.url.includes('fail.woff2')) {
              fn({
                source: fakeWindow,
                data: {
                  source: 'ThousandType-Content',
                  id: data.id,
                  success: false,
                  error: 'Patch failed'
                }
              });
            } else {
              fn({
                source: fakeWindow,
                data: {
                  source: 'ThousandType-Content',
                  id: data.id,
                  success: true,
                  patchedBuffer: Uint8Array.from([1, 2, 3, 4]).buffer
                }
              });
            }
          } else if (data.type === 'FETCH_CSS') {
            cssRequests.push(data);
            fn({
              source: fakeWindow,
              data: {
                source: 'ThousandType-Content',
                id: data.id,
                success: true,
                cssText: '@font-face { font-family: "CrossFont"; src: url("cross.woff2"); }'
              }
            });
          }
        }
      });
    }
  };

  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  globalThis.FontFace = FakeFontFace;
  globalThis.CSSStyleSheet = FakeCSSStyleSheet;
  globalThis.MutationObserver = FakeMutationObserver;
  globalThis.Node = { ELEMENT_NODE: 1 };
  globalThis.URL.createObjectURL = () => `blob:https://example.test/blob-${++blobCounter}`;

  require('../../extension/src/inject.js');

  await t.test('ignores unrelated window messages and unknown request ids', () => {
    const fn = windowListeners.message[0];
    assert.doesNotThrow(() => {
      fn({ source: {}, data: { source: 'ThousandType-Content', id: 'x', success: true } });
      fn({ source: fakeWindow, data: null });
      fn({ source: fakeWindow, data: { source: 'ThousandType-Content', id: 'unknown-id', success: true } });
    });
  });

  await t.test('FontFace constructor + load handles URL, ArrayBuffer, Uint8Array subarray, icon font, failure fallback, and dedup', async () => {
    // 1. URL-based FontFace added to document.fonts before load completes -> swapped in document.fonts
    const urlFont = new window.FontFace('Inter', 'url("fonts/inter.woff2")', { weight: '400' });
    assert.equal(urlFont.__tt_fontUrl, 'https://example.test/app/fonts/inter.woff2');
    fakeFontFaceSet.add(urlFont);

    const p1 = urlFont.load();
    const p2 = urlFont.load(); // hits __tt_patchPromise branch
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1, urlFont);
    assert.equal(r2, urlFont);

    // Underlying _set should now hold the patched FontFace, not urlFont
    assert.equal(fakeFontFaceSet._set.has(urlFont), false);
    assert.equal(fakeFontFaceSet._set.size, 1);
    const [internalPatched] = [...fakeFontFaceSet._set];
    assert.match(internalPatched.source, /^url\("blob:https:\/\/example\.test\/blob-/);

    // Subsequent load() after __tt_patchPromise settles still resolves urlFont
    await urlFont.load();

    // 2. ArrayBuffer-based FontFace
    const ab = Uint8Array.from([10, 20, 30]).buffer;
    const abFont = new window.FontFace('MonoAB', ab);
    await abFont.load();
    assert.ok(patchRequests.some(r => r.buffer instanceof ArrayBuffer && r.buffer.byteLength === 3));

    // 3. Uint8Array subarray with non-zero byteOffset
    const backing = Uint8Array.from([9, 9, 41, 42, 43, 9]);
    const subView = new Uint8Array(backing.buffer, 2, 3);
    const viewFont = new window.FontFace('MonoView', subView);
    await viewFont.load();
    assert.ok(patchRequests.some(r => r.buffer instanceof ArrayBuffer && r.buffer.byteLength === 3));

    // 4. Icon font skips patching
    const beforeCount = patchRequests.length;
    const iconFont = new window.FontFace('Material Icons', 'url("icons.woff2")');
    await iconFont.load();
    assert.equal(patchRequests.length, beforeCount);
    assert.equal(iconFont.loadCalls, 1);

    // 5. Patch failure falls back to originalFontFaceLoad
    const failFont = new window.FontFace('FailFont', 'url("fail.woff2")');
    await failFont.load();
    assert.equal(failFont.loadCalls, 1);

    // 6. Non-URL / non-buffer source falls back to originalFontFaceLoad
    const localFont = new window.FontFace('LocalOnly', 'local("Arial")');
    await localFont.load();
    assert.equal(localFont.loadCalls, 1);

    // Clean up font set for next subtest
    fakeFontFaceSet.clear();
  });

  await t.test('document.fonts overrides hide patched FontFace and yield original FontFace', async () => {
    const f1 = new window.FontFace('Roboto', 'url("roboto.woff2")');
    await f1.load(); // patched before add -> exercises originalToPatched.get(font) in add()

    fakeFontFaceSet.add(f1);
    assert.equal(fakeFontFaceSet.has(f1), true);
    assert.deepEqual([...fakeFontFaceSet], [f1]);
    assert.deepEqual([...fakeFontFaceSet.values()], [f1]);
    assert.deepEqual([...fakeFontFaceSet.keys()], [f1]);
    assert.deepEqual([...fakeFontFaceSet.entries()], [[f1, f1]]);

    const seen = [];
    fakeFontFaceSet.forEach((font, key, parent) => {
      seen.push([font, key, parent]);
    });
    assert.deepEqual(seen, [[f1, f1, fakeFontFaceSet]]);

    assert.equal(fakeFontFaceSet.delete(f1), true);
    assert.equal(fakeFontFaceSet.has(f1), false);
    assert.equal(fakeFontFaceSet._set.size, 0);
  });

  await t.test('CSS @font-face rewriting via DOMContentLoaded, CORS fallback, CSSStyleSheet methods, and MutationObserver', async () => {
    // 1. Trigger DOMContentLoaded scanExisting
    for (const fn of windowListeners.DOMContentLoaded) fn();
    await flushMicrotasks(12);

    const styleTag = fakeHead.children.find(el => el.id === 'thousandtype-overrides');
    assert.ok(styleTag, 'thousandtype-overrides style tag should be injected into document.head');
    assert.match(styleTag.textContent, /\*, pre, code, tt \{ font-feature-settings: "calt" 1; \}/);
    assert.match(styleTag.textContent, /font-family: "Roboto"/);
    assert.match(styleTag.textContent, /font-family: "CrossFont"/);
    assert.match(styleTag.textContent, /font-family: "InlineFont"/);
    assert.doesNotMatch(styleTag.textContent, /Material Icons/);
    assert.ok(cssRequests.some(r => r.url === 'https://cross.example.test/fonts.css'));

    // 2. CSSStyleSheet.prototype.insertRule / replace / replaceSync
    const dynSheet = new CSSStyleSheet('https://example.test/dyn.css');
    dynSheet.insertRule('@font-face { font-family: "DynInsert"; src: url("dyn1.woff2"); }', 0);
    await dynSheet.replace('@font-face { font-family: "DynReplace"; src: url("dyn2.woff2"); }');
    dynSheet.replaceSync('@font-face { font-family: "DynSync"; src: url("dyn3.woff2"); }');
    await flushMicrotasks(12);

    assert.match(styleTag.textContent, /DynInsert/);
    assert.match(styleTag.textContent, /DynReplace/);
    assert.match(styleTag.textContent, /DynSync/);

    // 3. MutationObserver for LINK, STYLE (immediate), STYLE (deferred sheet), and non-element node
    assert.equal(observerInstances.length, 1);
    const obs = observerInstances[0];

    const textNode = { nodeType: 3 };
    const linkEl = createFakeElement('link');
    linkEl.rel = 'stylesheet';
    linkEl.sheet = {
      href: 'https://example.test/mut-link.css',
      cssRules: [{ cssText: '@font-face { font-family: "MutLink"; src: url("mut-link.woff2"); }' }]
    };

    const styleImmediate = createFakeElement('style');
    styleImmediate.sheet = {
      href: null,
      ownerNode: { id: 'mut-imm', textContent: '@font-face { font-family: "MutImm"; src: url("mut-imm.woff2"); }' }
    };

    const styleDeferred = createFakeElement('style');
    styleDeferred.sheet = null;

    obs.callback([{ addedNodes: [textNode, linkEl, styleImmediate, styleDeferred] }]);

    // Attach sheet for deferred <style> before setTimeout(..., 0) fires, and fire link onload
    styleDeferred.sheet = {
      href: null,
      ownerNode: { id: 'mut-def', textContent: '@font-face { font-family: "MutDef"; src: url("mut-def.woff2"); }' }
    };
    for (const fn of linkEl.listeners.load) fn();

    await waitFor(() =>
      /MutLink/.test(styleTag.textContent) &&
      /MutImm/.test(styleTag.textContent) &&
      /MutDef/.test(styleTag.textContent)
    );

    assert.match(styleTag.textContent, /MutLink/);
    assert.match(styleTag.textContent, /MutImm/);
    assert.match(styleTag.textContent, /MutDef/);
  });
});

// ============================================================================
// 6. tools/pack-extension.js & tools/publish-cws.js
// ============================================================================
test('tools/pack-extension.js packages only runtime manifest files at archive root', async (t) => {
  const os = require('node:os');
  const { execFileSync } = require('node:child_process');
  const { collectManifestFiles, packExtension } = require('../../tools/pack-extension.js');

  await t.test('collectManifestFiles gathers manifest, background, content scripts, and icons', () => {
    const files = collectManifestFiles({
      background: { service_worker: 'dist/background.js' },
      content_scripts: [{ js: ['dist/inject.js', 'dist/content.js'], css: ['dist/style.css'] }],
      icons: { 128: 'icons/icon128.png' }
    });
    assert.deepEqual(files, [
      'dist/background.js',
      'dist/content.js',
      'dist/inject.js',
      'dist/style.css',
      'icons/icon128.png',
      'manifest.json'
    ]);
  });

  await t.test('packExtension writes a clean zip without sourcemaps or src/ and validates expectedVersion', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-pack-test-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const fakeExt = path.join(tmpDir, 'ext');
    fs.mkdirSync(path.join(fakeExt, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(fakeExt, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeExt, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'ThousandType',
        version: '1.2.3',
        background: { service_worker: 'dist/background.js' },
        content_scripts: [{ js: ['dist/inject.js'] }, { js: ['dist/content.js'] }]
      })
    );
    fs.writeFileSync(path.join(fakeExt, 'dist/background.js'), '// bg');
    fs.writeFileSync(path.join(fakeExt, 'dist/background.js.map'), '// map');
    fs.writeFileSync(path.join(fakeExt, 'dist/inject.js'), '// inject');
    fs.writeFileSync(path.join(fakeExt, 'dist/content.js'), '// content');
    fs.writeFileSync(path.join(fakeExt, 'src/secret.js'), '// should not be packaged');

    const outZip = path.join(tmpDir, 'out.zip');
    const result = packExtension({
      extensionDir: fakeExt,
      outFile: outZip,
      expectedVersion: '1.2.3'
    });

    assert.equal(result.version, '1.2.3');
    assert.ok(result.bytes > 0);

    const entries = execFileSync('unzip', ['-Z1', outZip], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .sort();
    assert.deepEqual(entries, [
      'dist/background.js',
      'dist/content.js',
      'dist/inject.js',
      'manifest.json'
    ]);

    assert.throws(
      () => packExtension({ extensionDir: fakeExt, outFile: outZip, expectedVersion: '2.0.0' }),
      /does not match expected version/
    );
  });
});

test('tools/publish-cws.js uploads, polls async processing, and publishes via CWS API v2', async (t) => {
  const os = require('node:os');
  const { publishToCws } = require('../../tools/publish-cws.js');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-cws-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const zipPath = path.join(tmpDir, 'ext.zip');
  fs.writeFileSync(zipPath, Buffer.from('PK\x03\x04dummy'));

  await t.test('handles async IN_PROGRESS upload -> fetchStatus SUCCEEDED -> publish', async () => {
    const calls = [];
    const responses = [
      { ok: true, status: 200, text: async () => JSON.stringify({ uploadState: 'IN_PROGRESS' }) },
      { ok: true, status: 200, text: async () => JSON.stringify({ lastAsyncUploadState: 'IN_PROGRESS' }) },
      { ok: true, status: 200, text: async () => JSON.stringify({ lastAsyncUploadState: 'SUCCEEDED' }) },
      { ok: true, status: 200, text: async () => JSON.stringify({ state: 'PENDING_REVIEW' }) }
    ];

    const res = await publishToCws({
      zipPath,
      publisherId: 'pub-123',
      extensionId: 'ext-456',
      accessToken: 'tok-789',
      fetchImpl: async (url, init) => {
        calls.push({ url, method: init.method });
        return responses.shift();
      },
      sleepImpl: async () => {}
    });

    assert.equal(res.publishData.state, 'PENDING_REVIEW');
    assert.deepEqual(calls, [
      { url: 'https://chromewebstore.googleapis.com/upload/v2/publishers/pub-123/items/ext-456:upload', method: 'POST' },
      { url: 'https://chromewebstore.googleapis.com/v2/publishers/pub-123/items/ext-456:fetchStatus', method: 'GET' },
      { url: 'https://chromewebstore.googleapis.com/v2/publishers/pub-123/items/ext-456:fetchStatus', method: 'GET' },
      { url: 'https://chromewebstore.googleapis.com/v2/publishers/pub-123/items/ext-456:publish', method: 'POST' }
    ]);
  });

  await t.test('fails loudly on HTTP errors or FAILED async upload state', async () => {
    await assert.rejects(
      () => publishToCws({
        zipPath,
        publisherId: 'pub-123',
        extensionId: 'ext-456',
        accessToken: 'tok-789',
        fetchImpl: async () => ({ ok: false, status: 400, statusText: 'Bad Request', text: async () => 'invalid zip' }),
        sleepImpl: async () => {}
      }),
      /CWS upload failed \(HTTP 400\)/
    );

    const failResponses = [
      { ok: true, status: 200, text: async () => JSON.stringify({ uploadState: 'IN_PROGRESS' }) },
      { ok: true, status: 200, text: async () => JSON.stringify({ lastAsyncUploadState: 'FAILED' }) }
    ];
    await assert.rejects(
      () => publishToCws({
        zipPath,
        publisherId: 'pub-123',
        extensionId: 'ext-456',
        accessToken: 'tok-789',
        fetchImpl: async () => failResponses.shift(),
        sleepImpl: async () => {}
      }),
      /CWS async upload processing failed/
    );

    let publishCalled = false;
    await assert.rejects(
      () => publishToCws({
        zipPath,
        publisherId: 'pub-123',
        extensionId: 'ext-456',
        accessToken: 'tok-789',
        fetchImpl: async (url) => {
          if (url.endsWith(':publish')) publishCalled = true;
          return { ok: true, status: 200, text: async () => '{}' };
        },
        sleepImpl: async () => {}
      }),
      /CWS upload did not succeed \(state: UNSPECIFIED\)/
    );
    assert.equal(publishCalled, false, 'should never call :publish when uploadState is omitted');
  });
});
