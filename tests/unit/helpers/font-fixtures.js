const fs = require('node:fs');
const path = require('node:path');
const opentype = require('opentype.js');
const WriterUtils = require('../../../writer-utils.js');

const ROOT_DIR = path.resolve(__dirname, '../../..');

function toArrayBuffer(buf) {
    if (buf instanceof ArrayBuffer) return buf;
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function readFontBuffer(relPath) {
    const absPath = path.isAbsolute(relPath) ? relPath : path.join(ROOT_DIR, relPath);
    return toArrayBuffer(fs.readFileSync(absPath));
}

function getTableTags(arrayBuffer) {
    const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
    return parsed ? parsed.tables.map(t => t.tag) : [];
}

function toUint8Array(data) {
    if (data instanceof Uint8Array) return new Uint8Array(data);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) {
        return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    }
    throw new TypeError('Table data must be ArrayBuffer or TypedArray');
}

function replaceTables(arrayBuffer, tableMapToInject = {}, stripTags = []) {
    const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
    if (!parsed) {
        throw new Error('Failed to parse SFNT directory');
    }

    const tableEntries = new Map();
    for (const t of parsed.tables) {
        if (stripTags.includes(t.tag)) continue;
        tableEntries.set(t.tag, new Uint8Array(arrayBuffer, t.offset, t.length));
    }

    for (const [tag, rawData] of Object.entries(tableMapToInject)) {
        if (rawData === null || rawData === undefined) {
            tableEntries.delete(tag);
        } else {
            tableEntries.set(tag, toUint8Array(rawData));
        }
    }

    const headRaw = tableEntries.get('head');
    if (headRaw && headRaw.length >= 12) {
        const headCopy = new Uint8Array(headRaw);
        const headView = new DataView(headCopy.buffer, headCopy.byteOffset, headCopy.byteLength);
        headView.setUint32(8, 0);
        tableEntries.set('head', headCopy);
    }

    const sortedTags = Array.from(tableEntries.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const numTables = sortedTags.length;

    let currentOffset = 12 + numTables * 16;
    const records = sortedTags.map(tag => {
        const data = tableEntries.get(tag);
        const paddedLen = (data.length + 3) & ~3;
        const entry = {
            tag,
            data,
            checksum: WriterUtils.calcChecksum(data),
            offset: currentOffset,
            length: data.length
        };
        currentOffset += paddedLen;
        return entry;
    });

    const outBuffer = new ArrayBuffer(currentOffset);
    const outView = new DataView(outBuffer);
    const outBytes = new Uint8Array(outBuffer);

    outView.setUint32(0, parsed.signature);
    outView.setUint16(4, numTables);
    const entrySelector = numTables > 0 ? Math.floor(Math.log2(numTables)) : 0;
    const searchRange = numTables > 0 ? Math.pow(2, entrySelector) * 16 : 0;
    const rangeShift = numTables * 16 - searchRange;
    outView.setUint16(6, searchRange);
    outView.setUint16(8, entrySelector);
    outView.setUint16(10, rangeShift);

    let headOffset = -1;
    for (let i = 0; i < numTables; i++) {
        const r = records[i];
        const dirOffset = 12 + i * 16;
        WriterUtils.writeTag(outView, dirOffset, r.tag);
        outView.setUint32(dirOffset + 4, r.checksum);
        outView.setUint32(dirOffset + 8, r.offset);
        outView.setUint32(dirOffset + 12, r.length);
        outBytes.set(r.data, r.offset);
        if (r.tag === 'head') headOffset = r.offset;
    }

    if (headOffset !== -1) {
        const fileChecksum = WriterUtils.calcChecksum(outBytes);
        const adjustment = (0xB1B0AFBA - fileChecksum) >>> 0;
        outView.setUint32(headOffset + 8, adjustment);
    }

    return outBuffer;
}

function stripTables(arrayBuffer, tags) {
    return replaceTables(arrayBuffer, {}, tags);
}

function makeMonospaceTTF(arrayBuffer, width = 600) {
    const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
    if (!parsed) throw new Error('Invalid SFNT buffer');
    const hhea = parsed.tableMap['hhea'];
    const hmtx = parsed.tableMap['hmtx'];
    const numberOfHMetrics = new DataView(arrayBuffer, hhea.offset, hhea.length).getUint16(34);
    const newHmtx = new Uint8Array(arrayBuffer.slice(hmtx.offset, hmtx.offset + hmtx.length));
    const hmtxView = new DataView(newHmtx.buffer, newHmtx.byteOffset, newHmtx.byteLength);
    for (let i = 0; i < numberOfHMetrics; i++) {
        hmtxView.setUint16(i * 4, width);
    }
    return replaceTables(arrayBuffer, { hmtx: newHmtx });
}

function makeRectPath(x1, y1, x2, y2) {
    const p = new opentype.Path();
    p.moveTo(x1, y1);
    p.lineTo(x2, y1);
    p.lineTo(x2, y2);
    p.lineTo(x1, y2);
    p.close();
    return p;
}

function makeSyntheticFont(opts = {}) {
    const {
        familyName = 'SynthFont',
        styleName = 'Regular',
        monospace = false,
        includeDigits = true,
        includeUnderscore = true,
        cellWidth = 600,
        postScriptName
    } = opts;

    const glyphs = [
        new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: cellWidth, path: makeRectPath(50, 0, cellWidth - 50, 700) }),
        new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: monospace ? cellWidth : 300, path: new opentype.Path() }),
        new opentype.Glyph({ name: 'i', unicode: 'i'.charCodeAt(0), advanceWidth: monospace ? cellWidth : 280, path: makeRectPath(80, 0, 200, 700) }),
        new opentype.Glyph({ name: 'I', unicode: 'I'.charCodeAt(0), advanceWidth: monospace ? cellWidth : 320, path: makeRectPath(80, 0, 240, 700) }),
        new opentype.Glyph({ name: 'l', unicode: 'l'.charCodeAt(0), advanceWidth: monospace ? cellWidth : 280, path: makeRectPath(80, 0, 200, 700) }),
        new opentype.Glyph({ name: 'W', unicode: 'W'.charCodeAt(0), advanceWidth: monospace ? cellWidth : 900, path: makeRectPath(50, 0, monospace ? cellWidth - 50 : 850, 700) })
    ];

    if (includeUnderscore) {
        glyphs.push(new opentype.Glyph({
            name: 'underscore',
            unicode: 95,
            advanceWidth: monospace ? cellWidth : 500,
            path: makeRectPath(50, -120, monospace ? cellWidth - 50 : 450, -60)
        }));
    }

    if (includeDigits) {
        const digitNames = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
        digitNames.forEach((name, idx) => {
            glyphs.push(new opentype.Glyph({
                name,
                unicode: 48 + idx,
                advanceWidth: cellWidth,
                path: makeRectPath(80, 0, cellWidth - 80, 700)
            }));
        });
    }

    const font = new opentype.Font({
        familyName,
        styleName,
        unitsPerEm: 1000,
        ascender: 800,
        descender: -200,
        glyphs
    });

    if (postScriptName) {
        for (const platform of ['unicode', 'macintosh', 'windows']) {
            if (font.names[platform] && font.names[platform].postScriptName) {
                font.names[platform].postScriptName.en = postScriptName;
            }
        }
    }

    return font.toArrayBuffer();
}

