const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');
const WriterUtils = require('../../writer-utils.js');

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

test('Supplemental compatibility: Roboto-Black.ttf preserves hinting and outlines format', (t) => {
  const fontPath = path.join(__dirname, '../../test_fonts/srcfonts/Roboto-Black.ttf');
  if (!fs.existsSync(fontPath)) return t.skip(`optional font fixture not installed: ${fontPath}`);
  const buffer = fs.readFileSync(fontPath);
  const originalArrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

  const originalFont = opentype.parse(originalArrayBuffer);
  assert.strictEqual(originalFont.outlinesFormat, 'truetype', 'Original font should be TrueType');

  const originalTags = getSfntTableTags(originalArrayBuffer);
  assert.ok(originalTags.includes('cvt '), 'Original font should contain "cvt " table');
  assert.ok(originalTags.includes('fpgm'), 'Original font should contain "fpgm" table');
  assert.ok(originalTags.includes('prep'), 'Original font should contain "prep" table');

  // Patch font
  const patchedArrayBuffer = DigitGrouper.patchFont(originalArrayBuffer);
  const patchedFont = opentype.parse(patchedArrayBuffer);

  // Assert it did not fallback to CFF or loose outlines format
  assert.strictEqual(patchedFont.outlinesFormat, 'truetype', 'Patched font should retain TrueType outlines format');

  // Assert hinting tables are retained in patched font SFNT header
  const patchedTags = getSfntTableTags(patchedArrayBuffer);
  assert.ok(patchedTags.includes('cvt '), 'Patched font should retain "cvt " table');
  assert.ok(patchedTags.includes('fpgm'), 'Patched font should retain "fpgm" table');
  assert.ok(patchedTags.includes('prep'), 'Patched font should retain "prep" table');

  // Verify digit grouping GSUB rules are present
  const gsub = patchedFont.tables.gsub;
  assert.ok(gsub, 'Patched font should contain GSUB table');

  // Verify reqFeatureIndex is preserved (not corrupted to 0)
  const latnScript = gsub.scripts.find(s => s.tag === 'latn');
  if (latnScript && latnScript.script.defaultLangSys) {
      assert.strictEqual(latnScript.script.defaultLangSys.reqFeatureIndex, 65535, 'latn defaultLangSys reqFeatureIndex should be 65535');
  }
  const dfltScript = gsub.scripts.find(s => s.tag === 'DFLT');
  if (dfltScript && dfltScript.script.defaultLangSys) {
      assert.strictEqual(dfltScript.script.defaultLangSys.reqFeatureIndex, 65535, 'DFLT defaultLangSys reqFeatureIndex should be 65535');
  }

  const calt = gsub.features.find(f => f.tag === 'calt');
  assert.ok(calt, "'calt' feature missing in GSUB");

  const dgsp = gsub.features.find(f => f.tag === 'dgsp');
  assert.ok(dgsp, "'dgsp' feature missing in GSUB");
});

test('Roboto-subset.woff2 patching preserves shared lookup tables and parses successfully', async () => {
  const fontPath = path.join(__dirname, '../../test_fonts/roboto-subset.woff2');
  const buffer = fs.readFileSync(fontPath);
  const originalArrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

  // Since it is WOFF2, we must use patchFontAsync!
  const patchedArrayBuffer = await DigitGrouper.patchFontAsync(originalArrayBuffer);
  
  // Verify that opentype.js can parse the patched font successfully
  // without throwing any Coverage format / offset parsing errors!
  const patchedFont = opentype.parse(patchedArrayBuffer);
  assert.ok(patchedFont, 'Patched font should parse successfully');
  
  // Verify variable font tables directly from the compiled binary
  const parsed = WriterUtils.parseSfntDirectory(patchedArrayBuffer);
  assert.ok(parsed, 'Should parse SFNT directory successfully');
  
  const gvarEntry = parsed.tableMap['gvar'];
  assert.ok(gvarEntry, 'gvar table should be preserved');
  
  const gvarView = new DataView(patchedArrayBuffer, gvarEntry.offset, gvarEntry.length);
  const gvarGlyphCount = gvarView.getUint16(12);
  assert.strictEqual(gvarGlyphCount, patchedFont.glyphs.length, 'gvar glyphCount should match total glyphs count');
  
  assert.ok(!parsed.tableMap['HVAR'], 'HVAR table should be stripped');
  assert.ok(!parsed.tableMap['MVAR'], 'MVAR table should be stripped');
  assert.ok(!parsed.tableMap['VVAR'], 'VVAR table should be stripped');

  assert.ok(patchedFont.tables.gsub, 'Patched font should contain GSUB table');
  
  const gsub = patchedFont.tables.gsub;
  assert.ok(gsub.lookups.length > 0, 'Patched font should have lookup tables');
  
  const calt = gsub.features.find(f => f.tag === 'calt');
  assert.ok(calt, 'calt feature should be present in GSUB');
  
  const dgsp = gsub.features.find(f => f.tag === 'dgsp');
  assert.ok(dgsp, 'dgsp feature should be present in GSUB');
});
