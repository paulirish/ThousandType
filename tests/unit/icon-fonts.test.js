const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const DigitGrouper = require('../../digitgrouper.js');

test('Patcher skips Google Material Icons font and returns original buffer', async () => {
    const fontPath = path.join(__dirname, '../../test_fonts/googlematerialicons.woff2');
    const buffer = fs.readFileSync(fontPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    const patchedArrayBuffer = await DigitGrouper.patchFontAsync(arrayBuffer);

    // Verify that the output array buffer has exactly the same size and contents
    // as the input buffer (meaning it was returned untouched!)
    assert.strictEqual(patchedArrayBuffer.byteLength, arrayBuffer.byteLength, 'Patched buffer size should match original buffer size exactly');
    const originalView = new Uint8Array(arrayBuffer);
    const patchedView = new Uint8Array(patchedArrayBuffer);
    let identical = true;
    for (let i = 0; i < originalView.length; i++) {
        if (originalView[i] !== patchedView[i]) {
            identical = false;
            break;
        }
    }
    assert.ok(identical, 'Patched buffer bytes must be identical to original bytes');
});
