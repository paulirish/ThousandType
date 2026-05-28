const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

function inspectGSUB() {
    const inputPath = path.join(__dirname, '..', 'sample.otf');
    const buffer = fs.readFileSync(inputPath);
    const font = opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));

    if (font.tables.gsub && font.tables.gsub.lookups && font.tables.gsub.lookups[0]) {
        const l = font.tables.gsub.lookups[0];
        console.log(`Lookup 0: type=${l.lookupType}`);
        if (l.subtables) {
            l.subtables.forEach((st, si) => {
                console.log(`  Subtable ${si}: keys=`, Object.keys(st));
                if (st.ligatureSets) {
                    console.log(`  LigatureSets count:`, st.ligatureSets.length);
                    // Let's print some ligatures if coverage is available
                    if (st.coverage && st.coverage.glyphs) {
                         st.coverage.glyphs.forEach((gIdx, setIdx) => {
                             const firstGlyph = font.glyphs.get(gIdx).name;
                             const ligSet = st.ligatureSets[setIdx];
                             if (ligSet) {
                                 ligSet.forEach(lig => {
                                      const components = lig.components.map(c => font.glyphs.get(c).name);
                                      const ligGlyph = font.glyphs.get(lig.ligGlyph).name;
                                      console.log(`    ${firstGlyph} + ${components.join(' + ')} -> ${ligGlyph}`);
                                 });
                             }
                         });
                    }
                }
            });
        }
    }
}

inspectGSUB();
