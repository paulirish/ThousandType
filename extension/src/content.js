// Content Script in ISOLATED world
const { isAllowedStylesheetUrl } = require('./boundaries.js');
console.log('ThousandType Content Script (Isolated) active.');

// Listen for messages from the MAIN world (inject.js)
window.addEventListener('message', (event) => {
  // Only handle messages from our own injection script
  if (event.source !== window || !event.data || event.data.source !== 'ThousandType-Inject') {
    return;
  }

  const { id, type, url, options, buffer } = event.data;

  if (type === 'PATCH_FONT' || type === 'FETCH_CSS') {
    if (type === 'FETCH_CSS' && !isAllowedStylesheetUrl(document, url)) {
      window.postMessage({
        source: 'ThousandType-Content',
        id,
        success: false,
        error: 'Stylesheet URL is not attached to this document'
      }, '*');
      return;
    }
    const payload = { ...event.data };
    if (payload.buffer instanceof ArrayBuffer) {
      // Encode ArrayBuffer to Base64 before sending via chrome.runtime.sendMessage.
      // Necessary because default extension messaging JSON-serializes the payload and drops binary buffers.
      payload.base64Buffer = arrayBufferToBase64(payload.buffer);
      delete payload.buffer;
    }

    // Forward the request to background.js
    chrome.runtime.sendMessage(payload, (response) => {
      // Check for chrome runtime error (e.g. extension context invalidated)
      if (chrome.runtime.lastError) {
        window.postMessage({
          source: 'ThousandType-Content',
          id,
          success: false,
          error: chrome.runtime.lastError.message
        }, '*');
        return;
      }

      if (response && response.success) {
        const transferables = [];
        const cleanedResponse = { ...response };
        delete cleanedResponse.base64PatchedBuffer;

        if (response.base64PatchedBuffer) {
          // Decode response's Base64 string back into a real ArrayBuffer.
          // Necessary because sendResponse JSON-serializes return values in MV3.
          const patchedBuffer = base64ToArrayBuffer(response.base64PatchedBuffer);
          cleanedResponse.patchedBuffer = patchedBuffer;
          // transferables array permits zero-copy transfer to the inject.js (main world) via postMessage
          transferables.push(patchedBuffer);
        }

        window.postMessage({
          source: 'ThousandType-Content',
          id,
          ...cleanedResponse
        }, '*', transferables);
      } else {
        window.postMessage({
          source: 'ThousandType-Content',
          id,
          success: false,
          error: response ? response.error : 'Unknown background error'
        }, '*');
      }
    });
  }
});

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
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
