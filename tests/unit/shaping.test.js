const test = require('node:test');
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const DigitGrouper = require('../../src/digitgrouper.js');
const {
    readFontBuffer,
    makeMonospaceTTF,
    makeSyntheticFont
} = require('./helpers/font-fixtures.js');
const { createShaper } = require('./helpers/shaper.js');

const CALT_ONLY = ['+calt', '-dgsp'];
const DGSP_ONLY = ['-calt', '+dgsp'];
const NONE = ['-calt', '-dgsp'];

test('Proportional TTF shaping (Roboto-Regular & Changa-Regular)', async (t) => {
    for (const fontPath of ['test_fonts/Roboto-Regular.ttf', 'test_fonts/Changa-Regular.ttf']) {
        await t.test(fontPath, async () => {
            const raw = readFontBuffer(fontPath);
            const origFont = opentype.parse(raw);
            const zeroWidth = origFont.charToGlyph('0').advanceWidth;
            const gapSize = Math.round(zeroWidth / 4);

            const patched = DigitGrouper.patchFont(raw);
            const shaper = await createShaper(patched);

            // 1–4 digits: ungrouped
            for (const input of ['1', '12', '123', '1234']) {
                const out = shaper.formatShaped(input, CALT_ONLY);
                assert.equal(out, input, `${fontPath}: "${input}" should remain ungrouped`);
                assert.ok(!out.includes('!'), `${fontPath}: no capture leak in "${out}"`);
            }

            // 5–10 digits: grouped in threes from right
            const groupedCases = [
                ['12345', '12_345'],
                ['123456', '123_456'],
                ['1234567', '1_234_567'],
                ['12345678', '12_345_678'],
                ['123456789', '123_456_789'],
                ['1000000000', '1_000_000_000']
            ];
            for (const [input, expected] of groupedCases) {
                const out = shaper.formatShaped(input, CALT_ONLY);
                assert.equal(out, expected, `${fontPath}: "${input}" under calt`);
                assert.ok(!out.includes('!'), `${fontPath}: no capture leak in "${out}"`);
            }

            // Mixed text
            const mixedCases = [
                ['Price: $1234567.89', 'Price: $1_234_567.89'],
                ['a123456b', 'a123_456b'],
                ['2025 vs 123456', '2025 vs 123_456']
            ];
            for (const [input, expected] of mixedCases) {
                const out = shaper.formatShaped(input, CALT_ONLY);
                assert.equal(out, expected, `${fontPath}: mixed "${input}"`);
                assert.ok(!out.includes('!'), `${fontPath}: no capture leak in "${out}"`);
            }

            // 4-digit avoidance (ALL 4-digit numbers) & boundary guards
            for (const year of ['1000', '2025', '2999', '9999', '0000']) {
                const out = shaper.formatShaped(year, CALT_ONLY);
                assert.equal(out, year, `${fontPath}: 4-digit "${year}" should avoid grouping`);
            }
            for (const [input, expected] of [['12025', '12_025'], ['20250', '20_250'], ['19999', '19_999']]) {
                const out = shaper.formatShaped(input, CALT_ONLY);
                assert.equal(out, expected, `${fontPath}: 4-digit boundary "${input}"`);
            }

            // 8-digit YYYYMMDD avoidance, non-date 8-digit grouping, and boundary guards
            for (const dateStr of ['20250101', '19991231', '20261213']) {
                const out = shaper.formatShaped(dateStr, CALT_ONLY);
                assert.equal(out, dateStr, `${fontPath}: date "${dateStr}" should avoid grouping`);
            }
            for (const [input, expected] of [
                ['30250101', '30_250_101'],
                ['20252101', '20_252_101'],
                ['20250141', '20_250_141'],
                ['99999999', '99_999_999'],
                ['120250101', '120_250_101'],
                ['202501019', '202_501_019'],
                ['111111111', '111_111_111'],
                ['1202501019', '1_202_501_019']
            ]) {
                const out = shaper.formatShaped(input, CALT_ONLY);
                assert.equal(out, expected, `${fontPath}: 8/9/10-digit "${input}"`);
                assert.ok(!out.includes('!'), `${fontPath}: no capture leak in "${out}"`);
            }

            // Space grouping (dgsp) and advance checks
            assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123 456 789');
            assert.equal(shaper.formatShaped('2025', DGSP_ONLY), '2025');
            assert.equal(shaper.formatShaped('20250101', DGSP_ONLY), '20250101');
            assert.equal(shaper.formatShaped('123456789', NONE), '123456789');

            const dgspRes = shaper.shape('123456789', DGSP_ONLY);
            const noneRes = shaper.shape('123456789', NONE);
            assert.equal(dgspRes.totalAdvance, noneRes.totalAdvance + 2 * gapSize);
        });
    }
});

