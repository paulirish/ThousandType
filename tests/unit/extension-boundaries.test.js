const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractFontFaceRules,
  isAllowedStylesheetUrl,
  normalizeFontBuffer,
  makeFontCacheKey
} = require('../../extension/src/boundaries.js');

test('stylesheet requests are limited to stylesheets attached to the document', () => {
  const documentLike = {
    baseURI: 'https://example.test/page',
    styleSheets: [
      { href: 'https://cdn.example.test/fonts.css' },
      { href: null }
    ]
  };

  assert.equal(isAllowedStylesheetUrl(documentLike, 'https://cdn.example.test/fonts.css'), true);
  assert.equal(isAllowedStylesheetUrl(documentLike, 'https://private.example.test/secrets'), false);
  assert.equal(isAllowedStylesheetUrl(documentLike, 'data:text/css,@font-face{}'), false);
});

test('privileged CSS responses expose only font-face rules', () => {
  const css = [
    ':root { --private-token: "do-not-return"; }',
    '@font-face { font-family: Example; src: url(example.woff2); }',
    '.account-name { background: url(/users/alice); }'
  ].join('\n');

  const result = extractFontFaceRules(css);
  assert.match(result, /@font-face/);
  assert.match(result, /example\.woff2/);
  assert.doesNotMatch(result, /private-token|account-name|alice/);
});

test('normalizing an ArrayBufferView preserves its byte range', () => {
  const backing = Uint8Array.from([99, 99, 1, 2, 3, 4, 88]);
  const view = new Uint8Array(backing.buffer, 2, 4);

  assert.deepEqual([...new Uint8Array(normalizeFontBuffer(view))], [1, 2, 3, 4]);
});

test('font cache keys are stable, option-specific, and versioned', () => {
  const url = 'https://cdn.example.test/font.woff2';
  const first = makeFontCacheKey(url, { space: 'calt', underscore: null });
  const reordered = makeFontCacheKey(url, { underscore: null, space: 'calt' });
  const different = makeFontCacheKey(url, { space: null, underscore: 'calt' });

  assert.equal(first, reordered);
  assert.notEqual(first, different);
  assert.match(first, /^v\d+:/);
});
