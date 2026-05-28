const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('./digitgrouper_kern.js');

function testPatchAndParse() {
    const inputPath = path.join(__dirname, '..', 'sample.otf');
    const outputPath = path.join(__dirname, 'patched_sample_kern.otf');

    const buffer = fs.readFileSync(inputPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    console.log('Patching font with kern-based grouper...');
    const patchedArrayBuffer = DigitGrouper.patchFont(arrayBuffer);

    console.log('Writing to scratch/patched_sample_kern.otf...');
    fs.writeFileSync(outputPath, Buffer.from(patchedArrayBuffer));

    try {
        const parsedFont = opentype.parse(patchedArrayBuffer);
        console.log('Successfully parsed with opentype.js.');
        if (parsedFont.tables.gpos) {
            console.log('Features count:', parsedFont.tables.gpos.features.length);
            console.log('Features:', JSON.stringify(parsedFont.tables.gpos.features, null, 2));
        }
    } catch (e) {
        console.error('Failed to parse:', e);
    }
}

testPatchAndParse();
