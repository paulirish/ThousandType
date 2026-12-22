const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const DigitGrouper = require('../../src/digitgrouper.js');
const SFNT = require('../../src/sfnt.js');
const {
    readFontBuffer,
    getTableTags,
    replaceTables,
    stripTables,
    makeSyntheticFont,
    makeSyntheticGvarTable,
    makeGSUBv11
} = require('./helpers/font-fixtures.js');
const { formatShaped } = require('./helpers/shaper.js');

test('TrueType hinting, outlines, reqFeatureIndex, and lookup preservation', async (t) => {
    for (const relPath of ['tests/fonts/Roboto-Regular.ttf', 'tests/fonts/Changa-Regular.ttf']) {
        await t.test(relPath, () => {
            const raw = readFontBuffer(relPath);
            const origFont = opentype.parse(raw);
            assert.equal(origFont.outlinesFormat, 'truetype');

            const origTags = getTableTags(raw);
            for (const hintTag of ['cvt ', 'fpgm', 'prep', 'gasp']) {
                assert.ok(origTags.includes(hintTag), `${relPath} original has ${hintTag}`);
            }

            const origGposTypes = origFont.tables.gpos ? origFont.tables.gpos.lookups.map(l => l.lookupType) : [];
            const origGsubTypes = origFont.tables.gsub ? origFont.tables.gsub.lookups.map(l => l.lookupType) : [];

            const patched = DigitGrouper.patchFont(raw);
            const patchedFont = opentype.parse(patched);

            assert.equal(patchedFont.outlinesFormat, 'truetype');

            const patchedTags = getTableTags(patched);
            for (const hintTag of ['cvt ', 'fpgm', 'prep', 'gasp']) {
                assert.ok(patchedTags.includes(hintTag), `${relPath} retains ${hintTag}`);
            }

            const patchedGposTypes = patchedFont.tables.gpos ? patchedFont.tables.gpos.lookups.map(l => l.lookupType) : [];
            assert.deepEqual(patchedGposTypes, origGposTypes, `${relPath} GPOS preserved`);

            const patchedGsubTypes = patchedFont.tables.gsub.lookups.map(l => l.lookupType);
            assert.deepEqual(
                patchedGsubTypes.slice(0, origGsubTypes.length),
                origGsubTypes,
                `${relPath} preserves existing GSUB lookups at start`
            );

            for (const scriptTag of ['latn', 'DFLT']) {
                const scriptRec = patchedFont.tables.gsub.scripts.find(s => s.tag === scriptTag);
                if (scriptRec && scriptRec.script.defaultLangSys) {
                    assert.equal(
                        scriptRec.script.defaultLangSys.reqFeatureIndex,
                        65535,
                        `${relPath} ${scriptTag} reqFeatureIndex preserved`
                    );
                }
            }
        });
    }
});

test('patchTTFBinary creates GSUB when font has no GSUB table', async () => {
    const rawNoGsub = stripTables(readFontBuffer('tests/fonts/sub5.ttf'), ['GSUB']);
    assert.ok(!getTableTags(rawNoGsub).includes('GSUB'));

    const patched = DigitGrouper.patchFont(rawNoGsub);
    assert.ok(getTableTags(patched).includes('GSUB'), 'Patched font should have GSUB');

    const font = opentype.parse(patched);
    assert.equal(font.outlinesFormat, 'truetype');
    assert.ok(font.tables.gsub.features.some(f => f.tag === 'calt'));
    assert.ok(font.tables.gsub.features.some(f => f.tag === 'dgsp'));

    assert.equal(await formatShaped(patched, '123456789', ['+calt', '-dgsp']), '123_456_789');
});

test('TTF without underscore glyph falls back to gapSize for thsp.sep3_underscore', () => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const origFont = opentype.parse(raw);
    assert.equal(origFont.charToGlyphIndex('_'), 0, 'sub5.ttf should lack underscore glyph');

    const expectedGapSize = Math.round(origFont.charToGlyph('0').advanceWidth / 4);
    const patched = DigitGrouper.patchFont(raw);
    const patchedFont = opentype.parse(patched);

    let sepUnder = null;
    for (let i = 0; i < patchedFont.glyphs.length; i++) {
        const g = patchedFont.glyphs.get(i);
        if (g.name === 'thsp.sep3_underscore') sepUnder = g;
    }
    assert.ok(sepUnder);
    assert.equal(sepUnder.advanceWidth, expectedGapSize);
});

