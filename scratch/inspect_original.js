const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

function inspectOriginal() {
    const inputPath = path.join(__dirname, '..', 'sample.otf');
    const buffer = fs.readFileSync(inputPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    try {
        const font = opentype.parse(arrayBuffer);
        console.log('Original Font:');
        if (font.tables.gpos) {
            console.log('GPOS table present.');
            console.log('Version:', font.tables.gpos.version);
            console.log('Scripts:', JSON.stringify(font.tables.gpos.scripts, null, 2));
            console.log('Features:', JSON.stringify(font.tables.gpos.features, null, 2));
            console.log('Lookups count:', font.tables.gpos.lookups ? font.tables.gpos.lookups.length : 0);
            
            if (font.tables.gpos.lookups) {
                font.tables.gpos.lookups.forEach((l, i) => {
                    console.log(`Lookup ${i}: type=${l.lookupType}, flag=${l.lookupFlag}, subtables=${l.subtables ? l.subtables.length : 0}`);
                });
            }
        } else {
            console.log('No GPOS table in original font.');
        }
    } catch (e) {
        console.error('Error parsing original font:', e);
    }
}

inspectOriginal();
