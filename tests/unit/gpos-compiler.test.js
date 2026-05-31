const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('GPOS Compiler - SinglePos Format 1', () => {
    // We want to test writeGPOS which we will implement.
    // Similar to writeGSUB, we can implement writeGPOS for testing.
    assert.strictEqual(typeof DigitGrouper.writeGPOS, 'function', 'writeGPOS should be exported for testing');
    
    const glyphMap = {
        'zero': 10,
        'one': 11,
        'two': 12,
        'three': 13
    };
    
    // Define a SinglePos Lookup (Type 1) Format 1
    // Shift 'one' and 'two' by 100 units.
    const lookup = {
        lookupType: 1,
        lookupFlag: 0,
        subtables: [{
            posFormat: 1,
            coverage: {
                format: 1,
                glyphs: [11, 12] // 'one', 'two'
            },
            valueFormat: 1, // XPlacement
            valueRecord: { xPlacement: 100 }
        }]
    };
    
    const gposBytes = DigitGrouper.writeGPOS(lookup, glyphMap);
    assert.ok(gposBytes, 'Should compile GPOS bytes');
    
    // We can try to parse it using a mock font structure if opentype.js allows it,
    // or just verify some bytes.
    // GPOS Header: version (4 bytes), scriptList (2 bytes), featureList (2 bytes), lookupList (2 bytes)
    // Version = 0x00010000
    const view = new DataView(gposBytes.buffer, gposBytes.byteOffset, gposBytes.byteLength);
    assert.strictEqual(view.getUint32(0), 0x00010000, 'Version should be 1.0');
    
    // We can parse it using opentype.js GPOS parser if we inject it into a font,
    // or we can just mock a minimal font and parse GPOS table.
    // Opentype.js has an internal GPOS parser.
    // Let's see if we can use it.
    // opentype.js: table.gpos.parse(data, offset)
    // We might need to access opentype.js internals, which might be tricky.
    // Alternatively, we can patch a real font and read its parsed GPOS.
});

test('GPOS Compiler - SinglePos Format 2', () => {
    const glyphMap = {
        'zero': 10,
        'one': 11,
        'two': 12
    };
    
    const lookup = {
        lookupType: 1,
        lookupFlag: 0,
        subtables: [{
            posFormat: 2,
            coverage: {
                format: 1,
                glyphs: [11, 12] // 'one', 'two'
            },
            valueFormat: 1, // XPlacement
            valueRecords: [
                { xPlacement: 100 },
                { xPlacement: 50 }
            ]
        }]
    };
    
    const gposBytes = DigitGrouper.writeGPOS(lookup, glyphMap);
    assert.ok(gposBytes, 'Should compile GPOS bytes');
    
    const view = new DataView(gposBytes.buffer, gposBytes.byteOffset, gposBytes.byteLength);
    assert.strictEqual(view.getUint32(0), 0x00010000, 'Version should be 1.0');
});

test('GPOS Compiler - Chaining Contextual Format 3', () => {
    const glyphMap = {
        'zero': 10,
        'one': 11,
        'two': 12,
        'sep': 15
    };
    
    const lookup = {
        lookupType: 8,
        lookupFlag: 0,
        subtables: [{
            backtrackCoverages: [
                { format: 1, glyphs: [15] } // 'sep'
            ],
            inputCoverages: [
                { format: 1, glyphs: [11, 12] }, // 'one', 'two'
                { format: 1, glyphs: [11, 12] }
            ],
            lookaheadCoverages: [],
            posLookupRecords: [
                { sequenceIndex: 0, lookupListIndex: 0 },
                { sequenceIndex: 1, lookupListIndex: 1 }
            ]
        }]
    };
    
    const gposBytes = DigitGrouper.writeGPOS(lookup, glyphMap);
    assert.ok(gposBytes, 'Should compile GPOS bytes');
    
    const view = new DataView(gposBytes.buffer, gposBytes.byteOffset, gposBytes.byteLength);
    assert.strictEqual(view.getUint32(0), 0x00010000, 'Version should be 1.0');
    
    const lookupListOffset = view.getUint16(8);
    const lookupOffset = lookupListOffset + view.getUint16(lookupListOffset + 2);
    
    const lookupType = view.getUint16(lookupOffset);
    assert.strictEqual(lookupType, 8, 'LookupType should be 8');
    
    const subtableOffset = lookupOffset + view.getUint16(lookupOffset + 6); // lookupTable: lookupType(2), lookupFlag(2), subTableCount(2), subTableOffsets[0]
    
    let p = subtableOffset;
    const posFormat = view.getUint16(p);
    assert.strictEqual(posFormat, 3, 'PosFormat should be 3');
    p += 2;
    
    const backtrackCount = view.getUint16(p);
    assert.strictEqual(backtrackCount, 1, 'BacktrackGlyphCount should be 1');
    p += 2;
    
    const backtrackOffset = view.getUint16(p);
    assert.notStrictEqual(backtrackOffset, 1, 'Backtrack offset should not be 1 (bug: duplicate count)');
    
    const backtrackCoverageFormat = view.getUint16(subtableOffset + backtrackOffset);
    assert.ok(backtrackCoverageFormat === 1 || backtrackCoverageFormat === 2, 'Backtrack coverage should be format 1 or 2');
    
    p += 2; // skip backtrack offset
    
    const inputCount = view.getUint16(p);
    assert.strictEqual(inputCount, 2, 'InputGlyphCount should be 2');
    p += 2;
    
    const inputOffset1 = view.getUint16(p);
    assert.notStrictEqual(inputOffset1, 2, 'Input offset should not be 2 (bug: duplicate count)');
    const inputCoverageFormat = view.getUint16(subtableOffset + inputOffset1);
    assert.ok(inputCoverageFormat === 1 || inputCoverageFormat === 2, 'Input coverage should be format 1 or 2');
});

