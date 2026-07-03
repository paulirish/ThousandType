const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Date Avoidance (YYYYMMDD)', async () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    const patchedFont = opentype.parse(patchedBuffer);

    // 1. Verify that thsp.ignore_capture glyph exists
    const glyphNames = patchedFont.glyphNames.names;
    assert.ok(glyphNames.includes('thsp.ignore_capture'), 'Patched font should contain thsp.ignore_capture glyph');
    const ignoreCaptureIndex = patchedFont.charToGlyphIndex('thsp.ignore_capture'); // Wait, charToGlyphIndex takes glyph name too? No, it's for char.
    // Let's find index of glyph in font.glyphs
    let ignoreCaptureGlyphIndex = -1;
    for (let i = 0; i < patchedFont.glyphs.length; i++) {
        if (patchedFont.glyphs.get(i).name === 'thsp.ignore_capture') {
            ignoreCaptureGlyphIndex = i;
            break;
        }
    }
    assert.notStrictEqual(ignoreCaptureGlyphIndex, -1, 'thsp.ignore_capture glyph should be in the font glyphs list');

    // Verify it has width 0
    const ignoreCaptureGlyph = patchedFont.glyphs.get(ignoreCaptureGlyphIndex);
    assert.strictEqual(ignoreCaptureGlyph.advanceWidth, 0, 'thsp.ignore_capture should have advance width 0');

    // 2. Verify lookups in GSUB
    const gsub = patchedFont.tables.gsub;
    assert.ok(gsub, 'GSUB table should exist');
    
    // We had 4 lookups originally in patcher.test.js. 
    // Now we should have 6 added lookups (L1, L_avoid, L2, L2_under, L3, L3_ignore).
    // Original Roboto-Regular has 12 lookups (or some number).
    const originalFont = opentype.parse(arrayBuffer);
    const originalLookupsCount = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.length : 0;

    // Added lookups:
    // L1 (Type 2) -> index originalLookupsCount
    // L_avoid (Type 8) -> index originalLookupsCount + 1
    // L2 (Type 8) -> index originalLookupsCount + 2
    // L2_under (Type 8) -> index originalLookupsCount + 3
    // L3 (Type 4) -> index originalLookupsCount + 4
    // L3_ignore (Type 4) -> index originalLookupsCount + 5
    // Wait, let's verify if the order of added lookups matches this.
    // Let's check lookup types:
    const addedLookups = gsub.lookups.slice(originalLookupsCount);
    // Added types: [2, 8, 8, 8, 4, 4]
    const addedTypes = addedLookups.map(l => l.lookupType);
    assert.deepStrictEqual(addedTypes, [2, 8, 8, 8, 4, 4], 'Added lookup types mismatch!');

    // L_avoid (Type 8) should be at originalLookupsCount + 1
    const lAvoid = addedLookups[1];
    assert.strictEqual(lAvoid.lookupType, 8, 'l_avoid should be lookup type 8');
    
    // Let's verify that lAvoid contains some rules (we can inspect its structure).
    // Lookup Type 8 has reverse chaining contextual single substitution subtables.
    // 10 for YYYYMMDD + 6 for 4-digit years = 16
    assert.strictEqual(lAvoid.subtables.length, 16, 'l_avoid should have 16 subtables');
    const captureId = patchedFont.glyphNames.names.indexOf('thsp.capture3');
    const ignoreCaptureId = patchedFont.glyphNames.names.indexOf('thsp.ignore_capture');
    
    assert.deepStrictEqual(lAvoid.subtables[0].substitutes, [captureId], 'Rule 1 should be NOOP');
    assert.deepStrictEqual(lAvoid.subtables[1].substitutes, [captureId], 'Rule 2 should be NOOP');
    assert.deepStrictEqual(lAvoid.subtables[2].substitutes, [ignoreCaptureId], 'Rule 3 should substitute to ignore capture');
    assert.deepStrictEqual(lAvoid.subtables[3].substitutes, [ignoreCaptureId], 'Rule 4 should substitute to ignore capture');

    // Verify L3_ignore (Type 4) is at originalLookupsCount + 5
    const l3Ignore = addedLookups[5];
    assert.strictEqual(l3Ignore.lookupType, 4, 'l3_ignore should be lookup type 4');

    // 3. Verify 'calt' and 'dgsp' link to new lookups.
    // calt: [L1, L_avoid, L2_under, L3, L3_ignore]
    // dgsp: [L1, L_avoid, L2, L3, L3_ignore]
    const calt = gsub.features.find(f => f.tag === 'calt');
    const dgsp = gsub.features.find(f => f.tag === 'dgsp');

    const baseIdx = originalLookupsCount;
    const expectedCaltIndexes = [
        baseIdx,      // L1
        baseIdx + 1,  // L_avoid
        baseIdx + 3,  // L2_under
        baseIdx + 4,  // L3
        baseIdx + 5   // L3_ignore
    ];
    const expectedDgspIndexes = [
        baseIdx,      // L1
        baseIdx + 1,  // L_avoid
        baseIdx + 2,  // L2
        baseIdx + 4,  // L3
        baseIdx + 5   // L3_ignore
    ];

    const caltLastFive = calt.feature.lookupListIndexes.slice(-5);
    assert.deepStrictEqual(caltLastFive, expectedCaltIndexes, `'calt' feature should end with lookup indexes ${expectedCaltIndexes}`);

    const dgspLastFive = dgsp.feature.lookupListIndexes.slice(-5);
    assert.deepStrictEqual(dgspLastFive, expectedDgspIndexes, `'dgsp' feature should end with lookup indexes ${expectedDgspIndexes}`);
});

