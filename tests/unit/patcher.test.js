const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');
const WriterUtils = require('../../writer-utils.js');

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
        parts[0] = parts[0] + '-TT';
        expectedPostScript = parts.join('-');
    } else {
        expectedPostScript = origPostScript + '-TT';
    }
    assert.strictEqual(targetNames.postScriptName.en, expectedPostScript, `${platform} postScriptName should be renamed`);
});

test('Apple AAT tables (morx, feat, mort) are stripped during patching', () => {
    // 1. Load a standard TTF test font
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    let arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    // 2. Inject mock Apple AAT tables (feat, morx, mort)
    const mockData = new Uint8Array([0, 1, 2, 3]);
    arrayBuffer = testInjectTable(arrayBuffer, 'feat', mockData);
    arrayBuffer = testInjectTable(arrayBuffer, 'morx', mockData);
    arrayBuffer = testInjectTable(arrayBuffer, 'mort', mockData);

    // Verify they are present before patching
    const beforeTags = getTableTags(arrayBuffer);
    assert.ok(beforeTags.includes('feat'), 'mock feat table should be present');
    assert.ok(beforeTags.includes('morx'), 'mock morx table should be present');
    assert.ok(beforeTags.includes('mort'), 'mock mort table should be present');

    // 3. Patch the font
    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);

    // 4. Verify that AAT tables are stripped in the output
    const afterTags = getTableTags(patchedBuffer);
    assert.ok(!afterTags.includes('feat'), 'feat table should be stripped');
    assert.ok(!afterTags.includes('morx'), 'morx table should be stripped');
    assert.ok(!afterTags.includes('mort'), 'mort table should be stripped');

    // Ensure it's still a valid font that parses
    const font = opentype.parse(patchedBuffer);
    assert.ok(font, 'patched font parses successfully');
});

test('Apple AAT tables (morx, feat) are stripped from system Menlo.ttc if present', () => {
    const systemMenloPath = '/System/Library/Fonts/Menlo.ttc';
    if (!fs.existsSync(systemMenloPath)) {
        // Skip on non-macOS systems (e.g. CI environments running Linux/Windows)
        return;
    }

    const ttcBuffer = fs.readFileSync(systemMenloPath);
    const arrayBuffer = ttcBuffer.buffer.slice(ttcBuffer.byteOffset, ttcBuffer.byteOffset + ttcBuffer.byteLength);

    // Unpack first sub-font from TTC
    const offsets = unpackTtc(arrayBuffer);
    assert.ok(offsets.length > 0, 'Menlo.ttc should have at least one font');
    const subFontBuffer = extractFontFromTtc(arrayBuffer, offsets[0]);

    // Verify it originally has morx and feat tables
    const beforeTags = getTableTags(subFontBuffer);
    assert.ok(beforeTags.includes('feat'), 'original Menlo should contain feat table');
    assert.ok(beforeTags.includes('morx'), 'original Menlo should contain morx table');

    // Patch the font
    const patchedBuffer = DigitGrouper.patchFont(subFontBuffer, { terminal: true });

    // Verify that the patched font has morx/feat stripped
    const afterTags = getTableTags(patchedBuffer);
    assert.ok(!afterTags.includes('feat'), 'patched Menlo should not contain feat table');
    assert.ok(!afterTags.includes('morx'), 'patched Menlo should not contain morx table');

    // Ensure it parses successfully
    const font = opentype.parse(patchedBuffer);
    assert.ok(font, 'patched Menlo parses successfully');
});

function unpackTtc(buffer) {
    const view = new DataView(buffer);
    const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (signature !== 'ttcf') {
        throw new Error('Not a TTC file');
    }
    const numFonts = view.getUint32(8);
    const offsets = [];
    for (let i = 0; i < numFonts; i++) {
        offsets.push(view.getUint32(12 + i * 4));
    }
    return offsets;
}

