const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Supplemental compatibility: terminal mode patches Droid Sans Mono and SF Mono', (t) => {
  const requiredFixtures = [
    path.join(__dirname, '../../test_fonts/srcfonts/DroidSansMono.ttf'),
    path.join(__dirname, '../../test_fonts/srcfonts/SF Mono/SF-Mono-Regular.otf')
  ];
  const missingFixture = requiredFixtures.find(fixture => !fs.existsSync(fixture));
  if (missingFixture) return t.skip(`optional font fixture not installed: ${missingFixture}`);
  const getGlyphByName = (font, name) => {
    for (let i = 0; i < font.glyphs.length; i++) {
      const g = font.glyphs.get(i);
      if (g.name === name) return g;
    }
    return null;
  };

  // 1. TTF Monospace font: DroidSansMono
  const droidPath = path.join(__dirname, '../../test_fonts/srcfonts/DroidSansMono.ttf');
  const droidBuffer = fs.readFileSync(droidPath);
  const droidArrayBuffer = droidBuffer.buffer.slice(droidBuffer.byteOffset, droidBuffer.byteOffset + droidBuffer.byteLength);
  const droidFont = opentype.parse(droidArrayBuffer);
  
  const droidZeroWidth = droidFont.charToGlyph('0').advanceWidth;
  const droidGapSize = Math.round(droidZeroWidth / 3);

  console.log('Patching DroidSansMono with terminal option...');
  const patchedDroidBuffer = DigitGrouper.patchFont(droidArrayBuffer, { terminal: true });
  const patchedDroidFont = opentype.parse(patchedDroidBuffer);

  // Assert thsp.sep3 width is 0
  const droidSep3 = getGlyphByName(patchedDroidFont, 'thsp.sep3');
  assert.ok(droidSep3, 'thsp.sep3 glyph should exist');
  assert.strictEqual(droidSep3.advanceWidth, 0, 'DroidSansMono sep3 width should be 0 in terminal mode');

  // Assert GPOS has no pinch lookups (or GPOS is absent)
  if (patchedDroidFont.tables.gpos) {
    // If GPOS exists, make sure there are no lookups that do digit pinching.
    // The regular monospace patch creates 3 lookups (2 SinglePos and 1 Contextual).
    // In terminal mode, we should not have those.
    const lookups = patchedDroidFont.tables.gpos.lookups || [];
    const hasPinchLookup = lookups.some(l => {
      // Look for lookup type 1 that has expected droid gap size
      if (l.lookupType === 1) {
        return l.subtables.some(s => s.value && (s.value.xPlacement === droidGapSize || s.value.xPlacement === Math.round(droidGapSize / 2)));
      }
      return false;
    });
    assert.strictEqual(hasPinchLookup, false, 'Should not have GPOS pinch lookups in terminal mode');
  }

  // Assert we have duplicated shifted glyphs
  const shifts = {
    'lf_1_4': -Math.round(droidGapSize / 4),
    'lf_1_2': -Math.round(droidGapSize / 2),
    'lf_3_4': -Math.round(droidGapSize * 3 / 4),
    'lf_1_1': -droidGapSize,
    'rt_1_1': droidGapSize,
    'rt_2_3': Math.round(droidGapSize * 2 / 3),
    'rt_1_3': Math.round(droidGapSize / 3),
    'rt_1_2': Math.round(droidGapSize / 2)
  };

  const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

  // Check a few shifted glyphs
  const zero_lf_1_4 = getGlyphByName(patchedDroidFont, 'zero.lf_1_4');
  assert.ok(zero_lf_1_4, 'zero.lf_1_4 glyph should exist');
  assert.strictEqual(zero_lf_1_4.advanceWidth, droidZeroWidth, 'Shifted glyph advanceWidth should match original');
  
  // Verify path is shifted or composite glyph is shifted
  // In opentype.js, composite glyphs are resolved to paths.
  // The x-coordinates should be shifted.
  const originalZero = droidFont.charToGlyph('0');
  const origPath = originalZero.getPath(0, 0, 72);
  const shiftedPath = zero_lf_1_4.getPath(0, 0, 72);
  
  // Compare bounding box of path
  const origBbox = origPath.getBoundingBox();
  const shiftedBbox = shiftedPath.getBoundingBox();
  
  const dx = shifts['lf_1_4'];
  const scale = 72 / droidFont.unitsPerEm; // getPath scales by fontSize/unitsPerEm
  const expectedDx = dx * scale;
  
  assert.ok(Math.abs((shiftedBbox.x1 - origBbox.x1) - expectedDx) < 0.1, `Shift xMin mismatch: expected ${expectedDx}, got ${shiftedBbox.x1 - origBbox.x1}`);

  // Assert GSUB has lookups for shifts
  assert.ok(patchedDroidFont.tables.gsub, 'GSUB table should exist');
  
  // 2. OTF Monospace font: SF-Mono-Regular
  const sfMonoPath = path.join(__dirname, '../../test_fonts/srcfonts/SF Mono/SF-Mono-Regular.otf');
  const sfMonoBuffer = fs.readFileSync(sfMonoPath);
  const sfMonoArrayBuffer = sfMonoBuffer.buffer.slice(sfMonoBuffer.byteOffset, sfMonoBuffer.byteOffset + sfMonoBuffer.byteLength);
  const sfMonoFont = opentype.parse(sfMonoArrayBuffer);
  
  const sfMonoZeroWidth = sfMonoFont.charToGlyph('0').advanceWidth;
  const sfMonoGapSize = Math.round(sfMonoZeroWidth / 3);

  console.log('Patching SF-Mono-Regular with terminal option...');
  const patchedSfMonoBuffer = DigitGrouper.patchFont(sfMonoArrayBuffer, { terminal: true });
  const patchedSfMonoFont = opentype.parse(patchedSfMonoBuffer);

  const sfMonoSep3 = getGlyphByName(patchedSfMonoFont, 'thsp.sep3');
  assert.ok(sfMonoSep3, 'thsp.sep3 glyph should exist');
  assert.strictEqual(sfMonoSep3.advanceWidth, 0, 'SF-Mono-Regular sep3 width should be 0 in terminal mode');

  const sf_zero_lf_1_4 = getGlyphByName(patchedSfMonoFont, 'zero.lf_1_4');
  assert.ok(sf_zero_lf_1_4, 'zero.lf_1_4 glyph should exist in SF Mono');
  assert.strictEqual(sf_zero_lf_1_4.advanceWidth, sfMonoZeroWidth, 'Shifted glyph advanceWidth should match original in SF Mono');

  const sfOriginalZero = sfMonoFont.charToGlyph('0');
  const sfOrigPath = sfOriginalZero.getPath(0, 0, 72);
  const sfShiftedPath = sf_zero_lf_1_4.getPath(0, 0, 72);
  
  const sfOrigBbox = sfOrigPath.getBoundingBox();
  const sfShiftedBbox = sfShiftedPath.getBoundingBox();
  
  const sfDx = -Math.round(sfMonoGapSize / 4);
  const sfScale = 72 / sfMonoFont.unitsPerEm;
  const sfExpectedDx = sfDx * sfScale;
  
  assert.ok(Math.abs((sfShiftedBbox.x1 - sfOrigBbox.x1) - sfExpectedDx) < 0.1, `SF Mono Shift xMin mismatch: expected ${sfExpectedDx}, got ${sfShiftedBbox.x1 - sfOrigBbox.x1}`);
});
