const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('isFontMonospaced auto-detection and dynamic gap sizing', () => {
  // 1. Proportional font: Roboto-Regular
  const robotoPath = path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf');
  const robotoBuffer = fs.readFileSync(robotoPath);
  const robotoArrayBuffer = robotoBuffer.buffer.slice(robotoBuffer.byteOffset, robotoBuffer.byteOffset + robotoBuffer.byteLength);
  const robotoFont = opentype.parse(robotoArrayBuffer);
  
  // This might fail initially because DigitGrouper.isFontMonospaced is not defined yet.
  assert.strictEqual(typeof DigitGrouper.isFontMonospaced, 'function', 'isFontMonospaced should be exported');
  assert.strictEqual(DigitGrouper.isFontMonospaced(robotoFont), false, 'Roboto-Regular should not be monospaced');

  // 2. TTF Monospace font: DroidSansMono
  const droidPath = path.join(__dirname, '../../test_fonts/srcfonts/DroidSansMono.ttf');
  const droidBuffer = fs.readFileSync(droidPath);
  const droidArrayBuffer = droidBuffer.buffer.slice(droidBuffer.byteOffset, droidBuffer.byteOffset + droidBuffer.byteLength);
  const droidFont = opentype.parse(droidArrayBuffer);
  
  assert.strictEqual(DigitGrouper.isFontMonospaced(droidFont), true, 'DroidSansMono should be monospaced');

  // 3. OTF Monospace font: SF-Mono-Regular
  const sfMonoPath = path.join(__dirname, '../../test_fonts/srcfonts/SF Mono/SF-Mono-Regular.otf');
  const sfMonoBuffer = fs.readFileSync(sfMonoPath);
  const sfMonoArrayBuffer = sfMonoBuffer.buffer.slice(sfMonoBuffer.byteOffset, sfMonoBuffer.byteOffset + sfMonoBuffer.byteLength);
  const sfMonoFont = opentype.parse(sfMonoArrayBuffer);
  
  assert.strictEqual(DigitGrouper.isFontMonospaced(sfMonoFont), true, 'SF-Mono-Regular should be monospaced');

  // 4. Assert patched monospace fonts have thsp.sep3 advanceWidth equal to Math.round(zeroWidth / 3)
  const getGlyphByName = (font, name) => {
    for (let i = 0; i < font.glyphs.length; i++) {
      const g = font.glyphs.get(i);
      if (g.name === name) return g;
    }
    return null;
  };

  // DroidSansMono patch test
  const droidZeroWidth = droidFont.charToGlyph('0').advanceWidth;
  const patchedDroidBuffer = DigitGrouper.patchFont(droidArrayBuffer);
  const patchedDroidFont = opentype.parse(patchedDroidBuffer);
  const droidSep3 = getGlyphByName(patchedDroidFont, 'thsp.sep3');
  assert.ok(droidSep3, 'thsp.sep3 glyph should exist in patched DroidSansMono');
  assert.strictEqual(droidSep3.advanceWidth, 0, 'DroidSansMono sep3 width should be 0');

  const droidSep3Underscore = getGlyphByName(patchedDroidFont, 'thsp.sep3_underscore');
  assert.ok(droidSep3Underscore, 'thsp.sep3_underscore glyph should exist in patched DroidSansMono');
  assert.strictEqual(droidSep3Underscore.advanceWidth, 0, 'DroidSansMono sep3_underscore width should be 0');

  assert.ok(patchedDroidFont.tables.gpos, 'GPOS table should exist in patched DroidSansMono');
  const droidLookups = patchedDroidFont.tables.gpos.lookups;
  assert.strictEqual(droidLookups.length, 3, 'Should have 3 GPOS lookups');
  assert.strictEqual(droidLookups[0].lookupType, 1, 'Lookup 0 should be SinglePos');
  const expectedDroidGap = Math.round(droidZeroWidth / 3);
  assert.deepEqual(droidLookups[0].subtables[0].value, { xPlacement: expectedDroidGap }, 'Lookup 0 shift should be zeroWidth / 3');
  assert.strictEqual(droidLookups[1].lookupType, 1, 'Lookup 1 should be SinglePos');
  assert.deepEqual(droidLookups[1].subtables[0].value, { xPlacement: Math.round(expectedDroidGap / 2) }, 'Lookup 1 shift should be gap / 2');
  assert.strictEqual(droidLookups[2].lookupType, 8, 'Lookup 2 should be Chaining Contextual');

  // SF-Mono-Regular patch test
  const sfMonoZeroWidth = sfMonoFont.charToGlyph('0').advanceWidth;
  const patchedSfMonoBuffer = DigitGrouper.patchFont(sfMonoArrayBuffer);
  const patchedSfMonoFont = opentype.parse(patchedSfMonoBuffer);
  const sfMonoSep3 = getGlyphByName(patchedSfMonoFont, 'thsp.sep3');
  assert.ok(sfMonoSep3, 'thsp.sep3 glyph should exist in patched SF-Mono-Regular');
  assert.strictEqual(sfMonoSep3.advanceWidth, 0, 'SF-Mono-Regular sep3 width should be 0');

  const sfMonoSep3Underscore = getGlyphByName(patchedSfMonoFont, 'thsp.sep3_underscore');
  assert.ok(sfMonoSep3Underscore, 'thsp.sep3_underscore glyph should exist in patched SF-Mono-Regular');
  assert.strictEqual(sfMonoSep3Underscore.advanceWidth, 0, 'SF-Mono-Regular sep3_underscore width should be 0');

  assert.ok(patchedSfMonoFont.tables.gpos, 'GPOS table should exist in patched SF-Mono-Regular');
  const sfMonoLookups = patchedSfMonoFont.tables.gpos.lookups;
  assert.strictEqual(sfMonoLookups.length, 3, 'Should have 3 GPOS lookups');
  assert.strictEqual(sfMonoLookups[0].lookupType, 1, 'Lookup 0 should be SinglePos');
  const expectedSfGap = Math.round(sfMonoZeroWidth / 3);
  assert.deepEqual(sfMonoLookups[0].subtables[0].value, { xPlacement: expectedSfGap }, 'Lookup 0 shift should be zeroWidth / 3');
  assert.strictEqual(sfMonoLookups[1].lookupType, 1, 'Lookup 1 should be SinglePos');
  assert.deepEqual(sfMonoLookups[1].subtables[0].value, { xPlacement: Math.round(expectedSfGap / 2) }, 'Lookup 1 shift should be gap / 2');
  assert.strictEqual(sfMonoLookups[2].lookupType, 8, 'Lookup 2 should be Chaining Contextual');
});