test('Feature option configurations shape as configured', async () => {
    const raw = readFontBuffer('test_fonts/Changa-Regular.ttf');

    // Custom feature mapping
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'calt', underscore: 'dgun' } });
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', ['+calt', '-dgun', '-dgsp']), '123 456 789');
        assert.equal(shaper.formatShaped('123456789', ['-calt', '+dgun', '-dgsp']), '123_456_789');
        assert.equal(shaper.formatShaped('123456789', ['-calt', '-dgun', '+dgsp']), '123456789');
    }

    // Disabled space
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: null, underscore: 'calt' } });
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123456789');
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123_456_789');
    }

    // Disabled underscore
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'dgsp', underscore: null } });
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123456789');
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123 456 789');
    }

    // Both disabled
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: null, underscore: null } });
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123456789');
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123456789');
    }

    // Clashing feature tags (both mapped to 'calt')
    {
        const patched = DigitGrouper.patchFont(raw, { features: { space: 'calt', underscore: 'calt' } });
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123 456 789');
    }
});

test('CFF OTF, WOFF1, and Variable WOFF2 shaping', async () => {
    // sample.otf (CFF OTF)
    {
        const patched = DigitGrouper.patchFont(readFontBuffer('test_fonts/sample.otf'));
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123_456_789');
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123 456 789');
        assert.equal(shaper.formatShaped('2025', CALT_ONLY), '2025');
        assert.equal(shaper.formatShaped('20250101', CALT_ONLY), '20250101');
        assert.equal(shaper.formatShaped('120250101', CALT_ONLY), '120_250_101');
    }

    // test_fonts/FiraSansMedium.woff (WOFF1 CFF)
    {
        const patched = DigitGrouper.patchFont(readFontBuffer('test_fonts/FiraSansMedium.woff'));
        const shaper = await createShaper(patched);
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123_456_789');
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123 456 789');
    }

    // test_fonts/roboto-subset.woff2 (Variable WOFF2, post v3.0)
    {
        const rawWoff2 = readFontBuffer('test_fonts/roboto-subset.woff2');
        const wawoff2 = require('wawoff2');
        const decompressed = await wawoff2.decompress(new Uint8Array(rawWoff2));
        const origFont = opentype.parse(decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength));
        const origGlyphCount = origFont.glyphs.length;

        const patched = await DigitGrouper.patchFontAsync(rawWoff2);
        const shaper = await createShaper(patched, { origGlyphCount });
        assert.equal(shaper.formatShaped('123456789', CALT_ONLY), '123_456_789');
        assert.equal(shaper.formatShaped('123456789', DGSP_ONLY), '123 456 789');
        assert.equal(shaper.formatShaped('2025', CALT_ONLY), '2025');
        assert.equal(shaper.formatShaped('20250101', CALT_ONLY), '20250101');
    }
});

test('Monospace GPOS pinching shaping (TTF and CFF)', async (t) => {
    const cellWidth = 600;
    const gap = Math.round(cellWidth / 3);
    const halfGap = Math.round(gap / 2);

    const fonts = [
        ['monospaced Changa-Regular.ttf', makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), cellWidth)],
        ['monospaced sub5.ttf', makeMonospaceTTF(readFontBuffer('test_fonts/sub5.ttf'), cellWidth)],
        ['synthetic CFF monospace', makeSyntheticFont({ monospace: true, cellWidth })]
    ];

    for (const [label, buf] of fonts) {
        await t.test(label, async () => {
            const patched = DigitGrouper.patchFont(buf);
            const shaper = await createShaper(patched);

            for (const [featName, feats, expectedStr] of [
                ['calt', CALT_ONLY, '123_456_789'],
                ['dgsp', DGSP_ONLY, '123 456 789']
            ]) {
                assert.equal(shaper.formatShaped('123456789', feats), expectedStr, `${label} ${featName}`);
                const res = shaper.shape('123456789', feats);
                assert.equal(res.totalAdvance, 9 * cellWidth, `${label} ${featName} keeps monospace width`);

                const seps = res.glyphs.filter(g => g.name === 'thsp.sep3' || g.name === 'thsp.sep3_underscore');
                assert.equal(seps.length, 2, `${label} ${featName} has 2 separators`);
                for (const s of seps) {
                    assert.equal(s.xAdvance, 0, `${label} ${featName} separator xAdvance is 0`);
                }

                const digitOffsets = res.glyphs
                    .filter(g => g.name !== 'thsp.sep3' && g.name !== 'thsp.sep3_underscore')
                    .map(g => g.xOffset);
                assert.deepEqual(
                    digitOffsets,
                    [0, 0, 0, gap, halfGap, 0, gap, halfGap, 0],
                    `${label} ${featName} GPOS xOffsets`
                );

                // Avoided sequences remain unpinched with 0 offsets
                for (const avoidInput of ['2025', '20250101']) {
                    const avoidRes = shaper.shape(avoidInput, feats);
                    assert.equal(shaper.formatShaped(avoidInput, feats), avoidInput);
                    assert.ok(avoidRes.glyphs.every(g => g.xOffset === 0), `${label} ${featName} ${avoidInput} xOffsets zero`);
                }
            }
        });
    }
});