function extractFontFromTtc(ttcBuffer, fontOffset) {
    const ttcView = new DataView(ttcBuffer);
    const sfntVersion = ttcView.getUint32(fontOffset);
    const numTables = ttcView.getUint16(fontOffset + 4);
    
    const tables = [];
    for (let i = 0; i < numTables; i++) {
        const recordOffset = fontOffset + 12 + i * 16;
        const tag = String.fromCharCode(
            ttcView.getUint8(recordOffset),
            ttcView.getUint8(recordOffset + 1),
            ttcView.getUint8(recordOffset + 2),
            ttcView.getUint8(recordOffset + 3)
        );
        const checksum = ttcView.getUint32(recordOffset + 4);
        const origOffset = ttcView.getUint32(recordOffset + 8);
        const length = ttcView.getUint32(recordOffset + 12);
        
        const data = new Uint8Array(ttcBuffer, origOffset, length);
        tables.push({ tag, checksum, length, data });
    }
    
    tables.sort((a, b) => a.tag.localeCompare(b.tag));
    
    let offset = 12 + numTables * 16;
    tables.forEach(t => {
        while (offset % 4 !== 0) offset++;
        t.newOffset = offset;
        offset += t.length;
    });
    
    const standaloneBuffer = new ArrayBuffer(offset);
    const newBytes = new Uint8Array(standaloneBuffer);
    const newView = new DataView(standaloneBuffer);
    
    newView.setUint32(0, sfntVersion);
    newView.setUint16(4, numTables);
    const entrySelector = Math.floor(Math.log2(numTables));
    const searchRange = Math.pow(2, entrySelector) * 16;
    const rangeShift = numTables * 16 - searchRange;
    newView.setUint16(6, searchRange);
    newView.setUint16(8, entrySelector);
    newView.setUint16(10, rangeShift);
    
    for (let i = 0; i < numTables; i++) {
        const t = tables[i];
        const recordOffset = 12 + i * 16;
        
        for (let j = 0; j < 4; j++) {
            newView.setUint8(recordOffset + j, t.tag.charCodeAt(j));
        }
        newView.setUint32(recordOffset + 4, t.checksum);
        newView.setUint32(recordOffset + 8, t.newOffset);
        newView.setUint32(recordOffset + 12, t.length);
        
        newBytes.set(t.data, t.newOffset);
    }
    
    return standaloneBuffer;
}

function getTableTags(arrayBuffer) {
    const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
    return parsed ? parsed.tables.map(t => t.tag) : [];
}

function testInjectTable(buffer, tag, tableData) {
    const parsed = WriterUtils.parseSfntDirectory(buffer);
    if (!parsed) return buffer;
    const { signature, numTables, tables: entries } = parsed;
    const checksum = WriterUtils.calcChecksum(tableData);

    const existingIndex = entries.findIndex(e => e.tag === tag);
    if (existingIndex !== -1) {
        entries.splice(existingIndex, 1);
    }

    entries.push({
        tag: tag,
        checksum: checksum,
        offset: 0,
        length: tableData.length,
        data: tableData
    });

    entries.sort((a, b) => a.tag.localeCompare(b.tag));

    const newNumTables = entries.length;
    let currentOffset = 12 + 16 * newNumTables;

    entries.forEach(e => {
        const padding = (4 - (e.length % 4)) % 4;
        e.paddedLength = e.length + padding;
        e.newOffset = currentOffset;
        currentOffset += e.paddedLength;
    });

    const totalSize = currentOffset;
    const newBuffer = new ArrayBuffer(totalSize);
    const newView = new DataView(newBuffer);
    const newBytes = new Uint8Array(newBuffer);

    newView.setUint32(0, signature);
    newView.setUint16(4, newNumTables);
    const entrySelector = Math.floor(Math.log2(newNumTables));
    const searchRange = Math.pow(2, entrySelector) * 16;
    const rangeShift = newNumTables * 16 - searchRange;
    newView.setUint16(6, searchRange);
    newView.setUint16(8, entrySelector);
    newView.setUint16(10, rangeShift);

    entries.forEach((e, i) => {
        const dirOffset = 12 + i * 16;
        WriterUtils.writeTag(newView, dirOffset, e.tag);
        newView.setUint32(dirOffset + 4, e.checksum);
        newView.setUint32(dirOffset + 8, e.newOffset);
        newView.setUint32(dirOffset + 12, e.length);

        if (e.data) {
            newBytes.set(e.data, e.newOffset);
        } else {
            const originalData = new Uint8Array(buffer, e.offset, e.length);
            newBytes.set(originalData, e.newOffset);
        }
    });

    return newBuffer;
}
