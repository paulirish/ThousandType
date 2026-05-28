const fs = require('fs');
const path = require('path');
const assert = require('assert');
const opentype = require('opentype.js');
const digitgrouper = require('../digitgrouper.js');

const glyphMap = {
  '.notdef': 0,
  'space': 1,
  'a': 2,
  'a.alt': 3,
  'b': 4,
  'b.alt': 5,
  'c': 6,
  'c.alt': 7,
  'd': 8,
  'f': 9,
  'i': 10,
  'f_i': 11,
  'f_f_i': 12
};

// Use Changa-Regular.ttf since it contains GSUB, GPOS, and GDEF tables
const baseFontBuf = fs.readFileSync(path.join(__dirname, '../test_fonts/Changa-Regular.ttf'));

// Helpers to inject/parse GSUB/GPOS/GDEF tables
function injectTable(buffer, tag, tableData) {
    const data = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const numTables = data.getUint16(4);
    let tableOffset = 12;
    let tableIndex = -1;
    for (let i = 0; i < numTables; i++) {
        const tableTag = String.fromCharCode(
            data.getUint8(tableOffset),
            data.getUint8(tableOffset + 1),
            data.getUint8(tableOffset + 2),
            data.getUint8(tableOffset + 3)
        );
        if (tableTag === tag) {
            tableIndex = i;
            break;
        }
        tableOffset += 16;
    }
    
    if (tableIndex === -1) {
        throw new Error("Table " + tag + " not found in base font");
    }
    
    const newTableOffset = (buffer.length + 3) & ~3;
    const newBuffer = Buffer.alloc(newTableOffset + ((tableData.length + 3) & ~3));
    buffer.copy(newBuffer, 0, 0, buffer.length);
    
    newBuffer.writeUint32BE(newTableOffset, tableOffset + 8);
    newBuffer.writeUint32BE(tableData.length, tableOffset + 12);
    tableData.copy(newBuffer, newTableOffset, 0, tableData.length);
    
    let sum = 0;
    for (let i = 0; i < (tableData.length + 3) & ~3; i += 4) {
        sum += newBuffer.readUint32BE(newTableOffset + i);
    }
    sum = sum % 0x100000000;
    newBuffer.writeUint32BE(sum, tableOffset + 4);
    
    return newBuffer;
}

function wrapSubtable(subtableBytes, lookupType) {
    const scriptList = Buffer.from('000144464c540008000400000000ffff00010000', 'hex');
    const featureList = Buffer.from('0001746573740008000000010000', 'hex');
    
    const lookupTableHead = Buffer.alloc(8);
    lookupTableHead.writeUint16BE(lookupType, 0);
    lookupTableHead.writeUint16BE(0, 2);
    lookupTableHead.writeUint16BE(1, 4);
    lookupTableHead.writeUint16BE(8, 6); // offset 8 (immediately following lookupTableHead)
    
    const lookupList = Buffer.concat([
        Buffer.from('00010004', 'hex'), // 1 lookup, offset 4
        lookupTableHead,
        subtableBytes
    ]);
    
    const header = Buffer.from('00010000000a001e002c', 'hex');
    return Buffer.concat([header, scriptList, featureList, lookupList]);
}

// Cleans objects and normalizes types (specifically mapping undefined in arrays to null,
// and stripping undefined keys in objects, to match JSON expectations).
function cleanObject(obj, isArrayElement = false) {
    if (obj === undefined) {
        return isArrayElement ? null : undefined;
    }
    if (obj === null) return null;
    if (Array.isArray(obj)) {
        return obj.map(item => cleanObject(item, true));
    }
    if (typeof obj === 'object') {
        const cleaned = {};
        for (let key in obj) {
            if (key === 'tableName' || key === 'fields') continue;
            const val = obj[key];
            if (val === undefined) continue;
            let targetKey = key;
            // Normalize deltaGlyphID/posFormat/etc
            if (key === 'deltaGlyphID') targetKey = 'deltaGlyphId';
            cleaned[targetKey] = cleanObject(val, false);
        }
        return cleaned;
    }
    return obj;
}

let failed = false;

// 1. Run target GSUB compiler tests (TDD Phase 1 - Expecting FAILURE)
console.log('--- Running Target GSUB Compiler Tests ---');
const gsubFiles = fs.readdirSync(path.join(__dirname, 'fixtures'))
    .filter(f => f.startsWith('gsub_type') && f.endsWith('.json'));