function makeSyntheticGvarTable(glyphCount, { longOffsets = false, includeSharedTuples = true } = {}) {
    const offsetSize = longOffsets ? 4 : 2;
    const offsetsBytes = (glyphCount + 1) * offsetSize;
    const sharedTupleBytes = includeSharedTuples ? 2 : 0;
    const variationData = new Uint8Array([0x00, 0x00, 0x00, 0x04]);

    const sharedTuplesOffset = includeSharedTuples ? (20 + offsetsBytes) : 0;
    const glyphVariationDataArrayOffset = 20 + offsetsBytes + sharedTupleBytes;
    const totalSize = glyphVariationDataArrayOffset + variationData.length;

    const data = new Uint8Array(totalSize);
    const view = new DataView(data.buffer);

    view.setUint16(0, 1); // majorVersion
    view.setUint16(2, 0); // minorVersion
    view.setUint16(4, 1); // axisCount
    view.setUint16(6, includeSharedTuples ? 1 : 0); // sharedTupleCount
    view.setUint32(8, sharedTuplesOffset);
    view.setUint16(12, glyphCount);
    view.setUint16(14, longOffsets ? 1 : 0);
    view.setUint32(16, glyphVariationDataArrayOffset);

    const lastEncodedOffset = longOffsets ? variationData.length : variationData.length / 2;
    for (let i = 0; i <= glyphCount; i++) {
        const val = i === 0 ? 0 : lastEncodedOffset;
        if (longOffsets) {
            view.setUint32(20 + i * 4, val);
        } else {
            view.setUint16(20 + i * 2, val);
        }
    }

    if (includeSharedTuples) {
        view.setInt16(sharedTuplesOffset, 0x4000);
    }
    data.set(variationData, glyphVariationDataArrayOffset);
    return data;
}

