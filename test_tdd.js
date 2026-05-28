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

        // We added 4 lookups: Type 2, Type 8, Type 8, Type 4
        const addedTypes = patchedGSUBLookupTypes.slice(originalGSUBLookupTypes.length);
        console.log("Added GSUB lookup types:", addedTypes);
        if (JSON.stringify(addedTypes) !== JSON.stringify([2, 8, 8, 4])) {
            console.log("FAIL: Expected added lookup types [2, 8, 8, 4], got:", addedTypes);
            process.exit(1);
        }
        console.log("PASS: Added GSUB lookup types are correct ([2, 8, 8, 4]).");

        const baseIdx = originalGSUBLookupTypes.length;

        // 3. Verify 'calt' feature in GSUB
        const calt = gsub.features.find(f => f.tag === 'calt');
        if (!calt) {
            console.log("FAIL: 'calt' feature missing in GSUB.");
            process.exit(1);
        }
        console.log("PASS: 'calt' feature found in GSUB.");

        // Verify it links to our 3 lookups (L1, L2_under, L3) -> (baseIdx, baseIdx+2, baseIdx+3) (default underscore grouping)
        const expectedCaltIndexes = [
            baseIdx,
            baseIdx + 2,
            baseIdx + 3
        ];
        
        const caltLookupIndexes = calt.feature.lookupListIndexes;
        const caltLastThree = caltLookupIndexes.slice(-3);
        if (JSON.stringify(caltLastThree) !== JSON.stringify(expectedCaltIndexes)) {
             console.log(`FAIL: 'calt' feature should end with lookup indexes ${expectedCaltIndexes}, found ${caltLookupIndexes}`);
             process.exit(1);
        }
        console.log("PASS: 'calt' correctly links to our new underscore lookups.");

        // 3b. Verify 'dgsp' feature in GSUB
        const dgsp = gsub.features.find(f => f.tag === 'dgsp');
        if (!dgsp) {
            console.log("FAIL: 'dgsp' feature missing in GSUB.");
            process.exit(1);
        }
        console.log("PASS: 'dgsp' feature found in GSUB.");

        // Verify it links to our 3 lookups (L1, L2, L3) -> (baseIdx, baseIdx+1, baseIdx+3) (space grouping)
        const expectedDgspIndexes = [
            baseIdx,
            baseIdx + 1,
            baseIdx + 3
        ];
        const dgspLookupIndexes = dgsp.feature.lookupListIndexes;
        const dgspLastThree = dgspLookupIndexes.slice(-3);
        if (JSON.stringify(dgspLastThree) !== JSON.stringify(expectedDgspIndexes)) {
             console.log(`FAIL: 'dgsp' feature should end with lookup indexes ${expectedDgspIndexes}, found ${dgspLookupIndexes}`);
             process.exit(1);
        }
        console.log("PASS: 'dgsp' correctly links to our new space lookups.");

        // 3c. Verify 'dgun' feature is NOT present in GSUB
        const dgun = gsub.features.find(f => f.tag === 'dgun');
        if (dgun) {
            console.log("FAIL: 'dgun' feature should not be present in GSUB.");
            process.exit(1);
        }
        console.log("PASS: 'dgun' feature not found in GSUB (as expected by default).");

        // 4. Verify Lookup Type 8 structure for space (lookup2)
        const chainLookupSpace = gsub.lookups[baseIdx + 1];
        if (chainLookupSpace.lookupType !== 8) {
            console.log(`FAIL: Expected Lookup Type 8 for space, found ${chainLookupSpace.lookupType}`);
            process.exit(1);
        }
        console.log("PASS: Found Lookup Type 8 for space grouping.");

        const subtableSpace = chainLookupSpace.subtables[0];
        if (!subtableSpace.lookaheadCoverage || subtableSpace.lookaheadCoverage.length !== 5) {
             console.log("FAIL: Expected 5 lookahead coverages for space, got:", subtableSpace.lookaheadCoverage ? subtableSpace.lookaheadCoverage.length : 'none');
             process.exit(1);
        }
        const expectedSpaceId = originalFont.glyphs.length + 1;
        if (JSON.stringify(subtableSpace.substitutes) !== JSON.stringify([expectedSpaceId])) {
            console.log(`FAIL: Expected space lookup to substitute to ${expectedSpaceId} (thsp.sep3), got:`, subtableSpace.substitutes);
            process.exit(1);
        }
        console.log("PASS: Space lookup substitutes correctly.");

        // 4b. Verify Lookup Type 8 structure for underscore (lookup2_underscore)
        const chainLookupUnder = gsub.lookups[baseIdx + 2];
        if (chainLookupUnder.lookupType !== 8) {
            console.log(`FAIL: Expected Lookup Type 8 for underscore, found ${chainLookupUnder.lookupType}`);
            process.exit(1);
        }
        console.log("PASS: Found Lookup Type 8 for underscore grouping.");

        const subtableUnder = chainLookupUnder.subtables[0];
        if (!subtableUnder.lookaheadCoverage || subtableUnder.lookaheadCoverage.length !== 5) {
             console.log("FAIL: Expected 5 lookahead coverages for underscore, got:", subtableUnder.lookaheadCoverage ? subtableUnder.lookaheadCoverage.length : 'none');
             process.exit(1);
        }
        const expectedUnderId = originalFont.glyphs.length + 2;
        if (JSON.stringify(subtableUnder.substitutes) !== JSON.stringify([expectedUnderId])) {
            console.log(`FAIL: Expected underscore lookup to substitute to ${expectedUnderId} (thsp.sep3_underscore), got:`, subtableUnder.substitutes);
            process.exit(1);
        }
        console.log("PASS: Underscore lookup substitutes correctly.");

    } catch (e) {
        console.log("FAIL: Merging failed: " + e.stack);
        process.exit(1);
    }
}

