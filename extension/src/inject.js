// Content Script in MAIN world
console.log('ThousandType Injected Script (Main World) active.');

const OriginalFontFace = window.FontFace;
const FontFaceSetProto = Object.getPrototypeOf(document.fonts);
const originalAdd = FontFaceSetProto.add;
const originalHas = FontFaceSetProto.has;
const originalDelete = FontFaceSetProto.delete;
const originalClear = FontFaceSetProto.clear;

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

// Maps to keep track of original and patched FontFace objects
const originalToPatched = new Map();
const patchedToOriginal = new Map();
const originalFontsSet = new Set();

// Message routing to content script
const pendingRequests = new Map();

function requestPatch(payload) {
  const id = Math.random().toString(36).substring(2);
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    window.postMessage({
      source: 'ThousandType-Inject',
      id,
      type: 'PATCH_FONT',
      ...payload
    }, '*');
  });
}

function requestFetchCSS(url) {
  const id = Math.random().toString(36).substring(2);
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    window.postMessage({
      source: 'ThousandType-Inject',
      id,
      type: 'FETCH_CSS',
      url
    }, '*');
  });
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || event.data.source !== 'ThousandType-Content') {
    return;
  }
  const { id, success, patchedBuffer, cssText, error } = event.data;
  const pending = pendingRequests.get(id);
  if (pending) {
    pendingRequests.delete(id);
    if (success) {
      if (patchedBuffer !== undefined) {
        // Decode base64 to ArrayBuffer
        pending.resolve(base64ToArrayBuffer(patchedBuffer));
      } else {
        pending.resolve(cssText);
      }
    } else {
      pending.reject(new Error(error));
    }
  }
});

// Custom FontFace Constructor
window.FontFace = function PatchedFontFace(family, source, descriptors) {
  let fontUrl = null;
  let fontBuffer = null;

  if (typeof source === 'string') {
    const match = source.match(/url\(['"]?([^'")]+)['"]?\)/);
    if (match) {
      // Resolve against document.baseURI
      try {
        fontUrl = new URL(match[1], document.baseURI).href;
      } catch (e) {
        fontUrl = match[1];
      }
    }
  } else if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
    fontBuffer = source instanceof ArrayBuffer ? source : source.buffer;
  }

  const instance = new OriginalFontFace(family, source, descriptors);
  
  // Store metadata
  instance.__tt_family = family;
  instance.__tt_source = source;
  instance.__tt_descriptors = descriptors;
  instance.__tt_fontUrl = fontUrl;
  instance.__tt_fontBuffer = fontBuffer;
  instance.__tt_patchPromise = null;

  return instance;
};

// Ensure prototype chain is preserved
window.FontFace.prototype = OriginalFontFace.prototype;

// Override FontFace.prototype.load
const originalFontFaceLoad = FontFace.prototype.load;
FontFace.prototype.load = function() {
  if (this.__tt_patchPromise) {
    return this.__tt_patchPromise.then(() => this);
  }

  // Check if we already have a patched version
  if (originalToPatched.has(this)) {
    return originalToPatched.get(this).load().then(() => this);
  }

  if (this.__tt_fontUrl || this.__tt_fontBuffer) {
    this.__tt_patchPromise = (async () => {
      try {
        let patchedBuffer;
        if (this.__tt_fontUrl) {
          patchedBuffer = await requestPatch({ url: this.__tt_fontUrl });
        } else {
          // Send buffer as base64 string
          const base64Buffer = arrayBufferToBase64(this.__tt_fontBuffer);
          patchedBuffer = await requestPatch({ buffer: base64Buffer });
        }
        
        const blob = new Blob([patchedBuffer], { type: 'font/woff2' });
        const blobUrl = URL.createObjectURL(blob);
        
        const patchedFont = new OriginalFontFace(
          this.__tt_family,
          `url("${blobUrl}")`,
          this.__tt_descriptors
        );
        
        await patchedFont.load();
        
        originalToPatched.set(this, patchedFont);
        patchedToOriginal.set(patchedFont, this);
        
        // If this original font was already added to document.fonts,
        // we swap it with the patched font!
        if (originalFontsSet.has(this)) {
          originalAdd.call(document.fonts, patchedFont);
          originalDelete.call(document.fonts, this);
        }
      } catch (err) {
        console.warn(`ThousandType: Patching failed for font ${this.__tt_family}, using original:`, err);
        // Fallback to loading original font
        await originalFontFaceLoad.call(this);
      }
    })();
    
    return this.__tt_patchPromise.then(() => this);
  }

  // Fallback if no URL or buffer
  return originalFontFaceLoad.call(this);
};

