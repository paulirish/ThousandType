const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('GSUB merging failure fallback', async (t) => {
  const originalParse = opentype.parse;
  
  // Clean up mock after test
  t.after(() => {
    opentype.parse = originalParse;
  });

  const fontPath = path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf');
  const realBuffer = fs.readFileSync(fontPath);
  const realArrayBuffer = realBuffer.buffer.slice(realBuffer.byteOffset, realBuffer.byteOffset + realBuffer.byteLength);

  // Mock opentype.parse
  opentype.parse = function(buffer) {
    if (buffer === dummyBuffer) {
      const font = originalParse(realArrayBuffer);
      if (font.tables.gsub) {
        // Inject bad lookup to force error in GSUB writer
        font.tables.gsub.lookups.push({ lookupType: 99, lookupFlag: 0, subtables: [{}] });
      }
      return font;
    }
    return originalParse(buffer);
  };

  // Mock console.warn to verify it was called
  const warnMock = t.mock.method(console, 'warn', () => {});

  const dummyBuffer = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
  
  const result = DigitGrouper.patchFont(dummyBuffer);
  assert.ok(result, 'Patch should succeed despite GSUB merge failure');
  assert.ok(result.byteLength > 0, 'Resulting buffer should be non-empty');

  // Verify warning was logged
  assert.strictEqual(warnMock.mock.calls.length, 1, 'console.warn should be called once');
  assert.match(
    warnMock.mock.calls[0].arguments[0], 
    /Failed to merge existing GSUB/,
    'Warning message should contain "Failed to merge existing GSUB"'
  );

  // We can also verify that the result is a valid font and contains only our clean lookups.
  // We restore original parse before parsing the result.
  opentype.parse = originalParse;
  
  const parsedFont = opentype.parse(result);
  assert.ok(parsedFont, 'Fallback font should be parseable');
  assert.ok(parsedFont.tables.gsub, 'Fallback font should have GSUB table');
  
  // Fallback GSUB should contain 4 lookups (L1, L2, L2_under, L3)
  const gsub = parsedFont.tables.gsub;
  assert.strictEqual(gsub.lookups.length, 6, 'Fallback GSUB should have exactly 6 lookups');
  assert.deepStrictEqual(
    gsub.lookups.map(l => l.lookupType),
    [2, 8, 8, 8, 4, 4],
    'Fallback GSUB lookups should be L1 (2), L_avoid (8), L2 (8), L2_under (8), L3 (4), L3_ignore (4)'
  );
});