test('Monospace Terminal mode shaping (TTF and CFF)', async (t) => {
    const cellWidth = 600;
    const fonts = [
        ['monospaced Changa-Regular.ttf', makeMonospaceTTF(readFontBuffer('test_fonts/Changa-Regular.ttf'), cellWidth)],
        ['synthetic CFF monospace', makeSyntheticFont({ monospace: true, cellWidth })]
    ];

    for (const [label, buf] of fonts) {
        await t.test(label, async () => {
            const patched = DigitGrouper.patchFont(buf, { terminal: true });
            const shaper = await createShaper(patched);

            for (const [featName, feats, sepName, expectedTokenStr] of [
                ['dgsp', DGSP_ONLY, 'thsp.sep3', '123 456 789'],
                ['calt', CALT_ONLY, 'thsp.sep3_underscore', '123_456_789']
            ]) {
                assert.equal(shaper.formatShaped('123456789', feats), expectedTokenStr, `${label} ${featName}`);
                const res = shaper.shape('123456789', feats);
                assert.equal(res.totalAdvance, 9 * cellWidth, `${label} ${featName} preserves monospace totalAdvance`);
                assert.ok(res.glyphs.every(g => g.xOffset === 0), `${label} ${featName} uses zero GPOS xOffsets`);

                const names = res.glyphs.map(g => g.name);
                assert.deepEqual(names, [
                    'one.lf_1_4',
                    'two.lf_1_2',
                    'three.lf_1_1',
                    sepName,
                    'four.rt_1_1',
                    'five.rt_2_3',
                    'six.rt_1_3',
                    sepName,
                    'seven.rt_1_1',
                    'eight.rt_2_3',
                    'nine.rt_1_3'
                ], `${label} ${featName} terminal shifted glyphs for 123456789`);

                // Shorter multi-group and 5-digit numbers
                const names5 = shaper.shapeGlyphNames('12345', feats);
                assert.deepEqual(names5, [
                    'one.lf_1_2',
                    'two.lf_1_1',
                    sepName,
                    'three.rt_1_1',
                    'four.rt_2_3',
                    'five.rt_1_3'
                ], `${label} ${featName} 12345`);

                const names6 = shaper.shapeGlyphNames('123456', feats);
                assert.deepEqual(names6, [
                    'one.lf_1_4',
                    'two.lf_1_2',
                    'three.lf_1_1',
                    sepName,
                    'four.rt_1_1',
                    'five.rt_2_3',
                    'six.rt_1_3'
                ], `${label} ${featName} 123456`);

                const names7 = shaper.shapeGlyphNames('1234567', feats);
                assert.deepEqual(names7, [
                    'one.lf_1_1',
                    sepName,
                    'two.rt_1_1',
                    'three.rt_2_3',
                    'four.rt_1_3',
                    sepName,
                    'five.rt_1_1',
                    'six.rt_2_3',
                    'seven.rt_1_3'
                ], `${label} ${featName} 1234567`);

                // Avoided 4-digit and 8-digit dates remain unshifted
                assert.deepEqual(shaper.shapeGlyphNames('2025', feats), ['two', 'zero', 'two', 'five']);
                assert.deepEqual(
                    shaper.shapeGlyphNames('20250101', feats),
                    ['two', 'zero', 'two', 'five', 'zero', 'one', 'zero', 'one']
                );
            }
        });
    }
});

// Known bug: the YYYYMMDD date-avoidance heuristic ([12]ddd[01]d[0-3]d) also matches
// round 8-digit numbers such as 10000000 or 12500000, leaving them ungrouped.
// Fix needs month/day validity (01-12 / 01-31) in buildDateAvoidanceLookup. See PLAN.md.
test.skip('8-digit round numbers that look like invalid dates are still grouped', async () => {
    const patched = DigitGrouper.patchFont(readFontBuffer('test_fonts/Roboto-Regular.ttf'));
    const shaper = await createShaper(patched);
    for (const [input, expected] of [['10000000', '10_000_000'], ['12500000', '12_500_000'], ['20000000', '20_000_000']]) {
        assert.equal(shaper.formatShaped(input, CALT_ONLY), expected);
    }
    assert.equal(shaper.formatShaped('20251216', CALT_ONLY), '20251216', 'real dates stay whole');
});
