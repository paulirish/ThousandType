const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const DigitGrouper = require('../../src/digitgrouper.js');
const { readFontBuffer, makeSyntheticFont } = require('./helpers/font-fixtures.js');
const { formatShaped } = require('./helpers/shaper.js');

test('Error handling & GSUB parameter validation', async (t) => {
    await t.test('sync patchFont throws on WOFF2', () => {
        const buffer = new Uint8Array([0x77, 0x4F, 0x46, 0x32, 0, 0, 0, 0]).buffer;
        assert.throws(() => DigitGrouper.patchFont(buffer), /WOFF2 support requires async processing/);
    });

    await t.test('invalid feature tag length throws descriptive error', () => {
        const buffer = makeSyntheticFont();
        assert.throws(
            () => DigitGrouper.patchFont(buffer, { features: { space: 'abc' } }),
            /Invalid OpenType feature tag: "abc"\. Must be exactly 4 characters\./
        );
        assert.throws(
            () => DigitGrouper.patchFont(buffer, { features: { underscore: 'abcde' } }),
            /Invalid OpenType feature tag: "abcde"\. Must be exactly 4 characters\./
        );
    });

    await t.test('writeGSUB validates inputs and unsupported lookup/subtable formats', () => {
        const glyphMap = { '.notdef': 0, a: 1, 'a.alt': 2, b: 3, 'b.alt': 4, c: 5 };

        assert.throws(
            () => DigitGrouper.writeGSUB(99, {}, glyphMap),
            /Lookup type 99 not implemented yet/
        );
        assert.throws(
            () => DigitGrouper.writeGSUB(2, { substitutions: { a: 'a.alt' } }, glyphMap),
            /Lookup Type 2 substitutions must map to array of names/
        );
        assert.throws(
            () => DigitGrouper.writeGSUB(4, { substitutions: { c: ['a'] } }, glyphMap),
            /Lookup Type 4 substitutions must map to array of at least 2 names/
        );
        assert.throws(
            () => DigitGrouper.writeGSUB(8, { backtrack: [], lookahead: [], coverage: ['a'], substitutions: {} }, glyphMap),
            /No substitution mapping for glyph ID 1/
        );
    });

    await t.test('writeGSUB Lookup Type 1 Format 2 (non-uniform glyph deltas)', () => {
        const glyphMap = { a: 1, b: 2, 'a.alt': 4, 'b.alt': 10 };
        const bytes = DigitGrouper.writeGSUB(1, { substitutions: { a: 'a.alt', b: 'b.alt' } }, glyphMap);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const lookupListOff = view.getUint16(8);
        const lookupOff = lookupListOff + view.getUint16(lookupListOff + 2);
        const subtableOff = lookupOff + view.getUint16(lookupOff + 6);
        assert.equal(view.getUint16(subtableOff), 2, 'Should emit substFormat 2 when deltas differ');
        assert.equal(view.getUint16(subtableOff + 4), 2, 'glyphCount === 2');
        assert.equal(view.getUint16(subtableOff + 6), 4);
        assert.equal(view.getUint16(subtableOff + 8), 10);
    });
});

test('Custom, disabled, and clashing feature tags configure GSUB features cleanly', () => {
    const raw = readFontBuffer('tests/fonts/Roboto-Regular.ttf');
    const origFont = opentype.parse(raw);
    const origCalt = origFont.tables.gsub.features.find(f => f.tag === 'calt');
    const origCaltLookups = origCalt ? origCalt.feature.lookupListIndexes : [];

    // Custom feature tags
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'calt', underscore: 'dgun' } });
        const gsub = opentype.parse(patched).tables.gsub;
        assert.ok(gsub.features.find(f => f.tag === 'calt'));
        assert.ok(gsub.features.find(f => f.tag === 'dgun'));
        assert.equal(gsub.features.find(f => f.tag === 'dgsp'), undefined);
    }

    // Disable space
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: null, underscore: 'calt' } });
        const gsub = opentype.parse(patched).tables.gsub;
        assert.equal(gsub.features.find(f => f.tag === 'dgsp'), undefined);
        assert.ok(gsub.features.find(f => f.tag === 'calt'));
    }

    // Disable underscore
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'dgsp', underscore: null } });
        const gsub = opentype.parse(patched).tables.gsub;
        const calt = gsub.features.find(f => f.tag === 'calt');
        assert.deepEqual(calt ? calt.feature.lookupListIndexes : [], origCaltLookups);
        assert.ok(gsub.features.find(f => f.tag === 'dgsp'));
    }

    // Disable both
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: null, underscore: null } });
        const gsub = opentype.parse(patched).tables.gsub;
        const calt = gsub.features.find(f => f.tag === 'calt');
        assert.deepEqual(calt ? calt.feature.lookupListIndexes : [], origCaltLookups);
        assert.equal(gsub.features.find(f => f.tag === 'dgsp'), undefined);
    }

    // Clashing tags (both mapped to 'calt')
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'calt', underscore: 'calt' } });
        const gsub = opentype.parse(patched).tables.gsub;
        assert.equal(gsub.features.find(f => f.tag === 'dgsp'), undefined);
        assert.ok(gsub.features.find(f => f.tag === 'calt'));
    }
});

