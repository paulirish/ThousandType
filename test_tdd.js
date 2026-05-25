const fs = require('fs');
const opentype = require('opentype.js');
const DigitGrouper = require('./digitgrouper.js');

async function testWoff2() {
    console.log("--- Test: WOFF2 Support ---");
    const woff2Buffer = fs.readFileSync('test_fonts/Roboto-Regular.woff2');
    const arrayBuffer = woff2Buffer.buffer.slice(woff2Buffer.byteOffset, woff2Buffer.byteOffset + woff2Buffer.byteLength);

    try {
        const patchedBuffer = await DigitGrouper.patchFontAsync(arrayBuffer);

        const view = new DataView(patchedBuffer);
        const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));

        let parseBuffer = patchedBuffer;
        if (signature === 'wOF2') {
            const wawoff2 = require('wawoff2');
            const decompressed = await wawoff2.decompress(new Uint8Array(patchedBuffer));
            parseBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
        }

        const font = opentype.parse(parseBuffer);
        console.log("PASS: WOFF2 patched and result is a valid font.");
        console.log("Patched signature:", signature);
        if (signature === 'wOF2') {
            console.log("PASS: Output is still WOFF2.");
        } else {
            console.log("FAIL: Output is not WOFF2 (expected re-compression).");
        }
    } catch (e) {
        console.log("FAIL: WOFF2 patching failed: " + e.stack);
        process.exit(1);
    }
}

function testRobustMerging() {
    console.log("\n--- Test: Robust Merging ---");
    const ttfBuffer = fs.readFileSync('test_fonts/Roboto-Regular.ttf');
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    const originalLookupTypes = originalFont.tables.gpos.lookups.map(l => l.lookupType);
    console.log("Original GPOS lookup types:", originalLookupTypes);

    try {
        const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
        const patchedFont = opentype.parse(patchedBuffer);
        const patchedLookupTypes = patchedFont.tables.gpos.lookups.map(l => l.lookupType);

        console.log("Patched GPOS lookup types:", patchedLookupTypes);

        // Check if we lost any lookup types
        const missingTypes = originalLookupTypes.filter(t => !patchedLookupTypes.includes(t));
        if (missingTypes.length > 0) {
            console.log("FAIL: Lost lookup types: " + missingTypes.join(', '));
            process.exit(1);
        } else {
            console.log("PASS: All original lookup types preserved.");
        }
    } catch (e) {
        console.log("FAIL: Merging failed: " + e.stack);
        process.exit(1);
    }
}

async function runTests() {
    try {
        await testWoff2();
        testRobustMerging();
        console.log("\nAll tests passed successfully.");
    } catch (e) {
        console.error("Test execution failed:", e);
        process.exit(1);
    }
}

runTests();
