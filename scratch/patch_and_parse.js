const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../digitgrouper.js');

function testPatchAndParse() {
    const inputPath = path.join(__dirname, '..', 'sample.otf');
    const outputPath = path.join(__dirname, 'patched_sample.otf');

    const buffer = fs.readFileSync(inputPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    const patchedArrayBuffer = DigitGrouper.patchFont(arrayBuffer);

    try {
        const parsedFont = opentype.parse(patchedArrayBuffer);
        if (parsedFont.tables.gpos) {
            const gpos = parsedFont.tables.gpos;
            console.log('Lookup 2 Subtables:', JSON.stringify(gpos.lookups[2].subtables, null, 2));
        }
    } catch (e) {
        console.error('Error parsing patched font:', e);
    }
}

testPatchAndParse();
