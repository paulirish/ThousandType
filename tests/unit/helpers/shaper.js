const opentype = require('opentype.js');

const DIGIT_NAME_TO_CHAR = {
    zero: '0',
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9'
};

let hbPromise = null;
async function getHb() {
    if (!hbPromise) {
        hbPromise = import('harfbuzzjs');
    }
    return hbPromise;
}

function buildGlyphLookup(font, origGlyphCount) {
    const names = new Map();
    const chars = new Map();

    for (let cp = 0x20; cp <= 0x7E; cp++) {
        const ch = String.fromCharCode(cp);
        const gid = font.charToGlyphIndex(ch);
        if (gid && gid !== 0 && !chars.has(gid)) {
            chars.set(gid, ch);
        }
    }

    for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        if (g && g.name) {
            names.set(i, g.name);
        }
    }

    if (origGlyphCount !== undefined) {
        names.set(origGlyphCount, 'thsp.capture3');
        names.set(origGlyphCount + 1, 'thsp.sep3');
        names.set(origGlyphCount + 2, 'thsp.sep3_underscore');
        names.set(origGlyphCount + 3, 'thsp.ignore_capture');
    }

    return { names, chars };
}

function glyphToToken(name, ch) {
    if (name === 'thsp.sep3') return ' ';
    if (name === 'thsp.sep3_underscore') return '_';
    if (name === 'thsp.capture3' || name === 'thsp.ignore_capture') return '!';

    const base = name ? name.split('.')[0].toLowerCase() : '';
    if (Object.prototype.hasOwnProperty.call(DIGIT_NAME_TO_CHAR, base)) {
        return DIGIT_NAME_TO_CHAR[base];
    }

    if (ch !== undefined) return ch;
    if (name && name.length === 1) return name;

    return `[${name || '?'}]`;
}

async function createShaper(fontBuffer, opts = {}) {
    const hb = await getHb();
    const font = opentype.parse(fontBuffer);
    const { names, chars } = buildGlyphLookup(font, opts.origGlyphCount);

    const blob = new hb.Blob(fontBuffer);
    const face = new hb.Face(blob);
    const hbFont = new hb.Font(face);

    function shape(text, features = undefined) {
        const buffer = new hb.Buffer();
        buffer.addText(text);
        buffer.guessSegmentProperties();

        const featureList = features
            ? features
                .map(f => (typeof f === 'string' ? hb.Feature.fromString(f) : f))
                .filter(Boolean)
            : undefined;

        hb.shape(hbFont, buffer, featureList);

        const infos = buffer.getGlyphInfos();
        const positions = buffer.getGlyphPositions();

        let totalAdvance = 0;
        const glyphs = infos.map((info, idx) => {
            const pos = positions[idx];
            totalAdvance += pos.xAdvance;
            const ch = chars.get(info.codepoint);
            const name = names.get(info.codepoint) || ch || `#${info.codepoint}`;
            return {
                gid: info.codepoint,
                name,
                char: ch,
                cluster: info.cluster,
                xAdvance: pos.xAdvance,
                yAdvance: pos.yAdvance,
                xOffset: pos.xOffset,
                yOffset: pos.yOffset
            };
        });

        return { glyphs, totalAdvance };
    }

    function formatShaped(text, features = undefined) {
        const { glyphs } = shape(text, features);
        return glyphs.map(g => glyphToToken(g.name, g.char)).join('');
    }

    function shapeGlyphNames(text, features = undefined) {
        return shape(text, features).glyphs.map(g => g.name);
    }

    return {
        font,
        shape,
        formatShaped,
        shapeGlyphNames
    };
}

async function shape(fontBuffer, text, features = undefined, opts = {}) {
    const shaper = await createShaper(fontBuffer, opts);
    return shaper.shape(text, features);
}

async function formatShaped(fontBuffer, text, features = undefined, opts = {}) {
    const shaper = await createShaper(fontBuffer, opts);
    return shaper.formatShaped(text, features);
}

module.exports = {
    createShaper,
    shape,
    formatShaped,
    glyphToToken
};