test('Monospace TTF without underscore glyph writes empty thsp.sep3_underscore instead of .notdef composite', () => {
    const { makeMonospaceTTF } = require('./helpers/font-fixtures.js');
    const rawMono = makeMonospaceTTF(readFontBuffer('tests/fonts/sub5.ttf'), 600);
    const origFont = opentype.parse(rawMono);
    assert.equal(origFont.charToGlyphIndex('_'), 0, 'sub5.ttf should lack underscore glyph');

    const patched = DigitGrouper.patchFont(rawMono);
    const patchedFont = opentype.parse(patched);

    let sepUnder = null;
    for (let i = 0; i < patchedFont.glyphs.length; i++) {
        const g = patchedFont.glyphs.get(i);
        if (g.name === 'thsp.sep3_underscore') sepUnder = g;
    }
    assert.ok(sepUnder);
    assert.equal(sepUnder.numberOfContours, undefined, 'Should be an empty glyph, not a .notdef composite');
    assert.equal(sepUnder.path.commands.length, 0);
});

test('rebuildGlyfAndLoca pads odd-length underscore glyph in format-1 loca', async () => {
    const raw = readFontBuffer('tests/fonts/Changa-Regular.ttf');
    const parsed = SFNT.parseDirectory(raw);
    const font = opentype.parse(raw);
    const underscoreIdx = font.charToGlyphIndex('_');
    assert.ok(underscoreIdx > 0);

    const headOrig = new Uint8Array(raw, parsed.tableMap['head'].offset, parsed.tableMap['head'].length);
    const headCopy = new Uint8Array(headOrig);
    const headView = new DataView(headCopy.buffer);
    const origLocaFormat = headView.getInt16(50);

    const origGlyf = new Uint8Array(raw, parsed.tableMap['glyf'].offset, parsed.tableMap['glyf'].length);
    const origLoca = new Uint8Array(raw, parsed.tableMap['loca'].offset, parsed.tableMap['loca'].length);
    const origLocaView = new DataView(origLoca.buffer, origLoca.byteOffset, origLoca.byteLength);

    const numGlyphs = font.glyphs.length;

    // Build a valid 21-byte (odd length) simple glyph for '_' and pack glyf with format-1 loca
    // Header(10) + endPtsOfContours[2](2) + instructionLength=1(2) + instr(1) + 3 flags(3) + 3 coords(3) = 21 bytes
    const oddGlyph = new Uint8Array([
        0, 1, 0, 50, 255, 156, 1, 144, 255, 206, // contours=1, bbox
        0, 2, // endPtsOfContours = [2]
        0, 1, // instructionLength = 1
        0x00, // dummy 1-byte instruction
        0x13, 0x13, 0x13, // 3 flags: onCurve + xShort + yIsSame
        50, 100, 100 // 3 1-byte x deltas
    ]);
    assert.equal(oddGlyph.length % 2, 1);

    const chunks = [];
    let cursor = 0;
    for (let i = 0; i < numGlyphs; i++) {
        const start = origLocaFormat === 0 ? origLocaView.getUint16(i * 2) * 2 : origLocaView.getUint32(i * 4);
        const end = origLocaFormat === 0 ? origLocaView.getUint16((i + 1) * 2) * 2 : origLocaView.getUint32((i + 1) * 4);
        const bytes = i === underscoreIdx ? oddGlyph : origGlyf.subarray(start, end);
        chunks.push(bytes);
        cursor += bytes.length;
    }

    const newLoca = new Uint8Array((numGlyphs + 1) * 4);
    const newLocaView = new DataView(newLoca.buffer);
    const newGlyf = new Uint8Array(cursor);
    let pos = 0;
    for (let i = 0; i < numGlyphs; i++) {
        newLocaView.setUint32(i * 4, pos);
        newGlyf.set(chunks[i], pos);
        pos += chunks[i].length;
    }
    newLocaView.setUint32(numGlyphs * 4, pos);
    headView.setInt16(50, 1);

    const oddFontBuf = replaceTables(raw, { head: headCopy, glyf: newGlyf, loca: newLoca });
    const patched = DigitGrouper.patchFont(oddFontBuf);
    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.outlinesFormat, 'truetype');

    // Verify thsp.sep3_underscore (glyph index numGlyphs + 2) was padded from 21 bytes to 22 bytes in loca
    const patchedParsed = SFNT.parseDirectory(patched);
    const patchedLoca = new Uint8Array(patched, patchedParsed.tableMap['loca'].offset, patchedParsed.tableMap['loca'].length);
    const patchedLocaView = new DataView(patchedLoca.buffer, patchedLoca.byteOffset, patchedLoca.byteLength);
    const sepUnderStart = patchedLocaView.getUint32((numGlyphs + 2) * 4);
    const sepUnderEnd = patchedLocaView.getUint32((numGlyphs + 3) * 4);
    assert.equal(sepUnderEnd - sepUnderStart, oddGlyph.length + 1, 'Odd-length underscore glyf should be padded by 1 byte');

    assert.equal(await formatShaped(patched, '123456789', ['+calt', '-dgsp']), '123_456_789');
});

