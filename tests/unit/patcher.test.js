const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('WOFF2 Support', async () => {
    const woff2Buffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.woff2'));
    const arrayBuffer = woff2Buffer.buffer.slice(woff2Buffer.byteOffset, woff2Buffer.byteOffset + woff2Buffer.byteLength);

    const patchedBuffer = await DigitGrouper.patchFontAsync(arrayBuffer);

    const view = new DataView(patchedBuffer);
    const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));

    let parseBuffer = patchedBuffer;
    if (signature === 'wOF2') {
        const wawoff2 = require('wawoff2');
        const decompressed = await wawoff2.decompress(new Uint8Array(patchedBuffer));
        parseBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
    }

    const font = opentype.parse(parseBuffer);
    assert.ok(font, 'WOFF2 patched and result is a valid font.');
    assert.strictEqual(signature, 'wOF2', 'Output is still WOFF2.');
});

test('Robust Merging & Rule Verification', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    
    // Original GPOS
    const originalGPOSLookupTypes = originalFont.tables.gpos ? originalFont.tables.gpos.lookups.map(l => l.lookupType) : [];
    
    // Original GSUB
    const originalGSUBLookupTypes = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.map(l => l.lookupType) : [];

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    const patchedFont = opentype.parse(patchedBuffer);

    // 1. Verify GPOS is preserved exactly
    const gpos = patchedFont.tables.gpos;
    const patchedGPOSLookupTypes = gpos ? gpos.lookups.map(l => l.lookupType) : [];
    assert.deepStrictEqual(patchedGPOSLookupTypes, originalGPOSLookupTypes, 'GPOS lookup types mismatch!');

    // 2. Verify GSUB is merged robustly and has our new lookups
    const gsub = patchedFont.tables.gsub;
    const patchedGSUBLookupTypes = gsub ? gsub.lookups.map(l => l.lookupType) : [];

    // All original GSUB lookups should be at the beginning
    const preservedGSUBTypes = patchedGSUBLookupTypes.slice(0, originalGSUBLookupTypes.length);
    assert.deepStrictEqual(preservedGSUBTypes, originalGSUBLookupTypes, 'Original GSUB lookups not preserved at start!');

    // We added 4 lookups: Type 2, Type 8, Type 8, Type 4
    const addedTypes = patchedGSUBLookupTypes.slice(originalGSUBLookupTypes.length);
    assert.deepStrictEqual(addedTypes, [2, 8, 8, 4], 'Added lookup types mismatch!');

    const baseIdx = originalGSUBLookupTypes.length;

    // 3. Verify 'calt' feature in GSUB
    const calt = gsub.features.find(f => f.tag === 'calt');
    assert.ok(calt, "'calt' feature missing in GSUB.");

    // Verify it links to our 3 lookups (L1, L2_under, L3) -> (baseIdx, baseIdx+2, baseIdx+3) (default underscore grouping)
    const expectedCaltIndexes = [
        baseIdx,
        baseIdx + 2,
        baseIdx + 3
    ];
    
    const caltLookupIndexes = calt.feature.lookupListIndexes;
    const caltLastThree = caltLookupIndexes.slice(-3);
    assert.deepStrictEqual(caltLastThree, expectedCaltIndexes, `'calt' feature should end with lookup indexes ${expectedCaltIndexes}`);

    // 3b. Verify 'dgsp' feature in GSUB
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.ok(dgsp, "'dgsp' feature missing in GSUB.");

    // Verify it links to our 3 lookups (L1, L2, L3) -> (baseIdx, baseIdx+1, baseIdx+3) (space grouping)
    const expectedDgspIndexes = [
        baseIdx,
        baseIdx + 1,
        baseIdx + 3
    ];
    const dgspLookupIndexes = dgsp.feature.lookupListIndexes;
    const dgspLastThree = dgspLookupIndexes.slice(-3);
    assert.deepStrictEqual(dgspLastThree, expectedDgspIndexes, `'dgsp' feature should end with lookup indexes ${expectedDgspIndexes}`);

    // 3c. Verify 'dgun' feature is NOT present in GSUB
    const dgun = gsub.features.find(f => f.tag === 'dgun');
    assert.strictEqual(dgun, undefined, "'dgun' feature should not be present in GSUB.");

    // 4. Verify Lookup Type 8 structure for space (lookup2)
    const chainLookupSpace = gsub.lookups[baseIdx + 1];
    assert.strictEqual(chainLookupSpace.lookupType, 8, `Expected Lookup Type 8 for space, found ${chainLookupSpace.lookupType}`);

    const subtableSpace = chainLookupSpace.subtables[0];
    assert.ok(subtableSpace.lookaheadCoverage && subtableSpace.lookaheadCoverage.length === 5, 'Expected 5 lookahead coverages for space');
    
    const expectedSpaceId = originalFont.glyphs.length + 1;
    assert.deepStrictEqual(subtableSpace.substitutes, [expectedSpaceId], `Expected space lookup to substitute to ${expectedSpaceId} (thsp.sep3)`);

    // 4b. Verify Lookup Type 8 structure for underscore (lookup2_underscore)
    const chainLookupUnder = gsub.lookups[baseIdx + 2];
    assert.strictEqual(chainLookupUnder.lookupType, 8, `Expected Lookup Type 8 for underscore, found ${chainLookupUnder.lookupType}`);

    const subtableUnder = chainLookupUnder.subtables[0];
    assert.ok(subtableUnder.lookaheadCoverage && subtableUnder.lookaheadCoverage.length === 5, 'Expected 5 lookahead coverages for underscore');
    
    const expectedUnderId = originalFont.glyphs.length + 2;
    assert.deepStrictEqual(subtableUnder.substitutes, [expectedUnderId], `Expected underscore lookup to substitute to ${expectedUnderId} (thsp.sep3_underscore)`);
});

test('Custom Options Verification', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    const originalGSUBLookupTypes = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.map(l => l.lookupType) : [];
    const baseIdx = originalGSUBLookupTypes.length;

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, {
        features: {
            space: 'calt',
            underscore: 'dgun'
        }
    });
    const patchedFont = opentype.parse(patchedBuffer);
    const gsub = patchedFont.tables.gsub;

    // Verify 'calt' (linked to space)
    const calt = gsub.features.find(f => f.tag === 'calt');
    assert.ok(calt, "'calt' feature missing in GSUB under custom options.");
    
    const expectedCaltIndexes = [baseIdx, baseIdx + 1, baseIdx + 3];
    const caltLastThree = calt.feature.lookupListIndexes.slice(-3);
    assert.deepStrictEqual(caltLastThree, expectedCaltIndexes, `(custom options) 'calt' should end with ${expectedCaltIndexes}`);

    // Verify 'dgun' (linked to underscore)
    const dgun = gsub.features.find(f => f.tag === 'dgun');
    assert.ok(dgun, "'dgun' feature missing in GSUB under custom options.");
    
    const expectedDgunIndexes = [baseIdx, baseIdx + 2, baseIdx + 3];
    const dgunLastThree = dgun.feature.lookupListIndexes.slice(-3);
    assert.deepStrictEqual(dgunLastThree, expectedDgunIndexes, `(custom options) 'dgun' should end with ${expectedDgunIndexes}`);

    // Verify 'dgsp' is not present
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.strictEqual(dgsp, undefined, "(custom options) 'dgsp' should not be present.");
});