test('4-Digit Number Avoidance (ALL)', async () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    const patchedFont = opentype.parse(patchedBuffer);

    const gsub = patchedFont.tables.gsub;
    assert.ok(gsub, 'GSUB table should exist');

    const originalFont = opentype.parse(arrayBuffer);
    const originalLookupsCount = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.length : 0;
    const addedLookups = gsub.lookups.slice(originalLookupsCount);

    // L_avoid (Type 8) should be at originalLookupsCount + 1
    const lAvoid = addedLookups[1];
    assert.strictEqual(lAvoid.lookupType, 8, 'l_avoid should be lookup type 8');

    // 8-digit rules (10) + 4-digit rules (6) = 16 subtables
    assert.strictEqual(lAvoid.subtables.length, 16, 'l_avoid should have 16 subtables (10 for YYYYMMDD + 6 for all 4-digit numbers)');

    const captureId = patchedFont.glyphNames.names.indexOf('thsp.capture3');
    const ignoreCaptureId = patchedFont.glyphNames.names.indexOf('thsp.ignore_capture');

    // Rule 10: 4-digit Boundary Guard (digit before dddd) -> NOOP
    assert.deepStrictEqual(lAvoid.subtables[10].substitutes, [captureId], 'Rule 11 (Boundary Guard) should be NOOP');

    // Rule 11: 4-digit Boundary Guard (digit after dddd) -> NOOP
    assert.deepStrictEqual(lAvoid.subtables[11].substitutes, [captureId], 'Rule 12 (Boundary Guard) should be NOOP');

    // Rule 12-15: 4-digit detector and cascade
    assert.deepStrictEqual(lAvoid.subtables[12].substitutes, [ignoreCaptureId], 'Rule 13 should substitute to ignore capture');
    assert.deepStrictEqual(lAvoid.subtables[13].substitutes, [ignoreCaptureId], 'Rule 14 should substitute to ignore capture');
    assert.deepStrictEqual(lAvoid.subtables[14].substitutes, [ignoreCaptureId], 'Rule 15 should substitute to ignore capture');
    assert.deepStrictEqual(lAvoid.subtables[15].substitutes, [ignoreCaptureId], 'Rule 16 should substitute to ignore capture');
});