test('Apple AAT and variable metrics tables are stripped during binary TTF patching', async () => {
    const wawoff2 = require('wawoff2');
    const dec = await wawoff2.decompress(new Uint8Array(readFontBuffer('tests/fonts/roboto-subset.woff2')));
    const robotoVarBuf = dec.buffer.slice(dec.byteOffset, dec.byteOffset + dec.byteLength);
    const robotoParsed = SFNT.parseDirectory(robotoVarBuf);
    const hvarBytes = new Uint8Array(robotoVarBuf, robotoParsed.tableMap['HVAR'].offset, robotoParsed.tableMap['HVAR'].length);

    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const mockData = new Uint8Array([0, 1, 2, 3]);
    const withExtra = replaceTables(raw, {
        feat: mockData,
        morx: mockData,
        mort: mockData,
        HVAR: hvarBytes,
        MVAR: mockData,
        VVAR: mockData
    });

    const beforeTags = getTableTags(withExtra);
    for (const tag of ['feat', 'morx', 'mort', 'HVAR', 'MVAR', 'VVAR']) {
        assert.ok(beforeTags.includes(tag));
    }

    const patched = DigitGrouper.patchFont(withExtra);
    const afterTags = getTableTags(patched);
    for (const tag of ['feat', 'morx', 'mort', 'HVAR', 'MVAR', 'VVAR']) {
        assert.ok(!afterTags.includes(tag), `${tag} should be stripped`);
    }
    assert.ok(opentype.parse(patched));
});

test('gvar table patching handles real variable WOFF2 and synthetic short/long offsets', async (t) => {
    const wawoff2 = require('wawoff2');
    const dec = await wawoff2.decompress(new Uint8Array(readFontBuffer('tests/fonts/roboto-subset.woff2')));
    const robotoVarBuf = dec.buffer.slice(dec.byteOffset, dec.byteOffset + dec.byteLength);
    const robotoParsed = SFNT.parseDirectory(robotoVarBuf);
    const fvarBytes = new Uint8Array(robotoVarBuf, robotoParsed.tableMap['fvar'].offset, robotoParsed.tableMap['fvar'].length);

    await t.test('real variable font roboto-subset.woff2', async () => {
        const patched = await DigitGrouper.patchFontAsync(readFontBuffer('tests/fonts/roboto-subset.woff2'));
        const patchedFont = opentype.parse(patched);
        const parsed = SFNT.parseDirectory(patched);

        assert.ok(parsed.tableMap['gvar'], 'gvar preserved');
        assert.ok(!parsed.tableMap['HVAR'], 'HVAR stripped');
        assert.ok(!parsed.tableMap['MVAR'], 'MVAR stripped');
        assert.ok(!parsed.tableMap['VVAR'], 'VVAR stripped');

        const gvarView = new DataView(patched, parsed.tableMap['gvar'].offset, parsed.tableMap['gvar'].length);
        assert.equal(gvarView.getUint16(12), patchedFont.glyphs.length);
    });

    for (const [label, opts] of [
        ['short offsets with sharedTuples', { longOffsets: false, includeSharedTuples: true }],
        ['long 32-bit offsets with sharedTuples', { longOffsets: true, includeSharedTuples: true }],
        ['long 32-bit offsets without sharedTuples', { longOffsets: true, includeSharedTuples: false }]
    ]) {
        await t.test(`synthetic gvar: ${label}`, () => {
            const raw = readFontBuffer('tests/fonts/sub5.ttf');
            const origFont = opentype.parse(raw);
            const origCount = origFont.glyphs.length;
            const gvarBytes = makeSyntheticGvarTable(origCount, opts);
            const origGvarView = new DataView(gvarBytes.buffer);
            const origSharedOffset = origGvarView.getUint32(8);
            const origDataArrayOffset = origGvarView.getUint32(16);
            const offsetSize = opts.longOffsets ? 4 : 2;
            const addedBytes = 4 * offsetSize;

            const withGvar = replaceTables(raw, { fvar: fvarBytes, gvar: gvarBytes });
            const patched = DigitGrouper.patchFont(withGvar);
            const parsed = SFNT.parseDirectory(patched);
            const patchedGvar = parsed.tableMap['gvar'];
            assert.ok(patchedGvar);

            const view = new DataView(patched, patchedGvar.offset, patchedGvar.length);
            assert.equal(view.getUint16(12), origCount + 4, 'glyphCount incremented by 4');
            assert.equal(
                view.getUint32(8),
                opts.includeSharedTuples ? origSharedOffset + addedBytes : 0,
                'sharedTuplesOffset shifted accurately'
            );
            const newDataArrayOffset = view.getUint32(16);
            assert.equal(newDataArrayOffset, origDataArrayOffset + addedBytes, 'glyphVariationDataArrayOffset shifted');

            const lastVal = opts.longOffsets ? 4 : 2;
            for (let i = origCount; i <= origCount + 4; i++) {
                const v = opts.longOffsets ? view.getUint32(20 + i * 4) : view.getUint16(20 + i * 2);
                assert.equal(v, lastVal, `gvar offset[${i}] equals lastOffset`);
            }

            const tail = Array.from(new Uint8Array(patched, patchedGvar.offset + newDataArrayOffset, 4));
            assert.deepEqual(tail, [0x00, 0x00, 0x00, 0x04], 'variation payload preserved verbatim');
        });
    }
});

