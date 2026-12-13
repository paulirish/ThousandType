// Content Script in ISOLATED world
const {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  isAllowedStylesheetUrl
} = require('./boundaries.js');
console.log('ThousandType Content Script (Isolated) active.');

// Listen for messages from the MAIN world (inject.js)
window.addEventListener('message', (event) => {
  // Only handle messages from our own injection script
  if (event.source !== window || !event.data || event.data.source !== 'ThousandType-Inject') {
    return;
  }

  const { id, type, url } = event.data;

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
      payload.base64Buffer = arrayBufferToBase64(payload.buffer);
      delete payload.buffer;
    }

    // Forward the request to background.js
    chrome.runtime.sendMessage(payload, (response) => {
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
          const patchedBuffer = base64ToArrayBuffer(response.base64PatchedBuffer);
          cleanedResponse.patchedBuffer = patchedBuffer;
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
