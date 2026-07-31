const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Date Avoidance Boundary Guards - Backtrack and Lookahead structures', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    const patchedFont = opentype.parse(patchedBuffer);

    const gsub = patchedFont.tables.gsub;
    assert.ok(gsub, 'GSUB table should exist');

    const originalFont = opentype.parse(arrayBuffer);
    const originalLookupsCount = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.length : 0;
    
    // Date avoidance lookup is at originalLookupsCount + 1
    const lAvoid = gsub.lookups[originalLookupsCount + 1];
    assert.strictEqual(lAvoid.lookupType, 8, 'l_avoid should be lookup type 8');

    // Helper to get glyph name or check if a coverage contains thsp.capture3
    const getCoverageNames = (coverageTable) => {
        return coverageTable.glyphs.map(id => patchedFont.glyphs.get(id).name);
    };

    // We want to verify Rule 0, Rule 1, Rule 10, Rule 11
    // Note: backtrackCoverage in opentype.js is already reversed from the binary (so it matches logical LTR order if the binary was reversed)
    // As seen in inspect_rules.js, since makeAvoidRuleLTR reversed backtrack, and builder reversed it again,
    // the parsed backtrackCoverage matches logical LTR order.
    
    // Rule 0: dYYYYMMDD boundary guard
    const rule0 = lAvoid.subtables[0];
    const rule0Backtrack = rule0.backtrackCoverage.map(getCoverageNames);
    
    // Verify that thsp.capture3 exists at odd indices of rule0Backtrack (1, 3, 5, 7, 9, 11, 13, 15)
    // and digit glyph lists exist at even indices (0, 2, 4, 6, 8, 10, 12, 14, 16)
    for (let i = 0; i < rule0Backtrack.length; i++) {
        if (i % 2 === 1) {
            assert.deepStrictEqual(rule0Backtrack[i], ['thsp.capture3'], `Rule 0 index ${i} should be thsp.capture3`);
        } else {
            assert.notDeepStrictEqual(rule0Backtrack[i], ['thsp.capture3'], `Rule 0 index ${i} should not be capture glyph`);
            assert.ok(rule0Backtrack[i].length > 0, `Rule 0 index ${i} should contain digit glyphs`);
        }
    }
    assert.strictEqual(rule0Backtrack.length, 17, 'Rule 0 should have 17 backtrack items (9 digits and 8 captures)');

    // Rule 10: 5+ digits boundary guard
    const rule10 = lAvoid.subtables[10];
    const rule10Backtrack = rule10.backtrackCoverage.map(getCoverageNames);
    
    for (let i = 0; i < rule10Backtrack.length; i++) {
        if (i % 2 === 1) {
            assert.deepStrictEqual(rule10Backtrack[i], ['thsp.capture3'], `Rule 10 index ${i} should be thsp.capture3`);
        } else {
            assert.notDeepStrictEqual(rule10Backtrack[i], ['thsp.capture3'], `Rule 10 index ${i} should not be capture glyph`);
            assert.ok(rule10Backtrack[i].length > 0, `Rule 10 index ${i} should contain digit glyphs`);
        }
    }
    assert.strictEqual(rule10Backtrack.length, 9, 'Rule 10 should have 9 backtrack items (5 digits and 4 captures)');
});
