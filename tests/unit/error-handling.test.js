const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Error Handling & Parameter Validation', async (t) => {
  
  await t.test('Sync patchFont throws on WOFF2', () => {
    const buffer = new Uint8Array([0x77, 0x4F, 0x46, 0x32, 0, 0, 0, 0]).buffer;
    assert.throws(
      () => DigitGrouper.patchFont(buffer),
      /WOFF2 support requires async processing/
    );
  });

  await t.test('Invalid feature tag length (too short)', () => {
    // We need a valid font buffer to test options validation
    // We can create a minimal valid font using opentype.js
    const font = new opentype.Font({
      familyName: 'Test',
      styleName: 'Regular',
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs: [
        new opentype.Glyph({name: '.notdef', unicode: 0, advanceWidth: 600, path: new opentype.Path()}),
        new opentype.Glyph({name: 'zero', unicode: 48, advanceWidth: 600, path: new opentype.Path()}) // needs at least one digit to not fail on "no digits"
      ]
    });
    const buffer = font.toArrayBuffer();

    assert.throws(
      () => DigitGrouper.patchFont(buffer, { features: { space: 'abc' } }),
      /Invalid OpenType feature tag: "abc". Must be exactly 4 characters./
    );
  });

  await t.test('Invalid feature tag length (too long)', () => {
    const font = new opentype.Font({
      familyName: 'Test',
      styleName: 'Regular',
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs: [
        new opentype.Glyph({name: '.notdef', unicode: 0, advanceWidth: 600, path: new opentype.Path()}),
        new opentype.Glyph({name: 'zero', unicode: 48, advanceWidth: 600, path: new opentype.Path()})
      ]
    });
    const buffer = font.toArrayBuffer();

    assert.throws(
      () => DigitGrouper.patchFont(buffer, { features: { underscore: 'abcde' } }),
      /Invalid OpenType feature tag: "abcde". Must be exactly 4 characters./
    );
  });

  await t.test('Font with no digits is skipped gracefully', () => {
    const font = new opentype.Font({
      familyName: 'NoDigits',
      styleName: 'Regular',
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs: [
        new opentype.Glyph({name: '.notdef', unicode: 0, advanceWidth: 600, path: new opentype.Path()}),
        new opentype.Glyph({name: 'space', unicode: 32, advanceWidth: 600, path: new opentype.Path()})
      ]
    });
    const buffer = font.toArrayBuffer();

    const result = DigitGrouper.patchFont(buffer);
    assert.strictEqual(result.byteLength, buffer.byteLength, 'Returned buffer size should match original');
    const originalView = new Uint8Array(buffer);
    const resultView = new Uint8Array(result);
    for (let i = 0; i < originalView.length; i++) {
        assert.strictEqual(resultView[i], originalView[i], 'Buffer bytes must be identical');
    }
  });
});
