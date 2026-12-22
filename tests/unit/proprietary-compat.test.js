const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const DigitGrouper = require('../../src/digitgrouper.js');
const {
    ROOT_DIR,
    readFontBuffer,
    getTableTags,
    unpackTtc,
    extractFontFromTtc,
    requireOptionalFixture
} = require('./helpers/font-fixtures.js');
const { formatShaped, createShaper } = require('./helpers/shaper.js');

function getGlyphByName(font, name) {
    for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        if (g.name === name) return g;
    }
    return null;
}

test('Supplemental compatibility: NewYorkExtraLarge-Regular.otf CFF patching & shaping', async (t) => {
    const fontPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf');
    if (!requireOptionalFixture(t, fontPath)) return;

    const origBuf = readFontBuffer(fontPath);
    const origFont = opentype.parse(origBuf);
    assert.equal(origFont.outlinesFormat, 'cff');

    const patchedBuf = DigitGrouper.patchFont(origBuf);
    const patchedFont = opentype.parse(patchedBuf);
    assert.equal(patchedFont.outlinesFormat, 'cff');

    assert.ok(getGlyphByName(patchedFont, 'thsp.capture3'));
    assert.ok(getGlyphByName(patchedFont, 'thsp.sep3'));
    assert.ok(getGlyphByName(patchedFont, 'thsp.sep3_underscore'));

    const head = patchedFont.tables.head;
    assert.deepEqual(patchedFont.tables.cff.topDict.fontBBox, [head.xMin, head.yMin, head.xMax, head.yMax]);
    assert.equal(await formatShaped(patchedBuf, '123456789', ['+calt', '-dgsp']), '123_456_789');
    assert.equal(await formatShaped(patchedBuf, '123456789', ['-calt', '+dgsp']), '123 456 789');
});

test('Supplemental compatibility: SF Pro vertical metrics and hinting preservation', async (t) => {
    const fontPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_ultralight.ttf');
    if (!requireOptionalFixture(t, fontPath)) return;

    const origBuf = readFontBuffer(fontPath);
    const origFont = opentype.parse(origBuf);
    assert.equal(origFont.outlinesFormat, 'truetype');
    for (const tag of ['cvt ', 'fpgm', 'prep', 'gasp']) {
        assert.ok(getTableTags(origBuf).includes(tag));
    }

    const patchedBuf = DigitGrouper.patchFont(origBuf);
    const patchedFont = opentype.parse(patchedBuf);
    assert.equal(patchedFont.outlinesFormat, 'truetype');
    for (const tag of ['cvt ', 'fpgm', 'prep', 'gasp']) {
        assert.ok(getTableTags(patchedBuf).includes(tag));
    }
    assert.equal(await formatShaped(patchedBuf, '123456789', ['-calt', '+dgsp']), '123 456 789');
});

test('Supplemental compatibility: SF Pro semibold italic crash guard and terminal GSUB fallback', async (t) => {
    const fontPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_semibold-italic.ttf');
    if (!requireOptionalFixture(t, fontPath)) return;

    const realArrayBuffer = readFontBuffer(fontPath);
    assert.doesNotThrow(() => {
        DigitGrouper.patchFont(realArrayBuffer);
    });

    const originalParse = opentype.parse;
    t.after(() => { opentype.parse = originalParse; });

    const dummyBuffer = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
    opentype.parse = (buf) => {
        if (buf === dummyBuffer) {
            const font = originalParse(realArrayBuffer);
            if (font.tables.gsub) {
                font.tables.gsub.lookups.push({ lookupType: 99, lookupFlag: 0, subtables: [{}] });
            }
            return font;
        }
        return originalParse(buf);
    };

    t.mock.method(console, 'warn', () => {});
    const result = DigitGrouper.patchFont(dummyBuffer, { terminal: true });
    opentype.parse = originalParse;

    const parsedFont = opentype.parse(result);
    assert.equal(parsedFont.tables.gsub.lookups.length, 13);
    assert.equal(await formatShaped(result, '123456789', ['+calt', '-dgsp']), '123_456_789');
});

