const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');
const WriterUtils = require('../../writer-utils.js');

// Helper to inject/replace a table in an ArrayBuffer
function injectTable(arrayBuffer, tag, tableData) {
    const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
    if (!parsed) {
        throw new Error('Failed to parse SFNT directory');
    }
    const { tables } = parsed;
    
    // Extract actual tables data
    const view = new DataView(arrayBuffer);
    tables.forEach(t => {
        t.data = new Uint8Array(arrayBuffer, t.offset, t.length);
    });
    
    // Find the table and replace its data
    const tableIndex = tables.findIndex(t => t.tag === tag);
    if (tableIndex === -1) {
        throw new Error(`Table ${tag} not found`);
    }
    
    tables[tableIndex].data = new Uint8Array(tableData);
    tables[tableIndex].length = tableData.length;
    tables[tableIndex].checksum = WriterUtils.calcChecksum(tables[tableIndex].data);
    
    // Reassemble the SFNT buffer
    let offset = 12 + tables.length * 16;
    tables.forEach(t => {
        offset = (offset + 3) & ~3;
        t.offset = offset;
        offset += t.length;
    });
    
    const outArrayBuffer = new ArrayBuffer((offset + 3) & ~3);
    const outView = new DataView(outArrayBuffer);
    const outBytes = new Uint8Array(outArrayBuffer);
    
    // Write header
    outView.setUint32(0, 0x00010000); // sfntVersion
    outView.setUint16(4, tables.length);
    outView.setUint16(6, 128);
    outView.setUint16(8, 3);
    outView.setUint16(10, 12);
    
    // Write table records
    let recordOffset = 12;
    tables.forEach(t => {
        for (let i = 0; i < 4; i++) {
            outView.setUint8(recordOffset + i, t.tag.charCodeAt(i));
        }
        outView.setUint32(recordOffset + 4, t.checksum);
        outView.setUint32(recordOffset + 8, t.offset);
        outView.setUint32(recordOffset + 12, t.length);
        recordOffset += 16;
    });
    
    // Write table data
    tables.forEach(t => {
        outBytes.set(t.data, t.offset);
    });
    
    return outArrayBuffer;
}

test('rebuildPostTable handles post data < 32 bytes by returning null / falling back', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const ttfArrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);
    
    // Inject a truncated 10-byte post table
    const corruptedPostData = Buffer.alloc(10);
    const corruptedBuffer = injectTable(ttfArrayBuffer, 'post', corruptedPostData);
    
    // Stub opentype.parse to return a dummy font structure so it doesn't throw during initial parsing
    const originalParse = opentype.parse;
    
    // We will parse a valid Roboto-Regular font to use as mock, but we change its charToGlyphIndex, etc.
    const validFont = originalParse(ttfArrayBuffer);
    opentype.parse = () => validFont;
    
    try {
        // This should not crash / throw out-of-bounds error, it should successfully fallback or handle it
        assert.doesNotThrow(() => {
            DigitGrouper.patchFont(corruptedBuffer);
        });
    } finally {
        opentype.parse = originalParse;
    }
});

test('rebuildPostTable handles post table version 2.0 with out-of-bounds numberOfGlyphs count by returning null / falling back', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const ttfArrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);
    
    // Create a version 2.0 post table of 36 bytes, but set numberOfGlyphs to 100
    const corruptedPostData = Buffer.alloc(36);
    corruptedPostData.writeUint32BE(0x00020000, 0); // version 2.0
    corruptedPostData.writeUint16BE(100, 32);       // numberOfGlyphs = 100
    
    const corruptedBuffer = injectTable(ttfArrayBuffer, 'post', corruptedPostData);
    
    // Stub opentype.parse
    const originalParse = opentype.parse;
    const validFont = originalParse(ttfArrayBuffer);
    opentype.parse = () => validFont;
    
    try {
        // This should not crash / throw out-of-bounds error, it should fallback to serial compiler
        assert.doesNotThrow(() => {
            DigitGrouper.patchFont(corruptedBuffer);
        });
    } finally {
        opentype.parse = originalParse;
    }
});
