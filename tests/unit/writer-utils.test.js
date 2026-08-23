const test = require('node:test');
const assert = require('node:assert');
const WriterUtils = require('../../writer-utils.js');

test('WriterUtils.calcChecksum', async (t) => {
    await t.test('calculates correct checksum for 4-byte aligned data', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
        const expected = 0x01020304 >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('calculates correct checksum for multiple 4-byte blocks', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
        const expected = (0x01020304 + 0x05060708) >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles unsigned 32-bit overflow correctly', () => {
        const data = new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x01]);
        const expected = (0xFFFFFFFF + 0x00000001) >>> 0; // Should be 0
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles unaligned data (1 byte extra)', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]);
        const expected = (0x01020304 + 0x05000000) >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles unaligned data (2 bytes extra)', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
        const expected = (0x01020304 + 0x05060000) >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles unaligned data (3 bytes extra)', () => {
        const data = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);
        const expected = (0x01020304 + 0x05060700) >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles data shorter than 4 bytes', () => {
        const data = new Uint8Array([0x01, 0x02]);
        const expected = 0x01020000 >>> 0;
        assert.strictEqual(WriterUtils.calcChecksum(data), expected);
    });

    await t.test('handles empty data', () => {
        const data = new Uint8Array([]);
        assert.strictEqual(WriterUtils.calcChecksum(data), 0);
    });
});

test('WriterUtils.parseSfntDirectory rejects malformed table directories', async (t) => {
    await t.test('rejects a truncated table record instead of throwing', () => {
        const data = new Uint8Array(12);
        const view = new DataView(data.buffer);
        view.setUint32(0, 0x00010000);
        view.setUint16(4, 1);

        assert.doesNotThrow(() => WriterUtils.parseSfntDirectory(data.buffer));
        assert.strictEqual(WriterUtils.parseSfntDirectory(data.buffer), null);
    });

    await t.test('rejects a table range extending beyond the font data', () => {
        const data = new Uint8Array(28);
        const view = new DataView(data.buffer);
        view.setUint32(0, 0x00010000);
        view.setUint16(4, 1);
        WriterUtils.writeTag(view, 12, 'head');
        view.setUint32(20, 24);
        view.setUint32(24, 8);

        assert.strictEqual(WriterUtils.parseSfntDirectory(data.buffer), null);
    });
});