test('Supplemental compatibility: Roboto-Black.ttf preserves hinting and outlines format', async (t) => {
    const fontPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/Roboto-Black.ttf');
    if (!requireOptionalFixture(t, fontPath)) return;

    const origBuf = readFontBuffer(fontPath);
    const origFont = opentype.parse(origBuf);
    assert.equal(origFont.outlinesFormat, 'truetype');

    const patchedBuf = DigitGrouper.patchFont(origBuf);
    const patchedFont = opentype.parse(patchedBuf);
    assert.equal(patchedFont.outlinesFormat, 'truetype');
    for (const tag of ['cvt ', 'fpgm', 'prep']) {
        assert.ok(getTableTags(patchedBuf).includes(tag));
    }

    const gsub = patchedFont.tables.gsub;
    for (const tag of ['latn', 'DFLT']) {
        const s = gsub.scripts.find(sc => sc.tag === tag);
        if (s && s.script.defaultLangSys) {
            assert.equal(s.script.defaultLangSys.reqFeatureIndex, 65535);
        }
    }
    assert.ok(gsub.features.find(f => f.tag === 'calt'));
    assert.ok(gsub.features.find(f => f.tag === 'dgsp'));
    assert.equal(
        await formatShaped(patchedBuf, '123456789', ['-calt', '+dgsp'], { origGlyphCount: origFont.glyphs.length }),
        '123 456 789'
    );
});

