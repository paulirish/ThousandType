// Background Service Worker
const DigitGrouper = require('../../digitgrouper.js');
const { getCachedFont, cacheFont } = require('./cache.js');

console.log('ThousandType Background worker active.');

// Helper functions for base64 conversion
function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;

  if (message.type === 'PATCH_FONT') {
    const { url, options, buffer } = message;
    handlePatchFont(url, options, buffer)
      .then(result => {
        // Convert resulting ArrayBuffer to base64 string
        const base64Result = arrayBufferToBase64(result);
        sendResponse({ success: true, patchedBuffer: base64Result });
      })
      .catch(error => {
        console.error(`Failed to patch font ${url || 'buffer'}:`, error);
        sendResponse({ success: false, error: error.message });
      });
    return true; // Keep the message channel open for async response
  }
  
  if (message.type === 'FETCH_CSS') {
    const { url } = message;
    fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`Fetch CSS status ${response.status}`);
        return response.text();
      })
      .then(cssText => {
        sendResponse({ success: true, cssText });
      })
      .catch(error => {
        console.error(`Failed to fetch CSS ${url}:`, error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
});

async function handlePatchFont(url, options = {}, bufferBase64 = null) {
  // 1. Check cache first if url is provided
  if (url) {
    const cached = await getCachedFont(url);
    if (cached) {
      console.log(`[Cache Hit] Using cached patched font for: ${url}`);
      return cached;
    }
    console.log(`[Cache Miss] Fetching and patching: ${url}`);
  } else {
    console.log(`[Cache Bypass] Patching direct buffer`);
  }

  // 2. Obtain original font bytes
  let originalBuffer;
  if (url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch font from ${url}: Status ${response.status}`);
    }
    originalBuffer = await response.arrayBuffer();
  } else if (bufferBase64) {
    // Decode incoming base64 to ArrayBuffer
    originalBuffer = base64ToArrayBuffer(bufferBase64);
  } else {
    throw new Error('Both url and buffer are missing in patch request');
  }

  // 3. Patch the font buffer
  const patchedBuffer = DigitGrouper.patchFont(originalBuffer.slice(0), options);

  // 4. Cache the result if url is provided
  if (url) {
    await cacheFont(url, patchedBuffer);
  }

  return patchedBuffer;
}