function testCustomOptions() {
    console.log("\n--- Test: Custom Options Verification ---");
    const ttfBuffer = fs.readFileSync('test_fonts/Roboto-Regular.ttf');
    const arrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);

    const originalFont = opentype.parse(arrayBuffer);
    const originalGSUBLookupTypes = originalFont.tables.gsub ? originalFont.tables.gsub.lookups.map(l => l.lookupType) : [];
    const baseIdx = originalGSUBLookupTypes.length;

    try {
        const patchedBuffer = DigitGrouper.patchFont(arrayBuffer, {
            features: {
                space: 'calt',
                underscore: 'dgun'
            }
        });
        const patchedFont = opentype.parse(patchedBuffer);
        const gsub = patchedFont.tables.gsub;

        // Verify 'calt' (linked to space)
        const calt = gsub.features.find(f => f.tag === 'calt');
        if (!calt) {
            console.log("FAIL: 'calt' feature missing in GSUB under custom options.");
            process.exit(1);
        }
        const expectedCaltIndexes = [baseIdx, baseIdx + 1, baseIdx + 3];
        const caltLastThree = calt.feature.lookupListIndexes.slice(-3);
        if (JSON.stringify(caltLastThree) !== JSON.stringify(expectedCaltIndexes)) {
             console.log(`FAIL: (custom options) 'calt' should end with ${expectedCaltIndexes}, found ${calt.feature.lookupListIndexes}`);
             process.exit(1);
        }
        console.log("PASS: (custom options) 'calt' correctly links to space lookups.");

        // Verify 'dgun' (linked to underscore)
        const dgun = gsub.features.find(f => f.tag === 'dgun');
        if (!dgun) {
            console.log("FAIL: 'dgun' feature missing in GSUB under custom options.");
            process.exit(1);
        }
        const expectedDgunIndexes = [baseIdx, baseIdx + 2, baseIdx + 3];
        const dgunLastThree = dgun.feature.lookupListIndexes.slice(-3);
        if (JSON.stringify(dgunLastThree) !== JSON.stringify(expectedDgunIndexes)) {
             console.log(`FAIL: (custom options) 'dgun' should end with ${expectedDgunIndexes}, found ${dgun.feature.lookupListIndexes}`);
             process.exit(1);
        }
        console.log("PASS: (custom options) 'dgun' correctly links to underscore lookups.");

        // Verify 'dgsp' is not present
        const dgsp = gsub.features.find(f => f.tag === 'dgsp');
        if (dgsp) {
            console.log("FAIL: (custom options) 'dgsp' should not be present.");
            process.exit(1);
        }
        console.log("PASS: (custom options) 'dgsp' correctly not present.");

    } catch (e) {
        console.log("FAIL: Custom options test failed: " + e.stack);
        process.exit(1);
    }
}

async function runTests() {
    try {
        await testWoff2();
        testRobustMerging();
        testCustomOptions();
        console.log("\nAll tests passed successfully (full scope covered).");
    } catch (e) {
        console.error("Test execution failed:", e);
        process.exit(1);
    }
}

runTests();
