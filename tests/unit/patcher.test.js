const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('WOFF2 Support (Default: Bypasses Recompression)', async () => {
    const woff2Buffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.woff2'));
    const arrayBuffer = woff2Buffer.buffer.slice(woff2Buffer.byteOffset, woff2Buffer.byteOffset + woff2Buffer.byteLength);

    const patchedBuffer = await DigitGrouper.patchFontAsync(arrayBuffer);

    const view = new DataView(patchedBuffer);
    const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));

    assert.notStrictEqual(signature, 'wOF2', 'Output is decompressed SFNT (TTF/OTF) by default.');
    
    // Assert it parses directly as a valid OpenType font
    const font = opentype.parse(patchedBuffer);
    assert.ok(font, 'Patched buffer is a valid parsed font directly.');
});

test('WOFF2 Support (With Explicit Recompression)', async () => {
    const woff2Buffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.woff2'));
    const arrayBuffer = woff2Buffer.buffer.slice(woff2Buffer.byteOffset, woff2Buffer.byteOffset + woff2Buffer.byteLength);

    const patchedBuffer = await DigitGrouper.patchFontAsync(arrayBuffer, { recompress: true });

    const view = new DataView(patchedBuffer);
    const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));

    assert.strictEqual(signature, 'wOF2', 'Output is compressed WOFF2 when recompress is true.');

    const wawoff2 = require('wawoff2');
    const decompressed = await wawoff2.decompress(new Uint8Array(patchedBuffer));
    const parseBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);

    const font = opentype.parse(parseBuffer);
    assert.ok(font, 'WOFF2 patched and result is a valid decompressed font.');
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

    // We added 6 lookups: L1 (2), L_avoid (8), L2 (8), L2_under (8), L3 (4), L3_ignore (4)
    const addedTypes = patchedGSUBLookupTypes.slice(originalGSUBLookupTypes.length);
    assert.deepStrictEqual(addedTypes, [2, 8, 8, 8, 4, 4], 'Added lookup types mismatch!');

    const baseIdx = originalGSUBLookupTypes.length;

    // 3. Verify 'calt' feature in GSUB
    const calt = gsub.features.find(f => f.tag === 'calt');
    assert.ok(calt, "'calt' feature missing in GSUB.");

    // Verify it links to our 5 lookups (L1, L_avoid, L2_under, L3, L3_ignore)
    const expectedCaltIndexes = [
        baseIdx,
        baseIdx + 1,
        baseIdx + 3,
        baseIdx + 4,
        baseIdx + 5
    ];
    
    const caltLookupIndexes = calt.feature.lookupListIndexes;
    const caltLastFive = caltLookupIndexes.slice(-5);
    assert.deepStrictEqual(caltLastFive, expectedCaltIndexes, `'calt' feature should end with lookup indexes ${expectedCaltIndexes}`);

    // 3b. Verify 'dgsp' feature in GSUB
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.ok(dgsp, "'dgsp' feature missing in GSUB.");

    // Verify it links to our 5 lookups (L1, L_avoid, L2, L3, L3_ignore)
    const expectedDgspIndexes = [
        baseIdx,
        baseIdx + 1,
        baseIdx + 2,
        baseIdx + 4,
        baseIdx + 5
    ];
    const dgspLookupIndexes = dgsp.feature.lookupListIndexes;
    const dgspLastFive = dgspLookupIndexes.slice(-5);
    assert.deepStrictEqual(dgspLastFive, expectedDgspIndexes, `'dgsp' feature should end with lookup indexes ${expectedDgspIndexes}`);

    // 3c. Verify 'dgun' feature is NOT present in GSUB
    const dgun = gsub.features.find(f => f.tag === 'dgun');
    assert.strictEqual(dgun, undefined, "'dgun' feature should not be present in GSUB.");

    // 4. Verify Lookup Type 8 structure for space (lookup2)
    const chainLookupSpace = gsub.lookups[baseIdx + 2];
    assert.strictEqual(chainLookupSpace.lookupType, 8, `Expected Lookup Type 8 for space, found ${chainLookupSpace.lookupType}`);

    const subtableSpace = chainLookupSpace.subtables[0];
    assert.ok(subtableSpace.lookaheadCoverage && subtableSpace.lookaheadCoverage.length === 5, 'Expected 5 lookahead coverages for space');
    
    const expectedSpaceId = originalFont.glyphs.length + 1;
    assert.deepStrictEqual(subtableSpace.substitutes, [expectedSpaceId], `Expected space lookup to substitute to ${expectedSpaceId} (thsp.sep3)`);

    // 4b. Verify Lookup Type 8 structure for underscore (lookup2_underscore)
    const chainLookupUnder = gsub.lookups[baseIdx + 3];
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
    
    const expectedCaltIndexes = [baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 4, baseIdx + 5];
    const caltLastFive = calt.feature.lookupListIndexes.slice(-5);
    assert.deepStrictEqual(caltLastFive, expectedCaltIndexes, `(custom options) 'calt' should end with ${expectedCaltIndexes}`);

    // Verify 'dgun' (linked to underscore)
    const dgun = gsub.features.find(f => f.tag === 'dgun');
    assert.ok(dgun, "'dgun' feature missing in GSUB under custom options.");
    
    const expectedDgunIndexes = [baseIdx, baseIdx + 1, baseIdx + 3, baseIdx + 4, baseIdx + 5];
    const dgunLastFive = dgun.feature.lookupListIndexes.slice(-5);
    assert.deepStrictEqual(dgunLastFive, expectedDgunIndexes, `(custom options) 'dgun' should end with ${expectedDgunIndexes}`);

    // Verify 'dgsp' is not present
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');
    assert.strictEqual(dgsp, undefined, "(custom options) 'dgsp' should not be present.");
});

test('Rename Suffix option (renameSuffix) renames font family, full name, and PostScript name', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    const platform = originalFont.names.windows ? 'windows' : (originalFont.names.macintosh ? 'macintosh' : 'unicode');
    
    const origFamily = originalFont.names[platform].fontFamily.en;
    const origFull = originalFont.names[platform].fullName.en;
    const origPostScript = originalFont.names[platform].postScriptName.en;

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, { renameSuffix: 'TT' });
    const patchedFont = opentype.parse(patchedBuffer);

    const targetNames = patchedFont.names[platform];
    assert.strictEqual(targetNames.fontFamily.en, origFamily + ' TT', `${platform} fontFamily should be renamed`);
    assert.strictEqual(targetNames.fullName.en, origFull.replace(origFamily, origFamily + ' TT'), `${platform} fullName should be renamed`);
    
    let expectedPostScript;
    if (origPostScript.includes('-')) {
        const parts = origPostScript.split('-');
        parts[0] = parts[0] + 'TT';
        expectedPostScript = parts.join('-');
    } else {
        expectedPostScript = origPostScript + 'TT';
    }
    assert.strictEqual(targetNames.postScriptName.en, expectedPostScript, `${platform} postScriptName should be renamed`);
});
