const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');
const Monospace = require('../../monospace.js');
const {
    readFontBuffer,
    getTableTags,
    makeMonospaceTTF,
    makeSyntheticFont
} = require('./helpers/font-fixtures.js');

function getGlyphByName(font, name) {
    for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        if (g.name === name) return g;
    }
    return null;
}

test('isFontMonospaced detection across real, synthetic, and degenerate fonts', () => {
    const roboto = opentype.parse(readFontBuffer('test_fonts/Roboto-Regular.ttf'));
    assert.equal(DigitGrouper.isFontMonospaced(roboto), false);
    assert.equal(Monospace.isFontMonospaced(roboto), false);

    const monoTtf = opentype.parse(makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), 600));
    assert.equal(DigitGrouper.isFontMonospaced(monoTtf), true);

    const monoCff = opentype.parse(makeSyntheticFont({ monospace: true, cellWidth: 600 }));
    assert.equal(DigitGrouper.isFontMonospaced(monoCff), true);

    const emptyFont = new opentype.Font({
        familyName: 'Empty',
        styleName: 'Regular',
        unitsPerEm: 1000,
        ascender: 800,
        descender: -200,
        glyphs: [new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 500, path: new opentype.Path() })]
    });
    assert.equal(Monospace.isFontMonospaced(emptyFont), false);

    const throwingFont = {
        charToGlyph() {
            throw new Error('cmap missing');
        }
    };
    assert.equal(Monospace.isFontMonospaced(throwingFont), false);
});

test('Non-terminal monospace TTF with existing GPOS merges pinch lookups and builds scaled underscore composite', () => {
    const cellWidth = 600;
    const rawMono = makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), cellWidth);
    const origFont = opentype.parse(rawMono);
    const origGposLen = origFont.tables.gpos.lookups.length;
    const origUnderscoreIdx = origFont.charToGlyphIndex('_');
    const origUnderscoreWidth = origFont.charToGlyph('_').advanceWidth;

    const patched = DigitGrouper.patchFont(rawMono);
    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.outlinesFormat, 'truetype');

    const sep3 = getGlyphByName(patchedFont, 'thsp.sep3');
    const sep3Under = getGlyphByName(patchedFont, 'thsp.sep3_underscore');
    assert.ok(sep3 && sep3Under);
    assert.equal(sep3.advanceWidth, 0);
    assert.equal(sep3Under.advanceWidth, 0);

    assert.equal(sep3Under.numberOfContours, -1);
    assert.equal(sep3Under.isComposite, true);
    assert.equal(sep3Under.components.length, 1);
    assert.equal(sep3Under.components[0].glyphIndex, origUnderscoreIdx);

    const visualGapSize = Math.round(cellWidth / 3);
    const expectedScale = 2 * (visualGapSize / origUnderscoreWidth);
    assert.ok(Math.abs(sep3Under.components[0].xScale - expectedScale) < 1 / 16384);
    assert.equal(sep3Under.components[0].dx, -Math.round(visualGapSize / 2));

    const gposLookups = patchedFont.tables.gpos.lookups;
    assert.equal(gposLookups.length, origGposLen + 3);
    assert.equal(gposLookups[origGposLen].lookupType, 1);
    assert.deepEqual(gposLookups[origGposLen].subtables[0].value, { xPlacement: visualGapSize });
    assert.equal(gposLookups[origGposLen + 1].lookupType, 1);
    assert.deepEqual(gposLookups[origGposLen + 1].subtables[0].value, { xPlacement: Math.round(visualGapSize / 2) });
    assert.equal(gposLookups[origGposLen + 2].lookupType, 8);
});

test('Non-terminal monospace TTF without existing GPOS creates GPOS table', () => {
    const rawMonoNoGpos = makeMonospaceTTF(readFontBuffer('test_fonts/sub5.ttf'), 600);
    assert.ok(!getTableTags(rawMonoNoGpos).includes('GPOS'));

    const patched = DigitGrouper.patchFont(rawMonoNoGpos);
    assert.ok(getTableTags(patched).includes('GPOS'), 'Patched font should have GPOS');
    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.tables.gpos.lookups.length, 3);
});

