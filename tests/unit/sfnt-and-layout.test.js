const test = require('node:test');
const assert = require('node:assert/strict');
const SFNT = require('../../src/sfnt.js');
const OTLayout = require('../../src/ot-layout.js');

test('SFNT.calcChecksum', async (t) => {
    await t.test('calculates correct checksum for 4-byte aligned data', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
        assert.equal(SFNT.calcChecksum(data), 0x01020304 >>> 0);
    });

    await t.test('calculates correct checksum for multiple 4-byte blocks', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
        assert.equal(SFNT.calcChecksum(data), (0x01020304 + 0x05060708) >>> 0);
    });

    await t.test('handles unsigned 32-bit overflow correctly', () => {
        const data = new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x01]);
        assert.equal(SFNT.calcChecksum(data), 0);
    });

    await t.test('handles unaligned data (1, 2, 3 bytes extra)', () => {
        assert.equal(
            SFNT.calcChecksum(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05])),
            (0x01020304 + 0x05000000) >>> 0
        );
        assert.equal(
            SFNT.calcChecksum(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06])),
            (0x01020304 + 0x05060000) >>> 0
        );
        assert.equal(
            SFNT.calcChecksum(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07])),
            (0x01020304 + 0x05060700) >>> 0
        );
    });

    await t.test('handles data shorter than 4 bytes and empty ArrayBuffer', () => {
        assert.equal(SFNT.calcChecksum(new Uint8Array([0x01, 0x02])), 0x01020000 >>> 0);
        assert.equal(SFNT.calcChecksum(new Uint8Array([]).buffer), 0);
    });
});

test('SFNT.parseDirectory parses valid headers and rejects malformed directories', async (t) => {
    await t.test('rejects buffers shorter than 12 bytes', () => {
        assert.equal(SFNT.parseDirectory(new ArrayBuffer(8)), null);
    });

    await t.test('rejects a truncated table record instead of throwing', () => {
        const data = new Uint8Array(12);
        const view = new DataView(data.buffer);
        view.setUint32(0, 0x00010000);
        view.setUint16(4, 1);

        assert.doesNotThrow(() => SFNT.parseDirectory(data.buffer));
        assert.equal(SFNT.parseDirectory(data.buffer), null);
    });

    await t.test('rejects a table range extending beyond the font data', () => {
        const data = new Uint8Array(28);
        const view = new DataView(data.buffer);
        view.setUint32(0, 0x00010000);
        view.setUint16(4, 1);
        SFNT.writeTag(view, 12, 'head');
        view.setUint32(20, 24);
        view.setUint32(24, 8);

        assert.equal(SFNT.parseDirectory(data.buffer), null);
    });

    await t.test('parses valid table directory and readTag/writeTag round-trip', () => {
        const data = new Uint8Array(32);
        const view = new DataView(data.buffer);
        view.setUint32(0, 0x00010000);
        view.setUint16(4, 1);
        SFNT.writeTag(view, 12, 'head');
        view.setUint32(16, 0x12345678);
        view.setUint32(20, 28);
        view.setUint32(24, 4);

        assert.equal(SFNT.readTag(view, 12), 'head');
        const parsed = SFNT.parseDirectory(data.buffer);
        assert.equal(parsed.signature, 0x00010000);
        assert.equal(parsed.numTables, 1);
        assert.deepEqual(parsed.tableMap.head, {
            tag: 'head',
            checksum: 0x12345678,
            offset: 28,
            length: 4
        });
    });
});

