const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

function inspectPatched() {
    const inputPath = path.join(__dirname, 'patched_sample_kern.otf');
    if (!fs.existsSync(inputPath)) {
        console.error(`File not found: ${inputPath}`);
        return;
    }
    const buffer = fs.readFileSync(inputPath);
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

    try {
        const font = opentype.parse(arrayBuffer);
        console.log('Patched Font (Kern):');
        if (font.tables.gpos) {
            const gpos = font.tables.gpos;
            console.log('Version:', gpos.version);
            console.log('Scripts:', JSON.stringify(gpos.scripts, null, 2));
            console.log('Features:', JSON.stringify(gpos.features, null, 2));
            console.log('Lookups count:', gpos.lookups ? gpos.lookups.length : 0);
            if (gpos.lookups) {
                gpos.lookups.forEach((l, i) => {
                    console.log(`Lookup ${i}: type=${l.lookupType}, flag=${l.lookupFlag}, subtables=${l.subtables ? l.subtables.length : 0}`);
                });
            }
        } else {
            console.log('No GPOS table.');
        }
    } catch (e) {
        console.error('Error parsing font:', e);
    }
}

inspectPatched();