// Override FontFaceSet.prototype methods to hide the patched fonts
FontFaceSetProto.add = function(font) {
  if (patchedToOriginal.has(font)) {
    originalAdd.call(this, font);
    return this;
  }

  originalFontsSet.add(font);
  
  const patched = originalToPatched.get(font);
  if (patched) {
    originalAdd.call(this, patched);
  } else {
    // Start patching asynchronously, but add original first so the page knows it's there
    originalAdd.call(this, font);
    if (font.load) {
      font.load().catch(() => {});
    }
  }
  return this;
};

FontFaceSetProto.has = function(font) {
  return originalFontsSet.has(font) || originalHas.call(this, font);
};

FontFaceSetProto.delete = function(font) {
  originalFontsSet.delete(font);
  const patched = originalToPatched.get(font);
  let res1 = originalDelete.call(this, font);
  let res2 = false;
  if (patched) {
    res2 = originalDelete.call(this, patched);
    originalToPatched.delete(font);
    patchedToOriginal.delete(patched);
  }
  return res1 || res2;
};

FontFaceSetProto.clear = function() {
  originalFontsSet.clear();
  originalToPatched.clear();
  patchedToOriginal.clear();
  originalClear.call(this);
};

// Override FontFaceSet iterators to yield original fonts instead of patched ones
const originalKeys = FontFaceSetProto.keys;
const originalValues = FontFaceSetProto.values;
const originalEntries = FontFaceSetProto.entries;
const originalForEach = FontFaceSetProto.forEach;

FontFaceSetProto.values = function*() {
  for (const font of originalValues.call(this)) {
    yield patchedToOriginal.get(font) || font;
  }
};
FontFaceSetProto.keys = FontFaceSetProto.values;

FontFaceSetProto.entries = function*() {
  for (const [key, font] of originalEntries.call(this)) {
    const orig = patchedToOriginal.get(font) || font;
    yield [orig, orig];
  }
};

FontFaceSetProto[Symbol.iterator] = FontFaceSetProto.values;

FontFaceSetProto.forEach = function(callback, thisArg) {
  originalForEach.call(this, (font, key, parent) => {
    const orig = patchedToOriginal.get(font) || font;
    callback.call(thisArg, orig, orig, parent);
  });
};


// CSS STYLESHEET INTERCEPTION & REWRITING
const processedStylesheets = new Set();

async function patchSrcString(srcVal, stylesheetUrl) {
  const urlRegex = /url\(['"]?([^'")]+)['"]?\)/g;
  let match;
  let newSrcVal = srcVal;
  const urlsToPatch = [];
  
  while ((match = urlRegex.exec(srcVal)) !== null) {
    urlsToPatch.push(match[1]);
  }
  
  for (const fontUrl of urlsToPatch) {
    try {
      const absoluteUrl = new URL(fontUrl, stylesheetUrl).href;
      const patchedBuffer = await requestPatch({ url: absoluteUrl });
      
      const blob = new Blob([patchedBuffer], { type: 'font/woff2' });
      const blobUrl = URL.createObjectURL(blob);
      
      const escapedUrl = fontUrl.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      newSrcVal = newSrcVal.replace(new RegExp(`url\\(['"]?${escapedUrl}['"]?\\)`, 'g'), `url("${blobUrl}")`);
    } catch (err) {
      console.warn(`ThousandType: Failed to patch CSS font URL ${fontUrl}:`, err);
    }
  }
  return newSrcVal;
}

