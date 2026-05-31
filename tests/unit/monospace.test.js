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
  assert.strictEqual(droidSep3.advanceWidth, Math.round(droidZeroWidth / 3), 'DroidSansMono sep3 width should be zeroWidth / 3');

  // SF-Mono-Regular patch test
  const sfMonoZeroWidth = sfMonoFont.charToGlyph('0').advanceWidth;
  const patchedSfMonoBuffer = DigitGrouper.patchFont(sfMonoArrayBuffer);
  const patchedSfMonoFont = opentype.parse(patchedSfMonoBuffer);
  const sfMonoSep3 = getGlyphByName(patchedSfMonoFont, 'thsp.sep3');
  assert.ok(sfMonoSep3, 'thsp.sep3 glyph should exist in patched SF-Mono-Regular');
  assert.strictEqual(sfMonoSep3.advanceWidth, Math.round(sfMonoZeroWidth / 3), 'SF-Mono-Regular sep3 width should be zeroWidth / 3');
});
