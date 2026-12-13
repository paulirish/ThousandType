// Background Service Worker
self.swLogs = [];
const originalConsoleLog = console.log;
const originalConsoleError = console.error;

console.log = (...args) => {
  self.swLogs.push({ type: 'log', text: args.map(String).join(' ') });
  originalConsoleLog.apply(console, args);
};
console.error = (...args) => {
  self.swLogs.push({ type: 'error', text: args.map(String).join(' ') });
  originalConsoleError.apply(console, args);
};

self.addEventListener('error', (event) => {
  console.error('SW Global Error:', event.error || event.message);
});
self.addEventListener('unhandledrejection', (event) => {
  console.error('SW Unhandled Rejection:', event.reason);
});

const DigitGrouper = require('../../src/digitgrouper.js');
const { getCachedFont, cacheFont } = require('./cache.js');
const {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  extractFontFaceRules,
  makeFontCacheKey
} = require('./boundaries.js');

console.log('ThousandType Background worker active.');

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;

  console.log(`SW BROWSER: Received message, type=${message.type}, url=${message.url || ''}`);

  if (message.type === 'PATCH_FONT') {
    const { url, options, base64Buffer } = message;
    const buffer = base64Buffer ? base64ToArrayBuffer(base64Buffer) : null;
    handlePatchFont(url, options, buffer)
      .then(result => {
        console.log(`SW BROWSER: handlePatchFont success, url=${url || ''}, buffer size=${result.byteLength}`);
        sendResponse({ success: true, base64PatchedBuffer: arrayBufferToBase64(result) });
      })
      .catch(error => {
        console.error(`SW BROWSER: Failed to patch font ${url || 'buffer'}:`, error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }

  if (message.type === 'FETCH_CSS') {
    const { url } = message;
    fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`Fetch CSS status ${response.status}`);
        return response.text();
      })
      .then(cssText => {
        const fontFaceRules = extractFontFaceRules(cssText);
        console.log(`SW BROWSER: FETCH_CSS success, url=${url}, font-face length=${fontFaceRules.length}`);
        sendResponse({ success: true, cssText: fontFaceRules });
      })
      .catch(error => {
        console.error(`SW BROWSER: Failed to fetch CSS ${url}:`, error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }

  if (message.type === 'GET_SW_LOGS') {
    sendResponse({ success: true, logs: self.swLogs });
    return;
  }
});

async function handlePatchFont(url, options = {}, buffer = null) {
  const patchOptions = Object.assign({ renameSuffix: 'TT' }, options);
  const cacheKey = url ? makeFontCacheKey(url, patchOptions) : null;
  if (url && url.includes('delay=')) {
    const delay = parseInt(url.split('delay=')[1], 10) || 0;
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  if (url) {
    const cached = await getCachedFont(cacheKey);
    if (cached) {
      console.log(`[Cache Hit] Using cached patched font for: ${url}`);
      return cached;
    }
    console.log(`[Cache Miss] Fetching and patching: ${url}`);
  } else {
    console.log('[Cache Bypass] Patching direct buffer');
  }

  let originalBuffer;
  if (url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch font from ${url}: Status ${response.status}`);
    }
    originalBuffer = await response.arrayBuffer();
  } else if (buffer) {
    originalBuffer = buffer;
  } else {
    throw new Error('Both url and buffer are missing in patch request');
  }

  const patchedBuffer = await DigitGrouper.patchFontAsync(originalBuffer.slice(0), patchOptions);

  if (url) {
    await cacheFont(cacheKey, patchedBuffer);
  }

  return patchedBuffer;
}
