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
            process.exit(1);
        }
    } catch (e) {
        console.log("FAIL: WOFF2 patching failed: " + e.stack);
        process.exit(1);
    }
}

function testRobustMerging() {
    console.log("\n--- Test: Robust Merging & Rule Verification ---");
    const ttfBuffer = fs.readFileSync('test_fonts/Roboto-Regular.ttf');
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    
    // Original GPOS
    const originalGPOSLookupTypes = originalFont.tables.gpos ? originalFont.tables.gpos.lookups.map(l => l.lookupType) : [];
    console.log("Original GPOS lookup types:", originalGPOSLookupTypes);
    
    // Original GSUB
    const originalGSUBLookupTypes = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.map(l => l.lookupType) : [];
    console.log("Original GSUB lookup types:", originalGSUBLookupTypes);

    try {
        const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
        const patchedFont = opentype.parse(patchedBuffer);
        
        // 1. Verify GPOS is preserved exactly
        const gpos = patchedFont.tables.gpos;
        const patchedGPOSLookupTypes = gpos ? gpos.lookups.map(l => l.lookupType) : [];
        console.log("Patched GPOS lookup types:", patchedGPOSLookupTypes);
        
        if (JSON.stringify(originalGPOSLookupTypes) !== JSON.stringify(patchedGPOSLookupTypes)) {
            console.log("FAIL: GPOS lookup types mismatch!");
            process.exit(1);
        }
        console.log("PASS: GPOS preserved exactly.");

        // 2. Verify GSUB is merged robustly and has our new lookups
        const gsub = patchedFont.tables.gsub;
        const patchedGSUBLookupTypes = gsub ? gsub.lookups.map(l => l.lookupType) : [];
        console.log("Patched GSUB lookup types:", patchedGSUBLookupTypes);

        // All original GSUB lookups should be at the beginning
        const preservedGSUBTypes = patchedGSUBLookupTypes.slice(0, originalGSUBLookupTypes.length);
        if (JSON.stringify(originalGSUBLookupTypes) !== JSON.stringify(preservedGSUBTypes)) {
            console.log("FAIL: Original GSUB lookups not preserved at start!");
            process.exit(1);
        }
        console.log("PASS: Original GSUB lookups preserved.");

        // We added 3 lookups: Type 2, Type 8, Type 4
        const addedTypes = patchedGSUBLookupTypes.slice(originalGSUBLookupTypes.length);
        console.log("Added GSUB lookup types:", addedTypes);
        if (JSON.stringify(addedTypes) !== JSON.stringify([2, 8, 4])) {
            console.log("FAIL: Expected added lookup types [2, 8, 4], got:", addedTypes);
            process.exit(1);
        }
        console.log("PASS: Added GSUB lookup types are correct ([2, 8, 4]).");

        // 3. Verify 'calt' feature in GSUB
        const calt = gsub.features.find(f => f.tag === 'calt');
        if (!calt) {
            console.log("FAIL: 'calt' feature missing in GSUB.");
            process.exit(1);
        }
        console.log("PASS: 'calt' feature found in GSUB.");

        // Verify it links to our 3 lookups
        const expectedIndexes = [
            originalGSUBLookupTypes.length,
            originalGSUBLookupTypes.length + 1,
            originalGSUBLookupTypes.length + 2
        ];
        
        const lookupIndexes = calt.feature.lookupListIndexes;
        const lastThree = lookupIndexes.slice(-3);
        if (JSON.stringify(lastThree) !== JSON.stringify(expectedIndexes)) {
             console.log(`FAIL: 'calt' feature should end with lookup indexes ${expectedIndexes}, found ${lookupIndexes}`);
             process.exit(1);
        }
        console.log("PASS: 'calt' correctly links to our new lookups.");

        // 4. Verify Lookup Type 8 structure (our second added lookup)
        const chainLookup = gsub.lookups[expectedIndexes[1]];
        if (chainLookup.lookupType !== 8) {
            console.log(`FAIL: Expected Lookup Type 8, found ${chainLookup.lookupType}`);
            process.exit(1);
        }
        console.log("PASS: Found Lookup Type 8 for grouping.");

        const subtable = chainLookup.subtables[0];
        if (!subtable.lookaheadCoverage || subtable.lookaheadCoverage.length !== 5) {
             console.log("FAIL: Expected 5 lookahead coverages, got:", subtable.lookaheadCoverage ? subtable.lookaheadCoverage.length : 'none');
             process.exit(1);
        }
        console.log("PASS: GSUB Type 8 lookahead structure is valid.");

    } catch (e) {
        console.log("FAIL: Merging failed: " + e.stack);
        process.exit(1);
    }
}

async function runTests() {
    try {
        await testWoff2();
        testRobustMerging();
        console.log("\nAll tests passed successfully (full scope covered).");
    } catch (e) {
        console.error("Test execution failed:", e);
        process.exit(1);
    }
}

runTests();