test('GSUB v1.1 (with FeatureVariations) preserves original lookups cleanly', async (t) => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const origFont = opentype.parse(raw);
    const origLookupsCount = origFont.tables.gsub.lookups.length;
    const parsed = SFNT.parseDirectory(raw);
    const origGsubBytes = new Uint8Array(raw, parsed.tableMap['GSUB'].offset, parsed.tableMap['GSUB'].length);

    const gsubV11 = makeGSUBv11(origGsubBytes);
    const withV11 = replaceTables(raw, { GSUB: gsubV11 });

    const warnMock = t.mock.method(console, 'warn', () => {});
    const patched = DigitGrouper.patchFont(withV11);

    const mergeWarn = warnMock.mock.calls.some(c => String(c.arguments[0]).includes('Failed to merge existing GSUB'));
    assert.equal(mergeWarn, false, 'GSUB v1.1 should merge without falling back');

    const patchedFont = opentype.parse(patched);
    assert.equal(patchedFont.tables.gsub.lookups.length, origLookupsCount + 6);
    assert.equal(await formatShaped(patched, '123456789', ['+calt', '-dgsp']), '123_456_789');
});

test('rebuildGlyfAndLoca falls back cleanly when loca format 0 offsets overflow', (t) => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const originalParse = opentype.parse;
    const validFont = originalParse(raw);
    const numGlyphs = validFont.glyphs.length;
    const parsed = SFNT.parseDirectory(raw);

    const largeGlyfData = new Uint8Array(132000);
    const newLocaData = new Uint8Array((numGlyphs + 1) * 2);
    const newLocaView = new DataView(newLocaData.buffer);
    newLocaView.setUint16(numGlyphs * 2, 65535); // max valid uint16 loca0 entry (131070 bytes); largeGlyfData (132000) overflows 0x1FFFF

    const headEntry = parsed.tableMap['head'];
    const newHeadData = new Uint8Array(raw.slice(headEntry.offset, headEntry.offset + headEntry.length));
    new DataView(newHeadData.buffer).setInt16(50, 0); // indexToLocFormat = 0

    const overflowBuffer = replaceTables(raw, {
        glyf: largeGlyfData,
        loca: newLocaData,
        head: newHeadData
    });

    opentype.parse = (buf) => (buf === overflowBuffer ? validFont : originalParse(buf));
    t.after(() => { opentype.parse = originalParse; });

    const patched = DigitGrouper.patchFont(overflowBuffer);
    opentype.parse = originalParse;

    const patchedFont = opentype.parse(patched);
    assert.ok(patchedFont, 'Fallback produces valid parseable font');
    assert.ok(patchedFont.tables.gsub, 'Fallback font contains GSUB');
    assert.equal(patchedFont.outlinesFormat, 'cff', 'Fallback serializes via CFF path instead of overflowing loca format 0');
    let hasSep3 = false;
    for (let i = 0; i < patchedFont.glyphs.length; i++) {
        if (patchedFont.glyphs.get(i).name === 'thsp.sep3') hasSep3 = true;
    }
    assert.ok(hasSep3, 'Fallback font includes thsp.sep3');
});

