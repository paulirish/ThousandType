const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const test = require('node:test');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('Supplemental compatibility: Droid Sans Mono terminal L2 has 2 subtables', (t) => {
    const droidPath = path.join(__dirname, '../../test_fonts/srcfonts/DroidSansMono.ttf');
    if (!fs.existsSync(droidPath)) return t.skip(`optional font fixture not installed: ${droidPath}`);
    const droidBuffer = fs.readFileSync(droidPath);
    const droidArrayBuffer = droidBuffer.buffer.slice(droidBuffer.byteOffset, droidBuffer.byteOffset + droidBuffer.byteLength);

    const patchedDroidBuffer = DigitGrouper.patchFont(droidArrayBuffer, { terminal: true });
    const patchedDroidFont = opentype.parse(patchedDroidBuffer);

    assert.ok(patchedDroidFont.tables.gsub, 'GSUB table should exist');
    const gsub = patchedDroidFont.tables.gsub;
    
    // Terminal L2 lookup should be at index 10
    const l2Lookup = gsub.lookups[10];
    assert.ok(l2Lookup, 'L2 terminal lookup should exist at index 10');
    assert.strictEqual(l2Lookup.lookupType, 8, 'L2 lookup type should be 8 (Chaining Contextual)');
    
    // We expect it to have 2 subtables after the redundant rule is removed
    assert.strictEqual(l2Lookup.subtables.length, 2, 'L2 lookup should have 2 subtables');
});