for (const file of gsubFiles) {
    const filepath = path.join(__dirname, 'fixtures', file);
    const fixture = JSON.parse(fs.readFileSync(filepath, 'utf8'));
    
    try {
        console.log(`Running test: ${fixture.test_name}...`);
        const compiledBytes = digitgrouper.writeGSUB(fixture.lookup_type, fixture.input_rules, glyphMap);
        const compiledHex = Buffer.from(compiledBytes).toString('hex').toLowerCase();
        const expectedHex = fixture.expected_binary_hex.toLowerCase();
        
        assert.strictEqual(compiledHex, expectedHex);
        console.log(`  PASS: ${fixture.test_name}`);
    } catch (err) {
        console.error(`  FAIL: ${fixture.test_name}`);
        console.error(`    Error: ${err.message}`);
        if (err.actual && err.expected) {
            console.error(`    Expected: ${err.expected}`);
            console.error(`    Actual:   ${err.actual}`);
        }
        failed = true;
    }
}

// 2. Run layout test fixtures (opentype.js baseline - Expecting PASS)
console.log('\n--- Running opentype.js Baseline Layout Tests ---');
const layoutFixturesPath = path.join(__dirname, 'fixtures/layout_test_fixtures.json');
const layoutFixtures = JSON.parse(fs.readFileSync(layoutFixturesPath, 'utf8'));

for (const [index, fixture] of layoutFixtures.entries()) {
    const testName = fixture.testName || `Fixture #${index}`;
    const tableTag = fixture.table.toUpperCase();
    
    try {
        if (fixture.type === 'parse') {
            let parsedSubtable;
            if (fixture.subtableOnly) {
                const subtableBytes = wrapSubtable(Buffer.from(fixture.inputHex, 'hex'), fixture.lookupType);
                const newFontBuf = injectTable(baseFontBuf, tableTag, subtableBytes);
                const font = opentype.parse(newFontBuf.buffer.slice(newFontBuf.byteOffset, newFontBuf.byteOffset + newFontBuf.byteLength));
                parsedSubtable = font.tables[fixture.table].lookups[0].subtables[0];
            } else {
                const newFontBuf = injectTable(baseFontBuf, tableTag, Buffer.from(fixture.inputHex, 'hex'));
                const font = opentype.parse(newFontBuf.buffer.slice(newFontBuf.byteOffset, newFontBuf.byteOffset + newFontBuf.byteLength));
                parsedSubtable = font.tables[fixture.table];
            }
            
            const cleanedParsed = cleanObject(parsedSubtable);
            const cleanedExpected = cleanObject(fixture.expected);
            
            assert.deepStrictEqual(cleanedParsed, cleanedExpected);
        } else if (fixture.type === 'write') {
            let compiledHex;
            try {
                if (fixture.subtableOnly) {
                    const gsubStructure = {
                      version: 1,
                      scripts: [{ tag: 'DFLT', script: { defaultLangSys: { reserved: 0, reqFeatureIndex: 65535, featureIndexes: [0] }, langSysRecords: [] } }],
                      features: [{ tag: 'test', feature: { featureParams: 0, lookupListIndexes: [0] } }],
                      lookups: [{ lookupType: fixture.lookupType, lookupFlag: 0, subtables: [fixture.input] }]
                    };
                    const font = new opentype.Font({
                        familyName: 'TestFamily',
                        styleName: 'TestStyle',
                        unitsPerEm: 1000,
                        ascender: 800,
                        descender: -200
                    });
                    font.tables.gsub = gsubStructure;
                    const tables = font.toTables();
                    const gsubTable = tables.fields.find(f => f.name === 'GSUB table').value;
                    const subtableTable = gsubTable.lookups.lookup0.subtable0;
                    compiledHex = Buffer.from(subtableTable.encode()).toString('hex').toLowerCase();
                } else {
                    const font = new opentype.Font({
                        familyName: 'TestFamily',
                        styleName: 'TestStyle',
                        unitsPerEm: 1000,
                        ascender: 800,
                        descender: -200
                    });
                    font.tables.gsub = fixture.input;
                    const tables = font.toTables();
                    const gsubTable = tables.fields.find(f => f.name === 'GSUB table').value;
                    compiledHex = Buffer.from(gsubTable.encode()).toString('hex').toLowerCase();
                }
                
                assert.strictEqual(compiledHex, fixture.expectedHex.toLowerCase());
            } catch (writeErr) {
                // If opentype.js doesn't support writing this lookup type, skip it
                if (writeErr.message.includes('Unable to write GSUB lookup type')) {
                    console.log(`  SKIP: ${testName} (Writing lookup type not supported by opentype.js)`);
                    continue;
                }
                throw writeErr;
            }
        }
        console.log(`  PASS: ${testName}`);
    } catch (err) {
        console.error(`  FAIL: ${testName}`);
        console.error(`    Error: ${err.message}`);
        if (err.actual && err.expected) {
            console.error(`    Expected: ${JSON.stringify(err.expected)}`);
            console.error(`    Actual:   ${JSON.stringify(err.actual)}`);
        }
        failed = true;
    }
}

if (failed) {
    console.error('\nSome tests failed!');
    process.exit(1);
} else {
    console.log('\nAll tests passed successfully!');
    process.exit(0);
}