test('Non-terminal monospace CFF scales underscore path and compiles GPOS pinch lookups', () => {
    const cellWidth = 600;
    const rawMonoCff = makeSyntheticFont({ monospace: true, cellWidth });
    const origFont = opentype.parse(rawMonoCff);
    const origUnderscore = origFont.charToGlyph('_');

    const patched = DigitGrouper.patchFont(rawMonoCff);
    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.outlinesFormat, 'cff');

    const sep3 = getGlyphByName(patchedFont, 'thsp.sep3');
    const sep3Under = getGlyphByName(patchedFont, 'thsp.sep3_underscore');
    assert.equal(sep3.advanceWidth, 0);
    assert.equal(sep3Under.advanceWidth, 0);

    const visualGapSize = Math.round(cellWidth / 3);
    const scaleX = 2 * (visualGapSize / origUnderscore.advanceWidth);
    const dx = -Math.round(visualGapSize / 2);

    const origBox = origUnderscore.getBoundingBox();
    const patchedBox = sep3Under.getBoundingBox();
    assert.ok(Math.abs(patchedBox.x1 - (origBox.x1 * scaleX + dx)) <= 2);
    assert.ok(Math.abs(patchedBox.x2 - (origBox.x2 * scaleX + dx)) <= 2);

    const gposLookups = patchedFont.tables.gpos.lookups;
    assert.equal(gposLookups.length, 3);
    assert.deepEqual(gposLookups[0].subtables[0].value, { xPlacement: visualGapSize });
    assert.deepEqual(gposLookups[1].subtables[0].value, { xPlacement: Math.round(visualGapSize / 2) });
    assert.equal(gposLookups[2].lookupType, 8);
});

test('Monospace GPOS merge failure fallback & feature validation', async (t) => {
    const rawMono = makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), 600);
    const originalParse = opentype.parse;
    t.after(() => { opentype.parse = originalParse; });

    await t.test('corrupt existing GPOS lookup falls back to minimal 3-lookup GPOS', (st) => {
        const font = originalParse(rawMono);
        font.tables.gpos.lookups.push({ lookupType: 99, lookupFlag: 0, subtables: [{}] });
        opentype.parse = (buf) => (buf === rawMono ? font : originalParse(buf));

        const warnMock = st.mock.method(console, 'warn', () => {});
        const patched = DigitGrouper.patchFont(rawMono);
        opentype.parse = originalParse;

        assert.ok(
            warnMock.mock.calls.some(c => String(c.arguments[0]).includes('Failed to merge existing GPOS')),
            'Logs GPOS merge fallback warning'
        );

        const patchedFont = opentype.parse(patched);
        assert.equal(patchedFont.tables.gpos.lookups.length, 3);
        assert.deepEqual(patchedFont.tables.gpos.lookups.map(l => l.lookupType), [1, 1, 8]);
    });

    await t.test('buildDigitGroupingGPOSTable validates feature tag length', () => {
        const font = originalParse(rawMono);
        const glyphMap = { zero: 1, 'thsp.sep3': 2 };
        assert.throws(
            () => Monospace.buildDigitGroupingGPOSTable(font, glyphMap, [], 200, { features: { space: 'bad' } }),
            /Invalid OpenType feature tag/
        );
    });

    await t.test('buildDigitGroupingGPOSTable returns null when digits or separators are missing', () => {
        const font = originalParse(rawMono);
        assert.equal(Monospace.buildDigitGroupingGPOSTable(font, { 'thsp.sep3': 1 }, [], 200), null);
        assert.equal(Monospace.buildDigitGroupingGPOSTable(font, { zero: 1 }, [], 200), null);
    });
});

test('Monospace terminal mode generates shifted glyphs, updates post names, and avoids GPOS pinch', async (t) => {
    const cellWidth = 600;
    const visualGap = Math.round(cellWidth / 3);
    const shifts = {
        lf_1_4: -Math.round(visualGap / 4),
        lf_1_2: -Math.round(visualGap / 2),
        lf_3_4: -Math.round((visualGap * 3) / 4),
        lf_1_1: -visualGap,
        rt_1_1: visualGap,
        rt_2_3: Math.round((visualGap * 2) / 3),
        rt_1_3: Math.round(visualGap / 3),
        rt_1_2: Math.round(visualGap / 2)
    };
    const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

    for (const [label, raw] of [
        ['TTF (monospaced Changa-Regular)', makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), cellWidth)],
        ['CFF (synthetic monospace)', makeSyntheticFont({ monospace: true, cellWidth })]
    ]) {
        await t.test(label, () => {
            const origFont = opentype.parse(raw);
            const origGsubLen = origFont.tables.gsub ? origFont.tables.gsub.lookups.length : 0;
            const origGposLen = origFont.tables.gpos ? origFont.tables.gpos.lookups.length : 0;

            const patched = DigitGrouper.patchFont(raw, { terminal: true });
            const patchedFont = opentype.parse(patched);

            const sep3 = getGlyphByName(patchedFont, 'thsp.sep3');
            assert.equal(sep3.advanceWidth, 0);

            // No GPOS pinch lookups added in terminal mode
            const patchedGposLen = patchedFont.tables.gpos ? patchedFont.tables.gpos.lookups.length : 0;
            assert.equal(patchedGposLen, origGposLen);

            // All 80 shifted digit glyphs exist with original advanceWidth
            for (const digit of digits) {
                for (const shiftName of Object.keys(shifts)) {
                    const g = getGlyphByName(patchedFont, `${digit}.${shiftName}`);
                    assert.ok(g, `${label}: missing ${digit}.${shiftName}`);
                    assert.equal(g.advanceWidth, cellWidth);
                }
            }

            // Bounding box of zero.lf_1_4 is shifted by lf_1_4
            const origZeroBox = origFont.charToGlyph('0').getPath(0, 0, 72).getBoundingBox();
            const shiftedZeroBox = getGlyphByName(patchedFont, 'zero.lf_1_4').getPath(0, 0, 72).getBoundingBox();
            const expectedDx = shifts.lf_1_4 * (72 / origFont.unitsPerEm);
            assert.ok(Math.abs((shiftedZeroBox.x1 - origZeroBox.x1) - expectedDx) < 0.1);

            // Terminal L2 lookup (at origGsubLen + 10) has exactly 2 subtables (no redundant subtable)
            const l2Lookup = patchedFont.tables.gsub.lookups[origGsubLen + 10];
            assert.equal(l2Lookup.lookupType, 8);
            assert.equal(l2Lookup.subtables.length, 2);
        });
    }
});