function makeGSUBv11(gsubData) {
    const orig = toUint8Array(gsubData);
    const origView = new DataView(orig.buffer, orig.byteOffset, orig.byteLength);
    const body = orig.subarray(10);
    const featureVariationsOffset = 14 + body.length;
    const out = new Uint8Array(featureVariationsOffset + 8);
    const outView = new DataView(out.buffer);

    outView.setUint32(0, 0x00010001); // Version 1.1
    outView.setUint16(4, origView.getUint16(4) + 4);
    outView.setUint16(6, origView.getUint16(6) + 4);
    outView.setUint16(8, origView.getUint16(8) + 4);
    outView.setUint32(10, featureVariationsOffset);
    out.set(body, 14);
    outView.setUint16(featureVariationsOffset, 1); // majorVersion
    outView.setUint16(featureVariationsOffset + 2, 0); // minorVersion
    outView.setUint32(featureVariationsOffset + 4, 0); // featureVariationRecordCount
    return out;
}

function unpackTtc(buffer) {
    const view = new DataView(buffer);
    const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (signature !== 'ttcf') {
        throw new Error('Not a TTC file');
    }
    const numFonts = view.getUint32(8);
    const offsets = [];
    for (let i = 0; i < numFonts; i++) {
        offsets.push(view.getUint32(12 + i * 4));
    }
    return offsets;
}

function extractFontFromTtc(ttcBuffer, fontOffset) {
    const ttcView = new DataView(ttcBuffer);
    const sfntVersion = ttcView.getUint32(fontOffset);
    const numTables = ttcView.getUint16(fontOffset + 4);

    const tables = [];
    for (let i = 0; i < numTables; i++) {
        const recordOffset = fontOffset + 12 + i * 16;
        const tag = WriterUtils.readTag(ttcView, recordOffset);
        const checksum = ttcView.getUint32(recordOffset + 4);
        const origOffset = ttcView.getUint32(recordOffset + 8);
        const length = ttcView.getUint32(recordOffset + 12);
        tables.push({
            tag,
            checksum,
            length,
            data: new Uint8Array(ttcBuffer, origOffset, length)
        });
    }

    tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

    let offset = 12 + numTables * 16;
    for (const t of tables) {
        offset = (offset + 3) & ~3;
        t.newOffset = offset;
        offset += t.length;
    }

    const standaloneBuffer = new ArrayBuffer(offset);
    const newBytes = new Uint8Array(standaloneBuffer);
    const newView = new DataView(standaloneBuffer);

    newView.setUint32(0, sfntVersion);
    newView.setUint16(4, numTables);
    const entrySelector = Math.floor(Math.log2(numTables));
    const searchRange = Math.pow(2, entrySelector) * 16;
    const rangeShift = numTables * 16 - searchRange;
    newView.setUint16(6, searchRange);
    newView.setUint16(8, entrySelector);
    newView.setUint16(10, rangeShift);

    for (let i = 0; i < numTables; i++) {
        const t = tables[i];
        const recordOffset = 12 + i * 16;
        WriterUtils.writeTag(newView, recordOffset, t.tag);
        newView.setUint32(recordOffset + 4, t.checksum);
        newView.setUint32(recordOffset + 8, t.newOffset);
        newView.setUint32(recordOffset + 12, t.length);
        newBytes.set(t.data, t.newOffset);
    }

    return standaloneBuffer;
}

function requireOptionalFixture(t, absPath) {
    if (!fs.existsSync(absPath)) {
        t.skip(`optional fixture not installed: ${absPath}`);
        return false;
    }
    return true;
}

module.exports = {
    ROOT_DIR,
    toArrayBuffer,
    readFontBuffer,
    getTableTags,
    replaceTables,
    stripTables,
    makeMonospaceTTF,
    makeSyntheticFont,
    makeSyntheticGvarTable,
    makeGSUBv11,
    unpackTtc,
    extractFontFromTtc,
    requireOptionalFixture
};
