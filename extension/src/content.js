// Content Script in ISOLATED world
console.log('ThousandType Content Script (Isolated) active.');

// Listen for messages from the MAIN world (inject.js)
window.addEventListener('message', (event) => {
  // Only handle messages from our own injection script
  if (event.source !== window || !event.data || event.data.source !== 'ThousandType-Inject') {
    return;
  }

  const { id, type, url, options } = event.data;

  if (type === 'PATCH_FONT' || type === 'FETCH_CSS' || type === 'GET_SW_LOGS') {
    // Forward the request to background.js
    chrome.runtime.sendMessage(event.data, (response) => {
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
        if (response.patchedBuffer instanceof ArrayBuffer) {
          transferables.push(response.patchedBuffer);
        }

        window.postMessage({
          source: 'ThousandType-Content',
          id,
          ...response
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
