const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');
const WriterUtils = require('../../writer-utils.js');

// Helper to inject tables
function injectTables(arrayBuffer, tableMapToInject) {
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
    
    // Replace/inject tables
    for (const [tag, data] of Object.entries(tableMapToInject)) {
        const tableIndex = tables.findIndex(t => t.tag === tag);
        if (tableIndex === -1) {
            tables.push({
                tag: tag,
                data: new Uint8Array(data),
                length: data.length,
                checksum: WriterUtils.calcChecksum(data),
                offset: 0
            });
        } else {
            tables[tableIndex].data = new Uint8Array(data);
            tables[tableIndex].length = data.length;
            tables[tableIndex].checksum = WriterUtils.calcChecksum(tables[tableIndex].data);
        }
    }
    
    // Reassemble SFNT
    let offset = 12 + tables.length * 16;
    tables.forEach(t => {
        offset = (offset + 3) & ~3;
        t.offset = offset;
        offset += t.length;
    });
    
    const outArrayBuffer = new ArrayBuffer((offset + 3) & ~3);
    const outView = new DataView(outArrayBuffer);
    const outBytes = new Uint8Array(outArrayBuffer);
    
    outView.setUint32(0, 0x00010000);
    outView.setUint16(4, tables.length);
    outView.setUint16(6, 128);
    outView.setUint16(8, 3);
    outView.setUint16(10, 12);
    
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
    
    tables.forEach(t => {
        outBytes.set(t.data, t.offset);
    });
    
    return outArrayBuffer;
}

test('rebuildGlyfAndLoca guards against loca format 0 offset overflow', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const ttfArrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);
    
    const originalParse = opentype.parse;
    const validFont = originalParse(ttfArrayBuffer);
    const numGlyphs = validFont.glyphs.length;
    const parsed = WriterUtils.parseSfntDirectory(ttfArrayBuffer);
    
    // 1. Create a large glyf table (e.g. 132,000 bytes)
    const largeGlyfData = new Uint8Array(132000);
    
    // 2. Create loca format 0 table of correct size
    // All glyphs map to 0 except the last one maps to 132,000 (divided by 2 -> 66,000)
    const newLocaData = new Uint8Array((numGlyphs + 1) * 2);
    const newLocaView = new DataView(newLocaData.buffer);
    for (let i = 0; i < numGlyphs; i++) {
        newLocaView.setUint16(i * 2, 0);
    }
    newLocaView.setUint16(numGlyphs * 2, 66000); // 132,000 / 2
    
    // 3. Modify head table to set indexToLocFormat to 0 (short format)
    const headEntry = parsed.tables.find(t => t.tag === 'head');
    const headData = new Uint8Array(ttfArrayBuffer, headEntry.offset, headEntry.length);
    const newHeadData = new Uint8Array(headData);
    const newHeadView = new DataView(newHeadData.buffer);
    newHeadView.setInt16(50, 0); // indexToLocFormat = 0
    
    const corruptedBuffer = injectTables(ttfArrayBuffer, {
        'glyf': largeGlyfData,
        'loca': newLocaData,
        'head': newHeadData
    });
    
    opentype.parse = () => validFont;
    
    try {
        let fallbackCalled = false;
        // Intercept patchFontFallback or check console logs to verify that patchTTFBinary returned null
        const originalConsoleLog = console.log;
        console.log = (...args) => {
            if (args[0] && args[0].includes('patchTTFBinary FAILED (returned null)')) {
                fallbackCalled = true;
            }
            originalConsoleLog(...args);
        };
        
        const result = DigitGrouper.patchFont(corruptedBuffer);
        console.log = originalConsoleLog;
        
        assert.ok(fallbackCalled, 'patchTTFBinary should fail and fall back to serial compiler');
        assert.ok(result, 'patchFont should succeed via fallback path');
    } finally {
        opentype.parse = originalParse;
    }
});
