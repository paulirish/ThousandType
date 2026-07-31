const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const DigitGrouper = require('../../digitgrouper.js');

test('renameFontNames avoids metadata corruption when origFamily is empty or short', () => {
    const ttfBuffer = fs.readFileSync(path.join(__dirname, '../../test_fonts/Roboto-Regular.ttf'));
    const ttfArrayBuffer = ttfBuffer.buffer.slice(ttfBuffer.byteOffset, ttfBuffer.byteOffset + ttfBuffer.byteLength);
    
    const originalParse = opentype.parse;
    
    // Parse valid font, but set fontFamily to empty string to trigger underflow
    const font = originalParse(ttfArrayBuffer);
    
    if (font.names.unicode && font.names.unicode.fontFamily) {
        font.names.unicode.fontFamily.en = '';
    }
    if (font.names.macintosh && font.names.macintosh.fontFamily) {
        font.names.macintosh.fontFamily.en = '';
    }
    if (font.names.windows && font.names.windows.fontFamily) {
        font.names.windows.fontFamily.en = '';
    }
    
    opentype.parse = () => font;
    
    try {
        const patchedBuffer = DigitGrouper.patchFont(ttfArrayBuffer, { renameSuffix: 'DG' });
        
        opentype.parse = originalParse;
        const patchedFont = opentype.parse(patchedBuffer);
        
        const platform = patchedFont.names.windows ? 'windows' : (patchedFont.names.macintosh ? 'macintosh' : 'unicode');
        const fullName = patchedFont.names[platform].fullName.en;
        assert.ok(!fullName.startsWith(' DG'), `Full name should not be corrupted by prepending suffix, got: ${fullName}`);
    } finally {
        opentype.parse = originalParse;
    }
});
