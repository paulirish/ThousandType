const fs = require('fs');
const path = require('path');

function checkHeader() {
    const filePath = path.join(__dirname, 'patched_sample.otf');
    if (!fs.existsSync(filePath)) {
        console.error(`File not found: ${filePath}. Please run patch_and_parse.js first.`);
        return;
    }
    const buffer = fs.readFileSync(filePath);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

    const sfntVersion = view.getUint32(0);
    const numTables = view.getUint16(4);
    const searchRange = view.getUint16(6);
    const entrySelector = view.getUint16(8);
    const rangeShift = view.getUint16(10);

    console.log('--- Patched Font Header ---');
    console.log(`SFNT Version: 0x${sfntVersion.toString(16)}`);
    console.log(`numTables: ${numTables}`);
    console.log(`searchRange: ${searchRange}`);
    console.log(`entrySelector: ${entrySelector}`);
    console.log(`rangeShift: ${rangeShift}`);

    // Manual Calculation
    const expectedEntrySelector = Math.floor(Math.log2(numTables));
    const expectedSearchRange = Math.pow(2, expectedEntrySelector) * 16;
    const expectedRangeShift = numTables * 16 - expectedSearchRange;

    console.log('--- Expected Values ---');
    console.log(`Expected entrySelector: ${expectedEntrySelector}`);
    console.log(`Expected searchRange: ${expectedSearchRange}`);
    console.log(`Expected rangeShift: ${expectedRangeShift}`);

    let valid = true;
    if (searchRange !== expectedSearchRange) {
        console.error(`Mismatch: searchRange is ${searchRange}, expected ${expectedSearchRange}`);
        valid = false;
    }
    if (entrySelector !== expectedEntrySelector) {
        console.error(`Mismatch: entrySelector is ${entrySelector}, expected ${expectedEntrySelector}`);
        valid = false;
    }
    if (rangeShift !== expectedRangeShift) {
        console.error(`Mismatch: rangeShift is ${rangeShift}, expected ${expectedRangeShift}`);
        valid = false;
    }

    if (valid) {
        console.log('Table directory search parameters are CORRECT.');
    } else {
        console.log('Table directory search parameters are INCORRECT.');
    }
}

checkHeader();
