const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

function checkGlyphs() {
    const inputPath = path.join(__dirname, '..', 'sample.otf');
    const buffer = fs.readFileSync(inputPath);
    const font = opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    
    // Check space
    try {
        const glyph = font.charToGlyph(' ');
        console.log(`Space ' ': glyphIndex=${glyph.index}, name=${glyph.name}`);
    } catch (e) {
        console.error("Error getting space glyph:", e.message);
    }
}

checkGlyphs();
