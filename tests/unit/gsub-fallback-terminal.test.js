const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Supplemental compatibility: SF Pro GSUB fallback under terminal mode', async (t) => {
  const originalParse = opentype.parse;
  
  t.after(() => {
    opentype.parse = originalParse;
  });

  const fontPath = path.join(__dirname, '../../test_fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_semibold-italic.ttf');
  if (!fs.existsSync(fontPath)) return t.skip(`optional proprietary fixture not installed: ${fontPath}`);
  const realBuffer = fs.readFileSync(fontPath);
  const realArrayBuffer = realBuffer.buffer.slice(realBuffer.byteOffset, realBuffer.byteOffset + realBuffer.byteLength);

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

  const warnMock = t.mock.method(console, 'warn', () => {});

  const dummyBuffer = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
  
  // This should not throw/crash!
  const result = DigitGrouper.patchFont(dummyBuffer, { terminal: true });
  assert.ok(result, 'Patch should succeed despite GSUB merge failure');
  assert.ok(result.byteLength > 0, 'Resulting buffer should be non-empty');

  opentype.parse = originalParse;
  
  const parsedFont = opentype.parse(result);
  assert.ok(parsedFont, 'Fallback font should be parseable');
  assert.ok(parsedFont.tables.gsub, 'Fallback font should have GSUB table');
  
  const gsub = parsedFont.tables.gsub;
  // Should have 6 standard lookups + 7 pinch lookups = 13 lookups total
  assert.strictEqual(gsub.lookups.length, 13, 'Fallback GSUB should have exactly 13 lookups');
});
