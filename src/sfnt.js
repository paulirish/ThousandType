'use strict';

function calcChecksum(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let sum = 0;
    const nLongs = Math.floor(bytes.length / 4);

    for (let i = 0; i < nLongs; i++) {
        sum = (sum + view.getUint32(i * 4, false)) >>> 0;
    }

    const left = bytes.length % 4;
    if (left > 0) {
        const offset = nLongs * 4;
        let lastWord = 0;
        for (let i = 0; i < left; i++) {
            lastWord += bytes[offset + i] << (24 - i * 8);
        }
        sum = (sum + lastWord) >>> 0;
    }

    return sum;
}

function readTag(view, offset) {
    return String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
    );
}

function writeTag(view, offset, tag) {
    const tagVal = (tag.charCodeAt(0) << 24) |
                   (tag.charCodeAt(1) << 16) |
                   (tag.charCodeAt(2) << 8) |
                   tag.charCodeAt(3);
    view.setUint32(offset, tagVal);
}

class BinaryWriter {
    constructor() {
        this.data = [];
    }

    addByte(v) { this.data.push(v & 0xFF); }
    addUShort(v) { this.addByte(v >> 8); this.addByte(v); }
    addShort(v) { this.addUShort(v); }
    addULong(v) { this.addUShort(v >> 16); this.addUShort(v); }
    addBytes(bytes) {
        for (let i = 0; i < bytes.length; i++) {
            this.addByte(bytes[i]);
        }
    }
    addTag(tag) {
        for (let i = 0; i < 4; i++) {
            this.addByte(tag.charCodeAt(i));
        }
    }
    getData() { return new Uint8Array(this.data); }
    getPointer() { return this.data.length; }
}

function setUShort(data, pos, val) {
    data[pos] = (val >> 8) & 0xFF;
    data[pos + 1] = val & 0xFF;
}

function writeSingleOffset(writer, startPointer, writeItemFn) {
    const offsetPos = writer.getPointer();
    writer.addUShort(0);
    return () => {
        const offset = writer.getPointer() - startPointer;
        setUShort(writer.data, offsetPos, offset);
        writeItemFn(writer);
    };
}

function writeOffsetList(writer, startPointer, items, writeItemFn) {
    writer.addUShort(items.length);
    const offsetsPos = items.map(() => {
        const pos = writer.getPointer();
        writer.addUShort(0);
        return pos;
    });
    return () => {
        items.forEach((item, i) => {
            const offset = writer.getPointer() - startPointer;
            setUShort(writer.data, offsetsPos[i], offset);
            writeItemFn(writer, item);
        });
    };
}

function parseDirectory(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    if (view.byteLength < 12) return null;
    const signature = view.getUint32(0);
    const numTables = view.getUint16(4);
    const directoryLength = 12 + numTables * 16;
    if (directoryLength > view.byteLength) return null;

    const tables = [];
    const tableMap = {};
    for (let i = 0; i < numTables; i++) {
        const offset = 12 + i * 16;
        const tag = readTag(view, offset);
        const checksum = view.getUint32(offset + 4);
        const tableOffset = view.getUint32(offset + 8);
        const length = view.getUint32(offset + 12);
        if (tableOffset + length > view.byteLength) return null;
        const entry = { tag, checksum, offset: tableOffset, length };
        tables.push(entry);
        tableMap[tag] = entry;
    }
    return { signature, numTables, tables, tableMap };
}

function getTable(arrayBuffer, tag) {
    const parsed = parseDirectory(arrayBuffer);
    if (!parsed) return null;
    const entry = parsed.tableMap[tag];
    if (!entry) return null;
    return new Uint8Array(arrayBuffer, entry.offset, entry.length);
}

function toUint8Array(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function rewrite(arrayBuffer, { replace = {}, strip = [], signature } = {}) {
    const parsed = parseDirectory(arrayBuffer);
    if (!parsed) return arrayBuffer;

    const entries = new Map();
    for (const t of parsed.tables) {
        if (!strip.includes(t.tag)) {
            entries.set(t.tag, new Uint8Array(arrayBuffer, t.offset, t.length));
        }
    }

    for (const [tag, rawData] of Object.entries(replace)) {
        if (rawData) {
            entries.set(tag, toUint8Array(rawData));
        }
    }

    const headRaw = entries.get('head');
    if (headRaw && headRaw.length >= 12) {
        const headCopy = new Uint8Array(headRaw);
        new DataView(headCopy.buffer, headCopy.byteOffset, headCopy.byteLength).setUint32(8, 0);
        entries.set('head', headCopy);
    }

    const sortedTags = Array.from(entries.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const newNumTables = sortedTags.length;

    let currentOffset = 12 + newNumTables * 16;
    const tableRecords = sortedTags.map(tag => {
        const data = entries.get(tag);
        const padding = (4 - (data.length % 4)) % 4;
        const record = { tag, data, offset: currentOffset, length: data.length };
        currentOffset += data.length + padding;
        return record;
    });

    const newBuffer = new ArrayBuffer(currentOffset);
    const newBytes = new Uint8Array(newBuffer);
    const newView = new DataView(newBuffer);

    newView.setUint32(0, signature !== undefined ? signature : parsed.signature);
    newView.setUint16(4, newNumTables);
    const entrySelector = newNumTables > 0 ? Math.floor(Math.log2(newNumTables)) : 0;
    const searchRange = newNumTables > 0 ? Math.pow(2, entrySelector) * 16 : 0;
    const rangeShift = newNumTables * 16 - searchRange;
    newView.setUint16(6, searchRange);
    newView.setUint16(8, entrySelector);
    newView.setUint16(10, rangeShift);

    let headOffset = -1;
    for (let i = 0; i < newNumTables; i++) {
        const r = tableRecords[i];
        const dirOffset = 12 + i * 16;
        writeTag(newView, dirOffset, r.tag);
        newView.setUint32(dirOffset + 4, calcChecksum(r.data));
        newView.setUint32(dirOffset + 8, r.offset);
        newView.setUint32(dirOffset + 12, r.length);
        newBytes.set(r.data, r.offset);
        if (r.tag === 'head') headOffset = r.offset;
    }

    if (headOffset !== -1) {
        const fileChecksum = calcChecksum(newBytes);
        const adjustment = (0xB1B0AFBA - fileChecksum) >>> 0;
        newView.setUint32(headOffset + 8, adjustment);
    }

    return newBuffer;
}

module.exports = {
    calcChecksum,
    readTag,
    writeTag,
    BinaryWriter,
    setUShort,
    writeSingleOffset,
    writeOffsetList,
    parseDirectory,
    getTable,
    rewrite
};
