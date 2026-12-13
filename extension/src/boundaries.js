const PATCH_CACHE_VERSION = 2;

function normalizeFontBuffer(source) {
  if (source instanceof ArrayBuffer) return source;
  if (!ArrayBuffer.isView(source)) {
    throw new TypeError('Font source must be an ArrayBuffer or ArrayBufferView');
  }
  return source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, stableValue(value[key])])
    );
  }
  return value;
}

function makeFontCacheKey(url, options = {}) {
  return `v${PATCH_CACHE_VERSION}:${url}:${JSON.stringify(stableValue(options))}`;
}

function isAllowedStylesheetUrl(documentLike, requestedUrl) {
  let requested;
  try {
    requested = new URL(requestedUrl, documentLike.baseURI);
  } catch {
    return false;
  }
  if (requested.protocol !== 'http:' && requested.protocol !== 'https:') return false;

  return Array.from(documentLike.styleSheets || []).some(sheet => {
    if (!sheet.href) return false;
    try {
      return new URL(sheet.href, documentLike.baseURI).href === requested.href;
    } catch {
      return false;
    }
  });
}

function extractFontFaceRules(cssText) {
  const rules = [];
  const marker = /@font-face\s*\{/gi;
  let match;
  while ((match = marker.exec(cssText)) !== null) {
    let depth = 1;
    let quote = null;
    let escaped = false;
    let index = marker.lastIndex;
    for (; index < cssText.length && depth > 0; index++) {
      const char = cssText[index];
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (quote) {
        if (char === quote) quote = null;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
      }
    }
    if (depth === 0) rules.push(cssText.slice(match.index, index));
    marker.lastIndex = index;
  }
  return rules.join('\n');
}

function isIconFont(name) {
  if (!name || typeof name !== 'string') return false;
  return /icon|symbol|awesome|glyph|feather|icomoon|octicon/i.test(name);
}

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
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

module.exports = {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  extractFontFaceRules,
  isAllowedStylesheetUrl,
  isIconFont,
  makeFontCacheKey,
  normalizeFontBuffer
};
