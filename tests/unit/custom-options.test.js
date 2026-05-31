const assert = require('node:assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Custom Options: Disabling Features', async (t) => {
  const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
  const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

  await t.test('Disable space grouping (space: null)', () => {
    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, {
      features: {
        space: null,
        underscore: 'calt' // default
      }
    });
    const font = opentype.parse(patchedBuffer);
    const gsub = font.tables.gsub;

    // 'dgsp' should not be present
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.strictEqual(dgsp, undefined, "'dgsp' should be absent when space is null");

    // 'calt' should still be present
    const calt = gsub.features.find(f => f.tag === 'calt');
    assert.ok(calt, "'calt' should be present when underscore is enabled");
  });

  await t.test('Disable underscore grouping (underscore: null)', () => {
    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, {
      features: {
        space: 'dgsp', // default
        underscore: null
      }
    });
    const font = opentype.parse(patchedBuffer);
    const gsub = font.tables.gsub;

    // 'calt' should not be present
    const calt = gsub.features.find(f => f.tag === 'calt');
    assert.strictEqual(calt, undefined, "'calt' should be absent when underscore is null");

    // 'dgsp' should still be present
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.ok(dgsp, "'dgsp' should be present when space is enabled");
  });

  await t.test('Disable both groupings (space: null, underscore: null)', () => {
    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, {
      features: {
        space: null,
        underscore: null
      }
    });
    const font = opentype.parse(patchedBuffer);
    const gsub = font.tables.gsub;

    // Both should be absent (assuming they were not in the original font, 
    // Roboto-Regular doesn't have 'dgsp', but might have 'calt'.
    // If original font had 'calt', we should make sure it wasn't mutated or we didn't add our lookups to it.
    // Actually, Roboto-Regular *does* have 'calt'.
    // In patcher.test.js: "calt feature should end with lookup indexes..."
    // If we set underscore: null, we should verify that 'calt' doesn't contain our new lookups.
    const originalFont = opentype.parse(arrayBuffer);
    const origCalt = originalFont.tables.gsub.features.find(f => f.tag === 'calt');
    const origCaltLookups = origCalt ? origCalt.feature.lookupListIndexes : [];

    const calt = gsub.features.find(f => f.tag === 'calt');
    const caltLookups = calt ? calt.feature.lookupListIndexes : [];

    // Patched 'calt' should be identical to original 'calt' (no added lookups)
    assert.deepStrictEqual(caltLookups, origCaltLookups, "'calt' should not have new lookups when underscore is disabled");

    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.strictEqual(dgsp, undefined, "'dgsp' should be absent when space is disabled");
  });
});
