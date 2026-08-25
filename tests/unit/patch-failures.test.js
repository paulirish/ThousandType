const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const DigitGrouper = require('../../digitgrouper.js');

test('Supplemental compatibility: SF Pro semibold italic should not crash', (t) => {
    const fontPath = path.join(__dirname, '../../test_fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_semibold-italic.ttf');
    if (!fs.existsSync(fontPath)) return t.skip(`optional proprietary fixture not installed: ${fontPath}`);
    const buffer = fs.readFileSync(fontPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    
    // This should not throw "Cannot read properties of undefined (reading 'replace')"
    assert.doesNotThrow(() => {
        DigitGrouper.patchFont(arrayBuffer);
    });
});
