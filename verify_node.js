const fs = require('fs');
const opentype = require('opentype.js');
const DigitGrouper = require('./digitgrouper.js');

try {
    const buffer = fs.readFileSync('sample.otf');
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    console.log("Patching font...");
    const patchedBuffer = DigitGrouper.patchFont(arrayBuffer);
    console.log("Font patched. Size:", patchedBuffer.byteLength);

    const font = opentype.parse(patchedBuffer);
    console.log("Parsed patched font.");

    if (!font.tables.gpos) {
        throw new Error("GPOS table missing!");
    }

    const scripts = font.tables.gpos.scripts;
    const latn = scripts.find(s => s.tag === 'latn');
    if (!latn) throw new Error("latn script missing");

    const features = font.tables.gpos.features;
    const dgun = features.find(f => f.tag === 'dgun');

    if (dgun) {
        console.log("SUCCESS: 'dgun' feature found!");
    } else {
        console.error("FAILURE: 'dgun' feature NOT found.");
        process.exit(1);
    }

    // Check if dgun is referenced in latn
    let referenced = false;
    const featureIndex = features.indexOf(dgun);

    if (latn.script.defaultLangSys && latn.script.defaultLangSys.featureIndexes.includes(featureIndex)) {
        referenced = true;
    }

    if (referenced) {
        console.log("SUCCESS: 'dgun' feature is referenced in defaultLangSys.");
    } else {
         console.error("FAILURE: 'dgun' feature is NOT referenced in defaultLangSys.");
         // Check LangSysRecords
         if (latn.script.langSysRecords) {
             latn.script.langSysRecords.forEach(ls => {
                 if (ls.langSys.featureIndexes.includes(featureIndex)) {
                     console.log(`SUCCESS: 'dgun' referenced in LangSys '${ls.tag}'`);
                     referenced = true;
                 }
             });
         }
         if (!referenced) process.exit(1);
    }

} catch (e) {
    console.error("Error:", e);
    process.exit(1);
}