test('GSUB merge failure falls back to clean GSUB in normal and terminal modes', async (t) => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const originalParse = opentype.parse;
    t.after(() => { opentype.parse = originalParse; });

    await t.test('normal mode fallback produces working 6-lookup GSUB', async (st) => {
        const dummyBuffer = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
        opentype.parse = (buf) => {
            if (buf === dummyBuffer) {
                const font = originalParse(raw);
                font.tables.gsub.lookups.push({ lookupType: 99, lookupFlag: 0, subtables: [{}] });
                return font;
            }
            return originalParse(buf);
        };

        const warnMock = st.mock.method(console, 'warn', () => {});
        const result = DigitGrouper.patchFont(dummyBuffer);
        opentype.parse = originalParse;

        assert.ok(
            warnMock.mock.calls.some(c => String(c.arguments[0]).includes('Failed to merge existing GSUB'))
        );

        const parsed = opentype.parse(result);
        assert.equal(parsed.tables.gsub.lookups.length, 6);
        assert.deepEqual(parsed.tables.gsub.lookups.map(l => l.lookupType), [2, 8, 8, 8, 4, 4]);
        assert.equal(await formatShaped(result, '123456789', ['+calt', '-dgsp']), '123_456_789');
    });

    await t.test('terminal mode fallback produces working 13-lookup GSUB', async (st) => {
        const dummyBuffer = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
        opentype.parse = (buf) => {
            if (buf === dummyBuffer) {
                const font = originalParse(raw);
                font.tables.gsub.lookups.push({ lookupType: 99, lookupFlag: 0, subtables: [{}] });
                return font;
            }
            return originalParse(buf);
        };

        st.mock.method(console, 'warn', () => {});
        const result = DigitGrouper.patchFont(dummyBuffer, { terminal: true });
        opentype.parse = originalParse;

        const parsed = opentype.parse(result);
        assert.equal(parsed.tables.gsub.lookups.length, 13);
        assert.equal(await formatShaped(result, '123456789', ['+calt', '-dgsp']), '123_456_789');
    });
});

test('Patched font defines zero-width thsp.ignore_capture glyph', () => {
    const raw = readFontBuffer('tests/fonts/sub5.ttf');
    const patched = DigitGrouper.patchFont(raw);
    const font = opentype.parse(patched);

    let ignoreGlyph = null;
    for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        if (g.name === 'thsp.ignore_capture') ignoreGlyph = g;
    }
    assert.ok(ignoreGlyph);
    assert.equal(ignoreGlyph.advanceWidth, 0);
});

test('patchFont is idempotent and skips already-patched fonts (post v2, post v3, CFF, and terminal monospace)', async (t) => {
    await t.test('post v2.0 TTF (Roboto-Regular.ttf)', () => {
        const raw = readFontBuffer('tests/fonts/Roboto-Regular.ttf');
        const once = DigitGrouper.patchFont(raw, { renameSuffix: 'TT' });
        const twice = DigitGrouper.patchFont(once, { renameSuffix: 'TT' });
        assert.equal(twice, once, 'second patch should return the exact input buffer untouched');
    });

    await t.test('monospace terminal TTF (FiraCode-Variable.ttf) does not stack GPOS or double-rename', () => {
        const raw = readFontBuffer('web/fonts/FiraCode-Variable.ttf');
        const once = DigitGrouper.patchFont(raw, {
            terminal: true,
            renameSuffix: 'TT',
            features: { space: null, underscore: 'calt' }
        });
        const twice = DigitGrouper.patchFont(once, { renameSuffix: 'TT' });
        assert.equal(twice, once);
        assert.equal(opentype.parse(twice).names.windows.preferredFamily.en, 'Fira Code TT');
    });

    await t.test('post v3.0 TTF without glyph names (roboto-subset.woff2)', async () => {
        const raw = readFontBuffer('tests/fonts/roboto-subset.woff2');
        const once = await DigitGrouper.patchFontAsync(raw, { renameSuffix: 'TT' });
        const twice = await DigitGrouper.patchFontAsync(once, { renameSuffix: 'TT' });
        assert.equal(twice, once, 'post v3.0 font without glyph names must still be detected via GSUB');
    });

    await t.test('CFF OTF (sample.otf)', () => {
        const raw = readFontBuffer('tests/fonts/sample.otf');
        const once = DigitGrouper.patchFont(raw, { renameSuffix: 'TT' });
        const twice = DigitGrouper.patchFont(once, { renameSuffix: 'TT' });
        assert.equal(twice, once);
    });
});