test('GPOS compiler unit tests (SinglePos Format 1/2, Lookup Type 8, error handling)', () => {
    const glyphMap = { zero: 10, one: 11, two: 12, sep: 15 };

    // SinglePos Format 1
    {
        const lookup = {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: { format: 1, glyphs: [11, 12] },
                valueFormat: 1,
                valueRecord: { xPlacement: 100 }
            }]
        };
        const bytes = Monospace.writeGPOS(lookup, glyphMap);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        assert.equal(view.getUint32(0), 0x00010000);
        const lookupListOffset = view.getUint16(8);
        const lookupOffset = lookupListOffset + view.getUint16(lookupListOffset + 2);
        assert.equal(view.getUint16(lookupOffset), 1);
        const subtableOffset = lookupOffset + view.getUint16(lookupOffset + 6);
        assert.equal(view.getUint16(subtableOffset), 1);
        assert.equal(view.getUint16(subtableOffset + 4), 1);
        assert.equal(view.getInt16(subtableOffset + 6), 100);
    }

    // SinglePos Format 2 with all valueFormat bits (0x000F)
    {
        const lookup = {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 2,
                coverage: { format: 1, glyphs: [11, 12] },
                valueFormat: 0x000F,
                valueRecords: [
                    { xPlacement: 100, yPlacement: -10, xAdvance: 20, yAdvance: 5 },
                    { xPlacement: 50 }
                ]
            }]
        };
        const bytes = Monospace.writeGPOS(lookup, glyphMap);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        assert.equal(view.getUint32(0), 0x00010000);
    }

    // Chaining Contextual Format 3
    {
        const lookup = {
            lookupType: 8,
            lookupFlag: 0,
            subtables: [{
                backtrackCoverages: [{ format: 1, glyphs: [15] }],
                inputCoverages: [{ format: 1, glyphs: [11, 12] }, { format: 1, glyphs: [11, 12] }],
                lookaheadCoverages: [],
                posLookupRecords: [{ sequenceIndex: 0, lookupListIndex: 0 }, { sequenceIndex: 1, lookupListIndex: 1 }]
            }]
        };
        const bytes = Monospace.writeGPOS(lookup, glyphMap);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const lookupListOffset = view.getUint16(8);
        const lookupOffset = lookupListOffset + view.getUint16(lookupListOffset + 2);
        assert.equal(view.getUint16(lookupOffset), 8);
        const subtableOffset = lookupOffset + view.getUint16(lookupOffset + 6);
        assert.equal(view.getUint16(subtableOffset), 3);
        assert.equal(view.getUint16(subtableOffset + 2), 1);
        const btOffset = view.getUint16(subtableOffset + 4);
        assert.equal(view.getUint16(subtableOffset + btOffset), 1);
        assert.equal(view.getUint16(subtableOffset + 6), 2);
        const inOffset = view.getUint16(subtableOffset + 8);
        assert.equal(view.getUint16(subtableOffset + inOffset), 1);
    }

    // Unsupported posFormat throws
    assert.throws(
        () => Monospace.writeGPOS({
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{ posFormat: 9, coverage: { format: 1, glyphs: [11] }, valueFormat: 1 }]
        }, glyphMap),
        /Unsupported GPOS Lookup Type 1 Subtable Format 9/
    );
});