async function processCSS(cssText, stylesheetUrl) {
  const fontFaceRegex = /@font-face\s*\{([^}]+)\}/gi;
  let match;
  const promises = [];
  
  while ((match = fontFaceRegex.exec(cssText)) !== null) {
    const blockContent = match[1];
    promises.push((async () => {
      const srcRegex = /(src\s*:\s*)([^;]+)/i;
      const srcMatch = blockContent.match(srcRegex);
      if (srcMatch) {
        const prefix = srcMatch[1];
        const srcVal = srcMatch[2];
        try {
          const patchedSrcVal = await patchSrcString(srcVal, stylesheetUrl);
          const newBlockContent = blockContent.replace(srcRegex, `$1${patchedSrcVal}`);
          return `@font-face {${newBlockContent}}`;
        } catch (err) {
          return null;
        }
      }
      return null;
    })());
  }
  
  const results = await Promise.all(promises);
  return results.filter(Boolean).join('\n');
}

let overridesStyleTag = null;
function injectOverrides(cssRules) {
  if (!overridesStyleTag) {
    overridesStyleTag = document.createElement('style');
    overridesStyleTag.id = 'thousandtype-overrides';
    (document.head || document.documentElement).appendChild(overridesStyleTag);
  }
  overridesStyleTag.appendChild(document.createTextNode('\n' + cssRules));
}

async function processStylesheet(sheet) {
  const href = sheet.href;
  const ownerNode = sheet.ownerNode;

  if (ownerNode && ownerNode.id === 'thousandtype-overrides') {
    return;
  }

  const key = href || (ownerNode ? ownerNode.textContent : null);
  if (!key || processedStylesheets.has(key)) {
    return;
  }
  processedStylesheets.add(key);

  try {
    let cssText = '';
    if (href) {
      try {
        cssText = Array.from(sheet.cssRules).map(r => r.cssText).join('\n');
      } catch (corsError) {
        // Cross-origin CSS
        cssText = await requestFetchCSS(href);
      }
    } else if (ownerNode) {
      cssText = ownerNode.textContent;
    }

    if (cssText) {
      const overrides = await processCSS(cssText, href || document.baseURI);
      if (overrides) {
        injectOverrides(overrides);
      }
    }
  } catch (err) {
    console.warn('ThousandType: Failed to process stylesheet:', err);
  }
}

// Observe newly added style/link tags
const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.nodeName === 'LINK' && node.rel === 'stylesheet') {
        node.addEventListener('load', () => {
          if (node.sheet) processStylesheet(node.sheet);
        });
      } else if (node.nodeName === 'STYLE') {
        if (node.sheet) {
          processStylesheet(node.sheet);
        } else {
          setTimeout(() => {
            if (node.sheet) processStylesheet(node.sheet);
          }, 0);
        }
      }
    }
  }
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true
});

function scanExisting() {
  for (const sheet of document.styleSheets) {
    processStylesheet(sheet);
  }
}

window.addEventListener('DOMContentLoaded', scanExisting);
window.addEventListener('load', scanExisting);

// Monkeypatch CSSStyleSheet.prototype methods for CSS-in-JS libraries
const originalInsertRule = CSSStyleSheet.prototype.insertRule;
CSSStyleSheet.prototype.insertRule = function(rule, index) {
  processCSSAsync(rule, this.href || document.baseURI);
  return originalInsertRule.call(this, rule, index);
};

const originalReplace = CSSStyleSheet.prototype.replace;
CSSStyleSheet.prototype.replace = function(cssText) {
  processCSSAsync(cssText, this.href || document.baseURI);
  return originalReplace.call(this, cssText);
};

const originalReplaceSync = CSSStyleSheet.prototype.replaceSync;
CSSStyleSheet.prototype.replaceSync = function(cssText) {
  processCSSAsync(cssText, this.href || document.baseURI);
  return originalReplaceSync.call(this, cssText);
};

async function processCSSAsync(cssText, baseUrl) {
  try {
    const overrides = await processCSS(cssText, baseUrl);
    if (overrides) {
      injectOverrides(overrides);
    }
  } catch (err) {
    console.warn('ThousandType: Failed to process dynamic CSS:', err);
  }
}
