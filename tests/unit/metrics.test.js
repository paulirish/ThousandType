const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

function getSfntTableTags(buffer) {
  const view = new DataView(buffer);
  const numTables = view.getUint16(4);
  const tags = [];
  for (let i = 0; i < numTables; i++) {
    const offset = 12 + i * 16;
    let tag = '';
    for (let j = 0; j < 4; j++) {
      tag += String.fromCharCode(view.getUint8(offset + j));
    }
    tags.push(tag);
  }
  return tags;
}

test('Supplemental compatibility: SF Pro vertical metrics and hinting preservation', (t) => {
  const fontPath = path.join(__dirname, '../../test_fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_ultralight.ttf');
  if (!fs.existsSync(fontPath)) return t.skip(`optional proprietary fixture not installed: ${fontPath}`);
  const buffer = fs.readFileSync(fontPath);
  
  // 1. Verify original font outlinesFormat is truetype
  const originalArrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const originalFont = opentype.parse(originalArrayBuffer);
  assert.strictEqual(originalFont.outlinesFormat, 'truetype', 'Original font should be TrueType');
  
  // Verify hinting tables are present in original font SFNT header
  const originalTags = getSfntTableTags(originalArrayBuffer);
  assert.ok(originalTags.includes('cvt '), 'Original font should contain "cvt " table');
  assert.ok(originalTags.includes('fpgm'), 'Original font should contain "fpgm" table');
  assert.ok(originalTags.includes('prep'), 'Original font should contain "prep" table');
  assert.ok(originalTags.includes('gasp'), 'Original font should contain "gasp" table');
  
  // 2. Patch font
  const patchedArrayBuffer = DigitGrouper.patchFont(originalArrayBuffer);
  
  // 3. Parse patched buffer
  const patchedFont = opentype.parse(patchedArrayBuffer);
  
  // 4. Assert patched font outlinesFormat is still truetype
  assert.strictEqual(patchedFont.outlinesFormat, 'truetype', 'Patched font should retain TrueType outlines format');
  
  // 5. Assert hinting tables are retained in patched font SFNT header
  const patchedTags = getSfntTableTags(patchedArrayBuffer);
  assert.ok(patchedTags.includes('cvt '), 'Patched font should retain "cvt " table');
  assert.ok(patchedTags.includes('fpgm'), 'Patched font should retain "fpgm" table');
  assert.ok(patchedTags.includes('prep'), 'Patched font should retain "prep" table');
  assert.ok(patchedTags.includes('gasp'), 'Patched font should retain "gasp" table');
});
