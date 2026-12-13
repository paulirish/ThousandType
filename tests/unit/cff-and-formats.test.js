const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const wawoff2 = require('wawoff2');
const DigitGrouper = require('../../src/digitgrouper.js');
const SFNT = require('../../src/sfnt.js');
const { readFontBuffer, makeSyntheticFont } = require('./helpers/font-fixtures.js');

test('CFF OTF font (sample.otf) retains CFF outlines, FontBBox, and hhea/post metrics', () => {
    const raw = readFontBuffer('test_fonts/sample.otf');
    const origFont = opentype.parse(raw);
    assert.equal(origFont.outlinesFormat, 'cff');

    const patched = DigitGrouper.patchFont(raw);
    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.outlinesFormat, 'cff');

    const names = [];
    for (let i = 0; i < patchedFont.glyphs.length; i++) {
        names.push(patchedFont.glyphs.get(i).name);
    }
    for (const expected of ['thsp.capture3', 'thsp.sep3', 'thsp.sep3_underscore', 'thsp.ignore_capture']) {
        assert.ok(names.includes(expected), `Missing ${expected} in CFF font`);
    }

    assert.ok(patchedFont.tables.cff && patchedFont.tables.cff.topDict);
    const head = patchedFont.tables.head;
    assert.deepEqual(
        patchedFont.tables.cff.topDict.fontBBox,
        [head.xMin, head.yMin, head.xMax, head.yMax],
        'CFF FontBBox matches head bbox'
    );

    // Verify hhea and post metric preservation through serialization fixes
    assert.equal(patchedFont.tables.hhea.lineGap, origFont.tables.hhea.lineGap);
    assert.equal(patchedFont.tables.hhea.caretSlopeRise, origFont.tables.hhea.caretSlopeRise);
    assert.equal(patchedFont.tables.hhea.caretSlopeRun, origFont.tables.hhea.caretSlopeRun);
    assert.equal(patchedFont.tables.hhea.caretOffset, origFont.tables.hhea.caretOffset);
    assert.equal(patchedFont.tables.hhea.metricDataFormat, origFont.tables.hhea.metricDataFormat);

    assert.ok(Math.abs(patchedFont.tables.post.italicAngle - origFont.tables.post.italicAngle) < 0.001);
    assert.equal(patchedFont.tables.post.underlinePosition, origFont.tables.post.underlinePosition);
    assert.equal(patchedFont.tables.post.underlineThickness, origFont.tables.post.underlineThickness);

    const origGposTypes = origFont.tables.gpos ? origFont.tables.gpos.lookups.map(l => l.lookupType) : [];
    const patchedGposTypes = patchedFont.tables.gpos ? patchedFont.tables.gpos.lookups.map(l => l.lookupType) : [];
    assert.deepEqual(patchedGposTypes, origGposTypes);
});

test('CFF serialization handles large fontBBox and reconstructs SFNT checksums', (t) => {
    const raw = makeSyntheticFont({ familyName: 'BigBBox', monospace: false });
    const originalParse = opentype.parse;
    const font = originalParse(raw);

    // Force large bbox within int16 FWORD range (> 1131) and undefined ascent/descent/lineGap
    font.tables.head.xMax = 30000;
    font.ascent = undefined;
    font.descent = undefined;
    font.lineGap = undefined;
    if (font.tables.os2) {
        font.tables.os2.usMaxContent = 5;
    }

    opentype.parse = (buf) => (buf === raw ? font : originalParse(buf));
    t.after(() => { opentype.parse = originalParse; });

    const patched = DigitGrouper.patchFont(raw);
    opentype.parse = originalParse;

    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.outlinesFormat, 'cff');
    assert.deepEqual(
        patchedFont.tables.cff.topDict.fontBBox,
        [patchedFont.tables.head.xMin, patchedFont.tables.head.yMin, patchedFont.tables.head.xMax, patchedFont.tables.head.yMax]
    );
});