test('SFNT & OTLayout binary building blocks (BinaryWriter, writeCoverage, writeScriptList, writeFeatureList, writeLookupList, mergeLookupList)', async (t) => {
    await t.test('BinaryWriter primitives write big-endian bytes and track pointer', () => {
        const w = new SFNT.BinaryWriter();
        w.addByte(0xAB);
        w.addUShort(0x1234);
        w.addShort(-2);
        w.addULong(0x01020304);
        w.addBytes([9, 10]);
        w.addTag('GSUB');
        assert.equal(w.getPointer(), 15);
        assert.deepEqual(Array.from(w.getData()), [
            0xAB, 0x12, 0x34, 0xFF, 0xFE, 0x01, 0x02, 0x03, 0x04, 9, 10, 0x47, 0x53, 0x55, 0x42
        ]);
    });

    await t.test('writeCoverage supports Format 1, Format 2, and rejects unknown formats', () => {
        const w1 = new SFNT.BinaryWriter();
        OTLayout.writeCoverage(w1, { format: 1, glyphs: [5, 8] });
        assert.deepEqual(Array.from(w1.getData()), [0, 1, 0, 2, 0, 5, 0, 8]);

        const w2 = new SFNT.BinaryWriter();
        OTLayout.writeCoverage(w2, {
            format: 2,
            ranges: [{ start: 10, end: 12, index: 0 }]
        });
        assert.deepEqual(Array.from(w2.getData()), [0, 2, 0, 1, 0, 10, 0, 12, 0, 0]);

        const w3 = new SFNT.BinaryWriter();
        assert.throws(() => OTLayout.writeCoverage(w3, { format: 3 }), /Coverage Format 3 not implemented/);
    });

    await t.test('writeScriptList handles null defaultLangSys and langSysRecords', () => {
        const w = new SFNT.BinaryWriter();
        OTLayout.writeScriptList(w, [
            {
                tag: 'DFLT',
                script: {
                    defaultLangSys: null,
                    langSysRecords: [
                        { tag: 'ROM ', langSys: { reqFeatureIndex: 0xffff, featureIndexes: [0] } }
                    ]
                }
            },
            {
                tag: 'latn',
                script: {
                    defaultLangSys: { requiredFeatureIndex: 1, featureIndexes: [0, 2] },
                    langSysRecords: []
                }
            }
        ]);
        const bytes = w.getData();
        const view = new DataView(bytes.buffer);
        assert.equal(view.getUint16(0), 2);
        const dfltOffset = view.getUint16(6);
        assert.equal(view.getUint16(dfltOffset), 0, 'null defaultLangSys writes 0 offset');
        assert.equal(view.getUint16(dfltOffset + 2), 1, '1 langSysRecord');
        const latnOffset = view.getUint16(12);
        assert.notEqual(view.getUint16(latnOffset), 0, 'latn has non-zero defaultLangSys offset');
    });

    await t.test('writeFeatureList, writeLookupList, and mergeLookupList compute valid offsets', () => {
        const fw = new SFNT.BinaryWriter();
        OTLayout.writeFeatureList(fw, [{ tag: 'calt', feature: { featureParams: 0, lookupListIndexes: [1, 2] } }]);
        const fView = new DataView(fw.getData().buffer);
        assert.equal(fView.getUint16(0), 1);
        const fOff = fView.getUint16(6);
        assert.equal(fView.getUint16(fOff + 2), 2);
        assert.equal(fView.getUint16(fOff + 4), 1);

        const lw = new SFNT.BinaryWriter();
        OTLayout.writeLookupList(lw, [new Uint8Array([1, 2]), new Uint8Array([3, 4])], (w, item) => w.addBytes(item));
        const origList = lw.getData();
        const merged = OTLayout.mergeLookupList(origList, [new Uint8Array([5, 6])], [0]);
        const mView = new DataView(merged.buffer);
        assert.equal(mView.getUint16(0), 3, 'lookupCount increased from 2 to 3');
        assert.equal(mView.getUint16(2), 8, 'original offset shifted by +2');
        assert.equal(mView.getUint16(4), 10, 'original offset shifted by +2');
        assert.equal(mView.getUint16(6), 12, 'new lookup offset points right after existing tables');
        assert.deepEqual(Array.from(merged.subarray(8)), [1, 2, 3, 4, 5, 6]);
    });

    await t.test('mergeLookupList avoids uint16 offset overflow when original LookupList exceeds 64KB', () => {
        // Mimic ChromaType / Extension-lookup GSUB tables: small lookup headers near the front,
        // large subtable payload pushing total LookupList length past 65,535 bytes.
        const payloadSize = 70000;
        const origCount = 2;
        const origHeaderSize = 2 + origCount * 2; // 6 bytes
        const origList = new Uint8Array(origHeaderSize + payloadSize);
        const origView = new DataView(origList.buffer);
        origView.setUint16(0, origCount);
        origView.setUint16(2, 6);
        origView.setUint16(4, 16);
        // Marker bytes at the start of each original lookup table
        origList.set([0xAA, 0xBB, 0xCC, 0xDD], 6);
        origList.set([0x11, 0x22, 0x33, 0x44], 16);

        const newLookup0 = new Uint8Array([0x01, 0x00, 0x00, 0x01]);
        const newLookup1 = new Uint8Array([0x08, 0x00, 0x00, 0x01, 0xFE, 0xED]);
        const merged = OTLayout.mergeLookupList(origList, [newLookup0, newLookup1], [0, newLookup0.length]);
        const mView = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);

        assert.equal(mView.getUint16(0), 4, 'lookupCount increased from 2 to 4');

        // Verify original lookup 0 and 1 offsets and bytes
        const off0 = mView.getUint16(2);
        const off1 = mView.getUint16(4);
        assert.deepEqual(Array.from(merged.subarray(off0, off0 + 4)), [0xAA, 0xBB, 0xCC, 0xDD]);
        assert.deepEqual(Array.from(merged.subarray(off1, off1 + 4)), [0x11, 0x22, 0x33, 0x44]);

        // Verify new lookup 2 and 3 offsets and bytes (must NOT wrap modulo 65536)
        const off2 = mView.getUint16(6);
        const off3 = mView.getUint16(8);
        assert.deepEqual(Array.from(merged.subarray(off2, off2 + newLookup0.length)), Array.from(newLookup0));
        assert.deepEqual(Array.from(merged.subarray(off3, off3 + newLookup1.length)), Array.from(newLookup1));
    });

    await t.test('mergeLookupList throws if neither layout fits within uint16 offsets', () => {
        const origList = new Uint8Array(65540);
        const origView = new DataView(origList.buffer);
        origView.setUint16(0, 1);
        origView.setUint16(2, 65500);
        assert.throws(
            () => OTLayout.mergeLookupList(origList, [new Uint8Array(100)], [0]),
            /uint16/i
        );
    });

    await t.test('compileGSUB Lookup Type 1 handles empty substitution map gracefully', () => {
        const bytes = OTLayout.compileGSUB(1, { substitutions: { missingA: 'missingB' } }, { zero: 1 });
        assert.ok(bytes instanceof Uint8Array);
        assert.ok(bytes.length > 0);
    });
});
