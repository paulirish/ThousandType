const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Supplemental compatibility: CFF OTF font patching structures', (t) => {
  const fontPath = path.join(__dirname, '../../test_fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf');
  
  // If the font doesn't exist (e.g. in a thin checkout, though it should be there), skip
  if (!fs.existsSync(fontPath)) {
    return t.skip(`optional proprietary fixture not installed: ${fontPath}`);
  }

  const buffer = fs.readFileSync(fontPath);
  const originalArrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  
  // 1. Verify original font outlinesFormat is cff
  const originalFont = opentype.parse(originalArrayBuffer);
  assert.strictEqual(originalFont.outlinesFormat, 'cff', 'Original font should be CFF');
  
  // 2. Patch font
  const patchedArrayBuffer = DigitGrouper.patchFont(originalArrayBuffer);
  
  // 3. Parse patched buffer
  const patchedFont = opentype.parse(patchedArrayBuffer);
  
  // 4. Assertions
  assert.strictEqual(patchedFont.outlinesFormat, 'cff', 'Patched font should retain CFF outlines format');
  
  // Verify new glyphs exist in the patched font
  const glyphNames = [];
  for (let i = 0; i < patchedFont.glyphs.length; i++) {
    glyphNames.push(patchedFont.glyphs.get(i).name);
  }
  assert.ok(glyphNames.includes('thsp.capture3'), 'Patched font should contain thsp.capture3 glyph');
  assert.ok(glyphNames.includes('thsp.sep3'), 'Patched font should contain thsp.sep3 glyph');
  assert.ok(glyphNames.includes('thsp.sep3_underscore'), 'Patched font should contain thsp.sep3_underscore glyph');

  // Verify CFF table is present and has correct FontBBox
  assert.ok(patchedFont.tables.cff, 'Patched font should contain CFF table');
  
  const cff = patchedFont.tables.cff;
  assert.ok(cff.topDict, 'CFF table should have topDict');
  assert.ok(cff.topDict.fontBBox, 'TopDict should have fontBBox');
  
  const fontBBox = cff.topDict.fontBBox;
  const head = patchedFont.tables.head;
  
  assert.deepStrictEqual(
    fontBBox, 
    [head.xMin, head.yMin, head.xMax, head.yMax],
    'CFF FontBBox should match head table bounding box'
  );
});