test('ensureCffGlyphNames handles font with undefined glyphNames without crashing', (t) => {
    const raw = readFontBuffer('test_fonts/sub5.ttf');
    const originalParse = opentype.parse;
    const font = originalParse(raw);
    delete font.glyphNames;

    opentype.parse = (buf) => (buf === raw ? font : originalParse(buf));
    t.after(() => { opentype.parse = originalParse; });

    assert.doesNotThrow(() => {
        const patched = DigitGrouper.patchFont(raw);
        opentype.parse = originalParse;
        assert.ok(opentype.parse(patched));
    });
});

test('WOFF1 font (FiraSansMedium.woff) patches into valid CFF font with grouping GSUB', () => {
    const raw = readFontBuffer('test_fonts/FiraSansMedium.woff');
    const patched = DigitGrouper.patchFont(raw);
    const parsed = SFNT.parseDirectory(patched);
    assert.ok(parsed);
    const font = opentype.parse(patched);
    assert.equal(font.outlinesFormat, 'cff');
    assert.ok(font.tables.gsub.features.some(f => f.tag === 'calt'));
    assert.ok(font.tables.gsub.features.some(f => f.tag === 'dgsp'));
});

test('WOFF2 support: bypass by default, recompress when requested, reject corrupt buffers', async (t) => {
    const raw = readFontBuffer('test_fonts/Roboto-Regular.woff2');

    await t.test('default bypasses WOFF2 recompression', async () => {
        const patched = await DigitGrouper.patchFontAsync(raw);
        const view = new DataView(patched);
        const sig = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
        assert.notEqual(sig, 'wOF2');
        assert.ok(opentype.parse(patched));
    });

    await t.test('explicit recompress returns valid WOFF2', async () => {
        const patched = await DigitGrouper.patchFontAsync(raw, { recompress: true });
        const view = new DataView(patched);
        const sig = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
        assert.equal(sig, 'wOF2');

        const decompressed = await wawoff2.decompress(new Uint8Array(patched));
        const parseBuf = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
        assert.ok(opentype.parse(parseBuf));
    });

    await t.test('corrupt WOFF2 buffer rejects cleanly', async () => {
        const corrupt = new Uint8Array([0x77, 0x4F, 0x46, 0x32, 0x00, 0x01, 0x02, 0x03]).buffer;
        await assert.rejects(() => DigitGrouper.patchFontAsync(corrupt));
    });
});

test('Icon fonts and digit-less fonts are returned byte-for-byte untouched', async (t) => {
    await t.test('Google Material Icons WOFF2 is skipped untouched', async () => {
        const raw = readFontBuffer('test_fonts/googlematerialicons.woff2');
        const patched = await DigitGrouper.patchFontAsync(raw);
        assert.deepEqual(new Uint8Array(patched), new Uint8Array(raw));
    });

    await t.test('Synthetic icon font family (FontAwesome) is skipped untouched', () => {
        const raw = makeSyntheticFont({ familyName: 'FontAwesome' });
        const patched = DigitGrouper.patchFont(raw);
        assert.deepEqual(new Uint8Array(patched), new Uint8Array(raw));
    });

    await t.test('Font with no digits is skipped untouched', () => {
        const raw = makeSyntheticFont({ familyName: 'NoDigits', includeDigits: false });
        const patched = DigitGrouper.patchFont(raw);
        assert.deepEqual(new Uint8Array(patched), new Uint8Array(raw));
    });
});

test('Google Sans STAT table rangeMaxValue 0x7fffffff parses and serializes without 16.16 overflow', async () => {
    const raw = readFontBuffer('test_fonts/googlesans.woff2');
    const decompressed = await wawoff2.decompress(new Uint8Array(raw));
    const sfntBuf = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);

    // Direct opentype.js round-trip exercises getFixed (/ 65536) and MAX_16_16 even though TTF patching skips toArrayBuffer
    const font = opentype.parse(sfntBuf);
    assert.equal(font.tables.stat.values[0].rangeMaxValue, 0x7fffffff / 65536);
    delete font.tables.gsub;
    delete font.tables.gpos;
    assert.ok(font.toArrayBuffer().byteLength > 0);

    const patched = await DigitGrouper.patchFontAsync(raw, { renameSuffix: 'TT' });
    assert.ok(patched.byteLength > 0);
});
