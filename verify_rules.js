const fs = require('fs');
const opentype = require('opentype.js');
const DigitGrouper = require('./digitgrouper.js');

try {
    const buffer = fs.readFileSync('sample.otf');
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    const font = opentype.parse(patchedBuffer);

    console.log("GPOS Lookups:", font.tables.gpos.lookups.length);

    // The last lookup should be our chaining lookup (Lookup Type 8)
    const chainLookup = font.tables.gpos.lookups[font.tables.gpos.lookups.length - 1];
    console.log("Chain Lookup Type:", chainLookup.lookupType);

    if (chainLookup.lookupType === 8) {
        const subtable = chainLookup.subtables[0];
        if (subtable.error) {
            console.error("Subtable parse error:", subtable.error);
        }
        console.log("Subtable keys:", Object.keys(subtable));
        
        // In our case, we used PosFormat 2 (Class-based)
        if (subtable.substFormat === 2 || subtable.posFormat === 2) {
             const classSet = subtable.chainPosClassSet[1]; // Class 1 is digits
             console.log("Number of rules in Class 1:", classSet.chainPosClassRule.length);
             
             classSet.chainPosClassRule.forEach((rule, i) => {
                 console.log(`Rule ${i}:`);
                 console.log(`  Input: ${JSON.stringify(rule.input)} (Classes)`);
                 console.log(`  Lookahead: ${JSON.stringify(rule.lookahead)} (Classes)`);
                 console.log(`  Lookups: ${JSON.stringify(rule.lookupRecords)}`);
             });
        }
    }

} catch (e) {
    console.error(e);
}
