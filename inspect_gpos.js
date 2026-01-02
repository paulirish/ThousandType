const opentype = require('opentype.js');
const fs = require('fs');

const buffer = fs.readFileSync('sample.ttf').buffer;
const font = opentype.parse(buffer);

if (font.tables.gpos) {
    console.log("GPOS structure keys:", Object.keys(font.tables.gpos));
    // Print a bit of the structure to understand how lookups are stored
    if (font.tables.gpos.lookups) {
        console.log("Lookups found:", font.tables.gpos.lookups.length);
        console.log("Lookup 0:", JSON.stringify(font.tables.gpos.lookups[0], null, 2).substring(0, 500));
    }
    if (font.tables.gpos.features) {
        console.log("Features found:", font.tables.gpos.features.length);
        console.log("Feature 0:", JSON.stringify(font.tables.gpos.features[0], null, 2));
    }
    if (font.tables.gpos.scripts) {
        console.log("Scripts found:", font.tables.gpos.scripts.length);
    }
} else {
    console.log("No GPOS table.");
}