test('Supplemental compatibility: DroidSansMono.ttf and SF-Mono-Regular.otf (monospace GPOS & terminal)', async (t) => {
    const droidPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/DroidSansMono.ttf');
    const sfMonoPath = path.join(ROOT_DIR, 'tests/fonts/srcfonts/SF Mono/SF-Mono-Regular.otf');
    if (!requireOptionalFixture(t, droidPath)) return;
    if (!requireOptionalFixture(t, sfMonoPath)) return;

    const robotoFont = opentype.parse(readFontBuffer('tests/fonts/Roboto-Regular.ttf'));
    assert.equal(DigitGrouper.isFontMonospaced(robotoFont), false);

    const droidBuf = readFontBuffer(droidPath);
    const droidFont = opentype.parse(droidBuf);
    assert.equal(DigitGrouper.isFontMonospaced(droidFont), true);

    const sfMonoBuf = readFontBuffer(sfMonoPath);
    const sfMonoFont = opentype.parse(sfMonoBuf);
    assert.equal(DigitGrouper.isFontMonospaced(sfMonoFont), true);

    // DroidSansMono non-terminal
    {
        const droidZeroWidth = droidFont.charToGlyph('0').advanceWidth;
        const patchedBuf = DigitGrouper.patchFont(droidBuf);
        const patchedFont = opentype.parse(patchedBuf);
        const sep3 = getGlyphByName(patchedFont, 'thsp.sep3');
        const sep3Under = getGlyphByName(patchedFont, 'thsp.sep3_underscore');
        assert.equal(sep3.advanceWidth, 0);
        assert.equal(sep3Under.advanceWidth, 0);
        assert.equal(sep3Under.numberOfContours, -1); // triggers lazy glyf parse populating isComposite/components
        assert.equal(sep3Under.isComposite, true);
        assert.equal(sep3Under.components[0].glyphIndex, droidFont.charToGlyphIndex('_'));

        const visualGap = Math.round(droidZeroWidth / 3);
        const expectedScale = 2 * (visualGap / droidFont.charToGlyph('_').advanceWidth);
        assert.ok(Math.abs(sep3Under.components[0].xScale - expectedScale) < 1 / 16384);
        assert.equal(sep3Under.components[0].dx, -Math.round(visualGap / 2));

        assert.equal(patchedFont.tables.gpos.lookups.length, 3);
        assert.deepEqual(patchedFont.tables.gpos.lookups[0].subtables[0].value, { xPlacement: visualGap });
        assert.deepEqual(patchedFont.tables.gpos.lookups[1].subtables[0].value, { xPlacement: Math.round(visualGap / 2) });
        assert.equal(await formatShaped(patchedBuf, '123456789', ['+calt', '-dgsp']), '123_456_789');
    }

    // SF-Mono non-terminal
    {
        const sfZeroWidth = sfMonoFont.charToGlyph('0').advanceWidth;
        const patchedBuf = DigitGrouper.patchFont(sfMonoBuf);
        const patchedFont = opentype.parse(patchedBuf);
        const sep3 = getGlyphByName(patchedFont, 'thsp.sep3');
        const sep3Under = getGlyphByName(patchedFont, 'thsp.sep3_underscore');
        assert.equal(sep3.advanceWidth, 0);
        assert.equal(sep3Under.advanceWidth, 0);

        const origUnder = sfMonoFont.charToGlyph('_');
        const visualGap = Math.round(sfZeroWidth / 3);
        const expectedScale = 2 * (visualGap / origUnder.advanceWidth);
        const dx = -Math.round(visualGap / 2);
        const origBox = origUnder.getBoundingBox();
        const patchedBox = sep3Under.getBoundingBox();
        assert.ok(Math.abs(patchedBox.x1 - (origBox.x1 * expectedScale + dx)) <= 2);
        assert.ok(Math.abs(patchedBox.x2 - (origBox.x2 * expectedScale + dx)) <= 2);
        const sfLookups = patchedFont.tables.gpos.lookups;
        assert.equal(sfLookups.length, 3);
        assert.equal(sfLookups[0].lookupType, 1);
        assert.deepEqual(sfLookups[0].subtables[0].value, { xPlacement: visualGap });
        assert.equal(sfLookups[1].lookupType, 1);
        assert.deepEqual(sfLookups[1].subtables[0].value, { xPlacement: Math.round(visualGap / 2) });
        assert.equal(sfLookups[2].lookupType, 8);
    }

    // Terminal mode on both + L2 2-subtable check
    for (const [label, buf, fontObj] of [
        ['DroidSansMono', droidBuf, droidFont],
        ['SF-Mono-Regular', sfMonoBuf, sfMonoFont]
    ]) {
        const zeroW = fontObj.charToGlyph('0').advanceWidth;
        const gap = Math.round(zeroW / 3);
        const patchedBuf = DigitGrouper.patchFont(buf, { terminal: true });
        const patchedFont = opentype.parse(patchedBuf);

        assert.equal(getGlyphByName(patchedFont, 'thsp.sep3').advanceWidth, 0);
        if (patchedFont.tables.gpos) {
            const hasPinchLookup = (patchedFont.tables.gpos.lookups || []).some(l =>
                l.lookupType === 1 && l.subtables.some(s =>
                    s.value && (s.value.xPlacement === gap || s.value.xPlacement === Math.round(gap / 2))
                )
            );
            assert.equal(hasPinchLookup, false, `${label}: terminal mode must not add GPOS pinch lookups`);
        }

        const zeroShift = getGlyphByName(patchedFont, 'zero.lf_1_4');
        assert.ok(zeroShift, `${label}: zero.lf_1_4 exists`);
        assert.equal(zeroShift.advanceWidth, zeroW);

        const origBBox = fontObj.charToGlyph('0').getPath(0, 0, 72).getBoundingBox();
        const shiftBBox = zeroShift.getPath(0, 0, 72).getBoundingBox();
        const expectedDx = -Math.round(gap / 4) * (72 / fontObj.unitsPerEm);
        assert.ok(Math.abs((shiftBBox.x1 - origBBox.x1) - expectedDx) < 0.1);

        if (label === 'DroidSansMono') {
            const origGsubLen = fontObj.tables.gsub ? fontObj.tables.gsub.lookups.length : 0;
            const l2Lookup = patchedFont.tables.gsub.lookups[origGsubLen + 10];
            assert.equal(l2Lookup.lookupType, 8);
            assert.equal(l2Lookup.subtables.length, 2);
        }

        const shaper = await createShaper(patchedBuf);
        assert.equal(shaper.formatShaped('123456789', ['-calt', '+dgsp']), '123 456 789');
    }
});

test('Supplemental compatibility: Apple AAT tables (morx, feat) stripped from system Menlo.ttc', async (t) => {
    const systemMenloPath = '/System/Library/Fonts/Menlo.ttc';
    if (!requireOptionalFixture(t, systemMenloPath)) return;

    const ttcBuf = readFontBuffer(systemMenloPath);
    const offsets = unpackTtc(ttcBuf);
    assert.ok(offsets.length > 0);
    const subFontBuf = extractFontFromTtc(ttcBuf, offsets[0]);

    const beforeTags = getTableTags(subFontBuf);
    assert.ok(beforeTags.includes('feat'));
    assert.ok(beforeTags.includes('morx'));

    const patchedBuf = DigitGrouper.patchFont(subFontBuf, { terminal: true });
    const afterTags = getTableTags(patchedBuf);
    assert.ok(!afterTags.includes('feat'));
    assert.ok(!afterTags.includes('morx'));
    assert.ok(opentype.parse(patchedBuf));
    assert.equal(await formatShaped(patchedBuf, '123456789', ['-calt', '+dgsp']), '123 456 789');
});
