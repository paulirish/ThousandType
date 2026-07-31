const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('ensureCffGlyphNames handles font with undefined glyphNames without crashing', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const ttfArrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);
    
    const originalParse = opentype.parse;
    
    // Parse valid font, but delete glyphNames property
    const font = originalParse(ttfArrayBuffer);
    delete font.glyphNames;
    
    opentype.parse = () => font;
    
    try {
        assert.doesNotThrow(() => {
            DigitGrouper.patchFont(ttfArrayBuffer);
        });
    } finally {
        opentype.parse = originalParse;
    }
});
