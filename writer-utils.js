(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.WriterUtils = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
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
            let offset = nLongs * 4;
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
        data[pos+1] = val & 0xFF;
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
        const offsetsPos = [];
        items.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        return () => {
            items.forEach((item, i) => {
                const offset = writer.getPointer() - startPointer;
                setUShort(writer.data, offsetsPos[i], offset);
                writeItemFn(writer, item);
            });
        };
    }

    function writeLangSys(writer, langSys) {
        writer.addUShort(0);
        writer.addUShort(langSys.requiredFeatureIndex !== undefined ? langSys.requiredFeatureIndex : (langSys.reqFeatureIndex !== undefined ? langSys.reqFeatureIndex : 0xffff));
        writer.addUShort(langSys.featureIndexes.length);
        langSys.featureIndexes.forEach(idx => writer.addUShort(idx));
    }

    function writeScriptTable(writer, script) {
        const start = writer.getPointer();

        let writeDefaultLangSys = null;
        if (script.defaultLangSys) {
            writeDefaultLangSys = writeSingleOffset(writer, start, (w) => writeLangSys(w, script.defaultLangSys));
        } else {
            writer.addUShort(0);
        }

        writer.addUShort(script.langSysRecords.length);

        const writeLangSysRecords = [];
        script.langSysRecords.forEach(ls => {
             writer.addTag(ls.tag);
             writeLangSysRecords.push(writeSingleOffset(writer, start, (w) => writeLangSys(w, ls.langSys)));
        });

        if (writeDefaultLangSys) {
            writeDefaultLangSys();
        }

        writeLangSysRecords.forEach(fn => fn());
    }

    function writeScriptList(writer, scripts) {
        const start = writer.getPointer();
        writer.addUShort(scripts.length);
        const writeScripts = [];
        scripts.forEach(s => {
            writer.addTag(s.tag);
            writeScripts.push(writeSingleOffset(writer, start, (w) => writeScriptTable(w, s.script)));
        });
        writeScripts.forEach(fn => fn());
    }

    function writeFeatureTable(writer, feature) {
        writer.addUShort(feature.featureParams || 0);
        writer.addUShort(feature.lookupListIndexes.length);
        feature.lookupListIndexes.forEach(idx => writer.addUShort(idx));
    }

    function writeFeatureList(writer, features) {
        const start = writer.getPointer();
        writer.addUShort(features.length);
        const writeFeatures = [];
        features.forEach(f => {
            writer.addTag(f.tag);
            writeFeatures.push(writeSingleOffset(writer, start, (w) => writeFeatureTable(w, f.feature)));
        });
        writeFeatures.forEach(fn => fn());
    }

    function writeLookupList(writer, lookups, writeLookupTableFn) {
        const start = writer.getPointer();
        const writeLookups = writeOffsetList(writer, start, lookups, writeLookupTableFn);
        writeLookups();
    }

    function writeCoverage(writer, coverage) {
        if (coverage.format === 1) {
            writer.addUShort(1);
            writer.addUShort(coverage.glyphs.length);
            coverage.glyphs.forEach(g => writer.addUShort(g));
        } else if (coverage.format === 2) {
            writer.addUShort(2);
            writer.addUShort(coverage.ranges.length);
            coverage.ranges.forEach(r => {
                writer.addUShort(r.start);
                writer.addUShort(r.end);
                writer.addUShort(r.index);
            });
        } else {
            throw new Error("Coverage Format " + coverage.format + " not implemented");
        }
    }

    function parseSfntDirectory(arrayBuffer) {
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

    function mergeLookupList(origLookupListBytes, newTablesBytes, newTablesOffsets) {
        const view = new DataView(origLookupListBytes.buffer, origLookupListBytes.byteOffset, origLookupListBytes.byteLength);
        const origLookupCount = view.getUint16(0);
        const N = newTablesBytes.length;

        const newLookupCount = origLookupCount + N;
        const writer = new BinaryWriter();
        writer.addUShort(newLookupCount);

        const shift = N * 2;
        for (let i = 0; i < origLookupCount; i++) {
            const origOffset = view.getUint16(2 + i * 2);
            writer.addUShort(origOffset + shift);
        }

        const origHeaderSize = 2 + origLookupCount * 2;
        const origTablesLength = origLookupListBytes.length - origHeaderSize;
        const newOffsetsStart = origHeaderSize + shift + origTablesLength;
        for (let i = 0; i < N; i++) {
            writer.addUShort(newOffsetsStart + newTablesOffsets[i]);
        }

        writer.addBytes(origLookupListBytes.subarray(origHeaderSize));
        newTablesBytes.forEach(bytes => writer.addBytes(bytes));
        return writer.getData();
    }

    return {
        BinaryWriter,
        writeOffsetList,
        writeSingleOffset,
        writeCoverage,
        setUShort,
        writeScriptList,
        writeFeatureList,
        writeLookupList,
        calcChecksum,
        readTag,
        writeTag,
        parseSfntDirectory,
        mergeLookupList
    };
}));