test('rebuildPostTable guards against truncated and out-of-bounds post tables', async (t) => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const originalParse = opentype.parse;
    t.after(() => { opentype.parse = originalParse; });

    await t.test('post data < 32 bytes falls back safely', () => {
        const validFont = originalParse(raw);
        const corrupted = replaceTables(raw, { post: new Uint8Array(10) });
        opentype.parse = (buf) => (buf === corrupted ? validFont : originalParse(buf));
        const patched = DigitGrouper.patchFont(corrupted);
        opentype.parse = originalParse;
        assert.ok(opentype.parse(patched).tables.gsub);
    });

    await t.test('post v2.0 with out-of-bounds numberOfGlyphs falls back safely', () => {
        const validFont = originalParse(raw);
        const badPost = new Uint8Array(36);
        const view = new DataView(badPost.buffer);
        view.setUint32(0, 0x00020000);
        view.setUint16(32, 100);
        const corrupted = replaceTables(raw, { post: badPost });
        opentype.parse = (buf) => (buf === corrupted ? validFont : originalParse(buf));
        const patched = DigitGrouper.patchFont(corrupted);
        opentype.parse = originalParse;
        assert.ok(opentype.parse(patched).tables.gsub);
    });
});

test('renameSuffix renames family, preferredFamily, fullName, and postScriptName safely', async (t) => {
    await t.test('hyphenated PostScript name on Roboto-Regular.ttf', () => {
        const raw = readFontBuffer('tests/fonts/Roboto-Regular.ttf');
        const orig = opentype.parse(raw);
        const platform = orig.names.windows ? 'windows' : (orig.names.macintosh ? 'macintosh' : 'unicode');
        const origFamily = orig.names[platform].fontFamily.en;
        const origFull = orig.names[platform].fullName.en;
        const origPS = orig.names[platform].postScriptName.en;
        const origUID = orig.names[platform].uniqueID.en;

        const patched = DigitGrouper.patchFont(raw, { renameSuffix: 'TT' });
        const patchedFont = opentype.parse(patched);
        const names = patchedFont.names[platform];

        assert.equal(names.fontFamily.en, origFamily + ' TT');
        assert.equal(names.fullName.en, origFull.replace(origFamily, origFamily + ' TT'));
        const parts = origPS.split('-');
        parts[0] += '-TT';
        assert.equal(names.postScriptName.en, parts.join('-'));
        assert.equal(names.uniqueID.en, origUID + ';TT');
    });

    await t.test('preferredFamily on sub5.ttf', () => {
        const raw = readFontBuffer('tests/fonts/sub5.ttf');
        const orig = opentype.parse(raw);
        const origPref = orig.names.windows.preferredFamily.en;
        const patched = DigitGrouper.patchFont(raw, { renameSuffix: 'TT' });
        const patchedFont = opentype.parse(patched);
        assert.equal(patchedFont.names.windows.preferredFamily.en, origPref + ' TT');
    });

    await t.test('non-hyphenated PostScript name on synthetic font', () => {
        const raw = makeSyntheticFont({ familyName: 'SynthFont', styleName: 'Regular', postScriptName: 'SynthFont' });
        const patched = DigitGrouper.patchFont(raw, { renameSuffix: 'TT' });
        const patchedFont = opentype.parse(patched);
        const platform = patchedFont.names.windows ? 'windows' : (patchedFont.names.macintosh ? 'macintosh' : 'unicode');
        const names = patchedFont.names[platform];

        assert.equal(names.fontFamily.en, 'SynthFont TT');
        assert.equal(names.postScriptName.en, 'SynthFont-TT');
        assert.equal(names.fullName.en, 'SynthFont TT Regular');
    });

    await t.test('empty/short origFamily avoids negative substring underflow', () => {
        const raw = readFontBuffer('tests/fonts/sub5.ttf');
        const originalParse = opentype.parse;
        const font = originalParse(raw);
        for (const p of ['unicode', 'macintosh', 'windows']) {
            if (font.names[p] && font.names[p].fontFamily) {
                font.names[p].fontFamily.en = '';
            }
        }

        opentype.parse = (buf) => (buf === raw ? font : originalParse(buf));
        t.after(() => { opentype.parse = originalParse; });

        const patched = DigitGrouper.patchFont(raw, { renameSuffix: 'DG' });
        opentype.parse = originalParse;
        const patchedFont = opentype.parse(patched);
        const platform = patchedFont.names.windows ? 'windows' : (patchedFont.names.macintosh ? 'macintosh' : 'unicode');
        const fullName = patchedFont.names[platform].fullName.en;
        assert.ok(!fullName.startsWith(' DG'), `Unexpected fullName: ${fullName}`);
    });
});
