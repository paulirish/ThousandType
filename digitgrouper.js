(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        // AMD
        define(['opentype.js'], factory);
    } else if (typeof module === 'object' && module.exports) {
        // CommonJS
        module.exports = factory(require('opentype.js'));
    } else {
        // Browser globals
        // If opentype is available as root.opentype
        root.DigitGrouper = factory(root.opentype);
    }
}(typeof self !== 'undefined' ? self : this, function (opentype) {

    let wawoff2 = null;
    if (typeof require === 'function') {
        try {
            wawoff2 = require('wawoff2');
        } catch (e) {}
    }

    /**
     * Patches the font to add digit grouping GPOS rules.
     *
     * Note on Canvas Support:
     * While the patched font contains correct GPOS rules (typically in 'calt'),
     * the Web Canvas 2D API (ctx.fillText) does not inherit CSS 'font-feature-settings'
     * from the <canvas> DOM element in many browsers. Standard HTML elements
     * (textarea, div) will render the grouping correctly via CSS.
     *
     * @param {ArrayBuffer} arrayBuffer - The input font buffer.
     * @returns {ArrayBuffer} - The patched font buffer.
     */
    function patchFont(arrayBuffer) {
        if (!opentype) throw new Error("opentype.js is required");

        const view = new DataView(arrayBuffer);
        if (view.byteLength >= 4) {
            const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
            if (signature === 'wOF2') {
                throw new Error("WOFF2 support requires async processing. Use patchFontAsync instead.");
            }
        }

        const font = opentype.parse(arrayBuffer);

        // Extract original GPOS lookup blobs for robust merging
        const gposBuffer = getTableData(arrayBuffer, 'GPOS');
        const originalLookupBlobs = [];
        if (gposBuffer) {
            try {
                const gposView = new DataView(gposBuffer.buffer, gposBuffer.byteOffset, gposBuffer.byteLength);
                const scriptListOffset = gposView.getUint16(4);
                const featureListOffset = gposView.getUint16(6);
                const lookupListOffset = gposView.getUint16(8);
                const lookupListStart = lookupListOffset;
                const lookupCount = gposView.getUint16(lookupListStart);
                const offsetInfo = [];
                for (let i = 0; i < lookupCount; i++) {
                    offsetInfo.push({
                        index: i,
                        offset: lookupListStart + gposView.getUint16(lookupListStart + 2 + i * 2)
                    });
                }
                const version = gposView.getUint32(0);
                const otherOffsets = [scriptListOffset, featureListOffset, gposBuffer.byteLength];
                if (version === 0x00010001) {
                    otherOffsets.push(gposView.getUint32(10));
                }

                const sorted = offsetInfo.slice().sort((a, b) => a.offset - b.offset);
                for (let i = 0; i < sorted.length; i++) {
                    let end = gposBuffer.byteLength;
                    if (i < sorted.length - 1) {
                        end = sorted[i + 1].offset;
                    } else {
                        const following = otherOffsets.filter(o => o > sorted[i].offset).sort((a, b) => a - b);
                        if (following.length > 0) end = following[0];
                    }
                    originalLookupBlobs[sorted[i].index] = gposBuffer.slice(sorted[i].offset, end);
                }
            } catch (e) {
                console.warn("Failed to parse original GPOS for opaque lookup preservation", e);
            }
        }

        const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
        const digitGlyphIds = digits.map(d => font.charToGlyph(d).index).sort((a, b) => a - b);

        let scripts = [];
        let features = [];
        let lookups = [];

        // Attempt to preserve existing GPOS
        if (font.tables.gpos) {
            if (font.tables.gpos.scripts) scripts = JSON.parse(JSON.stringify(font.tables.gpos.scripts));
            if (font.tables.gpos.features) features = JSON.parse(JSON.stringify(font.tables.gpos.features));
            if (font.tables.gpos.lookups) {
                 lookups = JSON.parse(JSON.stringify(font.tables.gpos.lookups));
                 // Attach raw bytes to preserve lookups that opentype.js might not support
                 lookups.forEach((l, i) => {
                     if (originalLookupBlobs[i]) {
                         l.rawBytes = originalLookupBlobs[i];
                     }
                 });
            }
        } else {
            scripts = [{
                tag: 'latn',
                script: {
                    defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: [] },
                    langSysRecords: []
                }
            }];
        }

        const advanceAmount = 500; // Visual gap size
        const gapLookupIndex = lookups.length;

        // Lookup for adding gap (xAdvance)
        const gapLookup = {
            lookupType: 1, // Single Adjustment
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: { format: 1, glyphs: digitGlyphIds },
                valueFormat: 4, // 4 = xAdvance
                value: { xAdvance: advanceAmount }
            }]
        };
        lookups.push(gapLookup);

        const refinedChainRules = [];
        // Support groups of 3 (thousands), up to 18 digits.
        // Rule: Match Digit(Cov) followed by exactly n Digits and then a Non-Digit.
        for (let n = 3; n <= 18; n += 3) {
             refinedChainRules.push({
                backtrack: [],
                input: [1], // Only the coverage glyph
                lookahead: Array(n).fill(1).concat([0]),
                lookupRecords: [
                    { sequenceIndex: 0, lookupListIndex: gapLookupIndex }
                ]
            });
        }

        const classDef = {
            format: 2,
            ranges: rangesFromGlyphs(digitGlyphIds, 1) // Digits are Class 1, others Class 0
        };

        const chainLookupIndex = lookups.length;
        const chainLookup = {
            lookupType: 8, // Chaining Contextual Positioning
            lookupFlag: 0,
            subtables: [{
                posFormat: 2, // Class-based
                coverage: { format: 1, glyphs: digitGlyphIds },
                backtrackClassDef: { format: 2, ranges: [] },
                inputClassDef: classDef,
                lookaheadClassDef: classDef,
                chainPosClassSet: [
                    null, // Class 0 (non-digit)
                    {
                        chainPosClassRule: refinedChainRules // Class 1 (digit)
                    }
                ]
            }]
        };
        lookups.push(chainLookup);

        // Feature tag 'calt'
        const featureTag = 'calt';
        let featureRecord = features.find(f => f.tag === featureTag);
        let createdFeature = false;

        if (!featureRecord) {
            featureRecord = { tag: featureTag, feature: { featureParams: 0, lookupListIndexes: [] } };
            features.push(featureRecord);
            createdFeature = true;
        }
        featureRecord.feature.lookupListIndexes.push(chainLookupIndex);

        // Define helper to add feature references
        function addFeatureToAllScripts(scriptsList, featureIdx) {
             scriptsList.forEach(s => {
                if (s.script.defaultLangSys) {
                    if (!s.script.defaultLangSys.featureIndexes.includes(featureIdx)) {
                        s.script.defaultLangSys.featureIndexes.push(featureIdx);
                    }
                }
                if (s.script.langSysRecords) {
                     s.script.langSysRecords.forEach(ls => {
                        if (!ls.langSys.featureIndexes.includes(featureIdx)) {
                            ls.langSys.featureIndexes.push(featureIdx);
                        }
                     });
                }
            });
        }

        addFeatureToAllScripts(scripts, features.indexOf(featureRecord));

        let gposData;
        try {
            gposData = writeGPOS(scripts, features, lookups);
        } catch (e) {
            console.warn("Failed to merge existing GPOS. Overwriting with minimal GPOS.", e);

            // Fallback: Create clean GPOS
            const cleanScripts = [{
                tag: 'latn',
                script: {
                    defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: [0] },
                    langSysRecords: []
                }
            }];

            // Re-create features and lookups for the clean table
            const cleanFeatures = [{
                tag: 'calt',
                feature: { featureParams: 0, lookupListIndexes: [1] } // Points to chainLookup (index 1)
            }];

            const cleanGapLookup = JSON.parse(JSON.stringify(gapLookup));
            const cleanChainLookup = JSON.parse(JSON.stringify(chainLookup));

            // Fix lookup index for cleanChainLookup
            cleanChainLookup.subtables[0].chainPosClassSet[1].chainPosClassRule.forEach(rule => {
                rule.lookupRecords.forEach(rec => {
                    rec.lookupListIndex = 0; // cleanGapLookup is at 0
                });
            });

            const cleanLookups = [cleanGapLookup, cleanChainLookup];

            gposData = writeGPOS(cleanScripts, cleanFeatures, cleanLookups);
        }

        const originalGpos = font.tables.gpos;
        delete font.tables.gpos;
        const fontBuffer = font.toArrayBuffer();
        if (originalGpos) font.tables.gpos = originalGpos;

        // Ensure we didn't get 0s for signature. opentype.js 1.3.4 can sometimes do this.
        const sigView = new DataView(fontBuffer);
        if (sigView.byteLength >= 4 && sigView.getUint32(0) === 0) {
            // Restore signature if it was wiped
            const signature = (font.outlinesFormat === 'cff') ? 0x4F54544F : 0x00010000;
            sigView.setUint32(0, signature);
        }

        return injectTable(fontBuffer, 'GPOS', gposData);
    }

    function rangesFromGlyphs(glyphs, classId) {
        const ranges = [];
        if (glyphs.length === 0) return ranges;
        let start = glyphs[0];
        let end = glyphs[0];
        for (let i = 1; i < glyphs.length; i++) {
            if (glyphs[i] === end + 1) {
                end = glyphs[i];
            } else {
                ranges.push({ start: start, end: end, classId: classId });
                start = glyphs[i];
                end = glyphs[i];
            }
        }
        ranges.push({ start: start, end: end, classId: classId });
        return ranges;
    }

    function injectTable(buffer, tag, tableData) {
        const data = new Uint8Array(buffer);
        const view = new DataView(buffer);
        if (view.byteLength < 12) {
             return buffer;
        }
        const numTables = view.getUint16(4);

        const entries = [];
        for (let i = 0; i < numTables; i++) {
            const offset = 12 + i * 16;
            entries.push({
                tag: readTag(view, offset),
                checksum: view.getUint32(offset + 4),
                offset: view.getUint32(offset + 8),
                length: view.getUint32(offset + 12)
            });
        }

        const checksum = calcChecksum(tableData);

        const existingIndex = entries.findIndex(e => e.tag === tag);
        if (existingIndex !== -1) {
            entries.splice(existingIndex, 1);
        }

        entries.push({
            tag: tag,
            checksum: checksum,
            offset: 0,
            length: tableData.length,
            data: tableData
        });

        entries.sort((a, b) => a.tag.localeCompare(b.tag));

        const newNumTables = entries.length;
        let currentOffset = 12 + 16 * newNumTables;

        entries.forEach(e => {
            const padding = (4 - (e.length % 4)) % 4;
            e.paddedLength = e.length + padding;
            e.newOffset = currentOffset;
            currentOffset += e.paddedLength;
        });

        let totalSize = currentOffset;

        const newBuffer = new ArrayBuffer(totalSize);
        const newView = new DataView(newBuffer);
        const newBytes = new Uint8Array(newBuffer);

        newView.setUint32(0, view.getUint32(0));
        newView.setUint16(4, newNumTables);
        const entrySelector = Math.floor(Math.log2(newNumTables));
        const searchRange = Math.pow(2, entrySelector) * 16;
        const rangeShift = newNumTables * 16 - searchRange;
        newView.setUint16(6, searchRange);
        newView.setUint16(8, entrySelector);
        newView.setUint16(10, rangeShift);

        entries.forEach((e, i) => {
            const dirOffset = 12 + i * 16;
            writeTag(newView, dirOffset, e.tag);
            newView.setUint32(dirOffset + 4, e.checksum);
            newView.setUint32(dirOffset + 8, e.newOffset);
            newView.setUint32(dirOffset + 12, e.length);

            if (e.data) {
                newBytes.set(e.data, e.newOffset);
            } else {
                const originalData = new Uint8Array(buffer, e.offset, e.length);
                newBytes.set(originalData, e.newOffset);
            }
        });

        return newBuffer;
    }

    function readTag(view, offset) {
        let tag = '';
        for (let i = 0; i < 4; i++) {
            tag += String.fromCharCode(view.getUint8(offset + i));
        }
        return tag;
    }

    function writeTag(view, offset, tag) {
        for (let i = 0; i < 4; i++) {
            view.setUint8(offset + i, tag.charCodeAt(i));
        }
    }

    function getTableData(buffer, tag) {
        const view = new DataView(buffer);
        if (view.byteLength < 12) return null;
        const numTables = view.getUint16(4);
        for (let i = 0; i < numTables; i++) {
            const offset = 12 + i * 16;
            const tableTag = String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
            if (tableTag === tag) {
                const tableOffset = view.getUint32(offset + 8);
                const tableLength = view.getUint32(offset + 12);
                return new Uint8Array(buffer, tableOffset, tableLength);
            }
        }
        return null;
    }

    function calcChecksum(data) {
        let sum = 0;
        const nlongs = Math.floor(data.length / 4);
        const view = new DataView(data.buffer, data.byteOffset, data.length);

        for (let i = 0; i < nlongs; i++) {
            sum = (sum + view.getUint32(i * 4)) >>> 0;
        }

        const left = data.length % 4;
        if (left > 0) {
            let val = 0;
            for (let i = 0; i < left; i++) {
                 val = (val << 8) | data[nlongs*4 + i];
            }
            val = (val << (8 * (4 - left)));
            sum = (sum + val) >>> 0;
        }

        return sum;
    }

    class BinaryWriter {
        constructor() {
            this.data = [];
            this.offset = 0;
        }

        addByte(v) { this.data.push(v & 0xFF); this.offset++; }
        addUShort(v) { this.addByte(v >> 8); this.addByte(v); }
        addShort(v) { this.addUShort(v); }
        addULong(v) { this.addUShort(v >> 16); this.addUShort(v); }
        addBytes(bytes) { bytes.forEach(b => this.addByte(b)); }
        getData() { return new Uint8Array(this.data); }
        getPointer() { return this.offset; }
    }

    function writeGPOS(scripts, features, lookups) {
        const writer = new BinaryWriter();
        writer.addULong(0x00010000);
        const scriptListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const featureListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const lookupListOffsetPos = writer.getPointer(); writer.addUShort(0);

        const scriptListOffset = writer.getPointer();
        writeScriptList(writer, scripts);

        const featureListOffset = writer.getPointer();
        writeFeatureList(writer, features);

        const lookupListOffset = writer.getPointer();
        writeLookupList(writer, lookups);

        const data = writer.getData();
        const start = 0;

        setUShort(data, scriptListOffsetPos, scriptListOffset);
        setUShort(data, featureListOffsetPos, featureListOffset);
        setUShort(data, lookupListOffsetPos, lookupListOffset);

        return data;
    }

    function setUShort(data, pos, val) {
        data[pos] = (val >> 8) & 0xFF;
        data[pos+1] = val & 0xFF;
    }

    function writeScriptList(writer, scripts) {
        const start = writer.getPointer();
        writer.addUShort(scripts.length);
        const recordOffsets = [];
        scripts.forEach(s => {
            for(let i=0; i<4; i++) writer.addByte(s.tag.charCodeAt(i));
            recordOffsets.push(writer.getPointer());
            writer.addUShort(0);
        });
        scripts.forEach((s, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, recordOffsets[i], offset);
            writeScriptTable(writer, s.script);
        });
    }

    function writeScriptTable(writer, script) {
        const start = writer.getPointer();
        const defaultLangSysOffsetPos = writer.getPointer();
        writer.addUShort(0); // Placeholder for defaultLangSysOffset
        writer.addUShort(script.langSysRecords.length);

        const recordOffsets = [];
        script.langSysRecords.forEach(ls => {
             for(let i=0; i<4; i++) writer.addByte(ls.tag.charCodeAt(i));
             recordOffsets.push(writer.getPointer());
             writer.addUShort(0);
        });

        // Write defaultLangSys table (if present) AFTER records
        if (script.defaultLangSys) {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, defaultLangSysOffsetPos, offset);
            writeLangSys(writer, script.defaultLangSys);
        }

        // Write other LangSys tables
        script.langSysRecords.forEach((ls, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, recordOffsets[i], offset);
            writeLangSys(writer, ls.langSys);
        });
    }

    function writeLangSys(writer, langSys) {
        writer.addUShort(0);
        writer.addUShort(langSys.requiredFeatureIndex);
        writer.addUShort(langSys.featureIndexes.length);
        langSys.featureIndexes.forEach(idx => writer.addUShort(idx));
    }

    function writeFeatureList(writer, features) {
        const start = writer.getPointer();
        writer.addUShort(features.length);
        const recordOffsets = [];
        features.forEach(f => {
            for(let i=0; i<4; i++) writer.addByte(f.tag.charCodeAt(i));
            recordOffsets.push(writer.getPointer());
            writer.addUShort(0);
        });
        features.forEach((f, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, recordOffsets[i], offset);
            writeFeatureTable(writer, f.feature);
        });
    }

    function writeFeatureTable(writer, feature) {
        writer.addUShort(feature.featureParams || 0);
        writer.addUShort(feature.lookupListIndexes.length);
        feature.lookupListIndexes.forEach(idx => writer.addUShort(idx));
    }

    function writeLookupList(writer, lookups) {
        const start = writer.getPointer();
        writer.addUShort(lookups.length);
        const offsetsPos = [];
        lookups.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        lookups.forEach((l, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            writeLookupTable(writer, l);
        });
    }

    function writeLookupTable(writer, lookup) {
        if (lookup.rawBytes) {
            writer.addBytes(lookup.rawBytes);
            return;
        }
        if (![1, 2, 8].includes(lookup.lookupType)) {
             throw new Error("Unsupported lookup type " + lookup.lookupType);
        }
        const start = writer.getPointer();
        writer.addUShort(lookup.lookupType);
        writer.addUShort(lookup.lookupFlag);
        writer.addUShort(lookup.subtables.length);
        const offsetsPos = [];
        lookup.subtables.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        lookup.subtables.forEach((st, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            if (lookup.lookupType === 1) writeLookupType1(writer, st);
            else if (lookup.lookupType === 2) writeLookupType2(writer, st);
            else if (lookup.lookupType === 8) writeLookupType8(writer, st);
        });
    }

    function writeLookupType1(writer, subtable) {
        if (subtable.posFormat === 1) {
            writer.addUShort(1);
            const coverageOffsetPos = writer.getPointer();
            writer.addUShort(0);
            writer.addUShort(subtable.valueFormat);
            writeValueRecord(writer, subtable.value, subtable.valueFormat);

            const start = coverageOffsetPos - 2;
            const covOffset = writer.getPointer() - start;
            setUShort(writer.data, coverageOffsetPos, covOffset);
            writeCoverage(writer, subtable.coverage);
        } else {
            throw new Error("Lookup Type 1 Format " + subtable.posFormat + " not implemented");
        }
    }

    function writeLookupType2(writer, subtable) {
         if (subtable.posFormat === 1) {
            writer.addUShort(1);
            const start = writer.getPointer() - 2;
            const covOffsetPos = writer.getPointer(); writer.addUShort(0);
            writer.addUShort(subtable.valueFormat1);
            writer.addUShort(subtable.valueFormat2);
            writer.addUShort(subtable.pairSets.length);
            const pairSetOffsetsPos = [];
            subtable.pairSets.forEach(() => {
                pairSetOffsetsPos.push(writer.getPointer());
                writer.addUShort(0);
            });
            const covOffset = writer.getPointer() - start;
            setUShort(writer.data, covOffsetPos, covOffset);
            writeCoverage(writer, subtable.coverage);
            subtable.pairSets.forEach((pairSet, i) => {
                 const offset = writer.getPointer() - start;
                 setUShort(writer.data, pairSetOffsetsPos[i], offset);
                 writer.addUShort(pairSet.length);
                 pairSet.forEach(pairValue => {
                     writer.addUShort(pairValue.secondGlyph);
                     writeValueRecord(writer, pairValue.value1, subtable.valueFormat1);
                     writeValueRecord(writer, pairValue.value2, subtable.valueFormat2);
                 });
            });
        } else if (subtable.posFormat === 2) {
            writer.addUShort(2);
            const start = writer.getPointer() - 2;
            const covOffsetPos = writer.getPointer(); writer.addUShort(0);
            const classDef1OffsetPos = writer.getPointer(); writer.addUShort(0);
            const classDef2OffsetPos = writer.getPointer(); writer.addUShort(0);
            writer.addUShort(subtable.class1Count);
            writer.addUShort(subtable.class2Count);
            writer.addUShort(subtable.valueFormat1);
            writer.addUShort(subtable.valueFormat2);
            subtable.classRecords.forEach(record => {
                record.forEach(classRecord => {
                    writeValueRecord(writer, classRecord.value1, subtable.valueFormat1);
                    writeValueRecord(writer, classRecord.value2, subtable.valueFormat2);
                });
            });
            const covOffset = writer.getPointer() - start;
            setUShort(writer.data, covOffsetPos, covOffset);
            writeCoverage(writer, subtable.coverage);
            const cd1Offset = writer.getPointer() - start;
            setUShort(writer.data, classDef1OffsetPos, cd1Offset);
            writeClassDef(writer, subtable.classDef1);
            const cd2Offset = writer.getPointer() - start;
            setUShort(writer.data, classDef2OffsetPos, cd2Offset);
            writeClassDef(writer, subtable.classDef2);
        } else {
            throw new Error("Lookup Type 2 Format " + subtable.posFormat + " not implemented");
        }
    }

    function writeValueRecord(writer, value, format) {
        if (!value) value = {};
        if (format & 0x00F0) {
             throw new Error("Device tables in ValueRecord not supported");
        }
        if (format & 0x0001) writer.addShort(value.xPlacement || 0);
        if (format & 0x0002) writer.addShort(value.yPlacement || 0);
        if (format & 0x0004) writer.addShort(value.xAdvance || 0);
        if (format & 0x0008) writer.addShort(value.yAdvance || 0);
    }

    function writeLookupType8(writer, subtable) {
        if (subtable.posFormat === 2) {
             writer.addUShort(2);
             const start = writer.getPointer() - 2;
             const covOffsetPos = writer.getPointer(); writer.addUShort(0);
             const backDefOffsetPos = writer.getPointer(); writer.addUShort(0);
             const inputDefOffsetPos = writer.getPointer(); writer.addUShort(0);
             const lookDefOffsetPos = writer.getPointer(); writer.addUShort(0);
             writer.addUShort(subtable.chainPosClassSet.length);
             const setOffsetsPos = [];
             subtable.chainPosClassSet.forEach(() => {
                 setOffsetsPos.push(writer.getPointer());
                 writer.addUShort(0);
             });
             const covOffset = writer.getPointer() - start;
             setUShort(writer.data, covOffsetPos, covOffset);
             writeCoverage(writer, subtable.coverage);
             const backDefOffset = writer.getPointer() - start;
             setUShort(writer.data, backDefOffsetPos, backDefOffset);
             writeClassDef(writer, subtable.backtrackClassDef);
             const inputDefOffset = writer.getPointer() - start;
             setUShort(writer.data, inputDefOffsetPos, inputDefOffset);
             writeClassDef(writer, subtable.inputClassDef);
             const lookDefOffset = writer.getPointer() - start;
             setUShort(writer.data, lookDefOffsetPos, lookDefOffset);
             writeClassDef(writer, subtable.lookaheadClassDef);
             subtable.chainPosClassSet.forEach((set, i) => {
                 if (set === null) return;
                 const offset = writer.getPointer() - start;
                 setUShort(writer.data, setOffsetsPos[i], offset);
                 writeChainPosClassSet(writer, set);
             });
        } else {
            throw new Error("Lookup Type 8 Format " + subtable.posFormat + " not implemented");
        }
    }

    function writeChainPosClassSet(writer, set) {
        const start = writer.getPointer();
        writer.addUShort(set.chainPosClassRule.length);
        const offsetsPos = [];
        set.chainPosClassRule.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        set.chainPosClassRule.forEach((rule, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            writeChainPosClassRule(writer, rule);
        });
    }

    function writeChainPosClassRule(writer, rule) {
        if (rule.backtrack) {
            writer.addUShort(rule.backtrack.length);
            rule.backtrack.forEach(c => writer.addUShort(c));
        } else {
            writer.addUShort(0);
        }
        writer.addUShort(rule.input.length);
        for (let i = 1; i < rule.input.length; i++) {
            writer.addUShort(rule.input[i]);
        }
        writer.addUShort(rule.lookahead.length);
        rule.lookahead.forEach(c => writer.addUShort(c));
        writer.addUShort(rule.lookupRecords.length);
        rule.lookupRecords.forEach(rec => {
            writer.addUShort(rec.sequenceIndex);
            writer.addUShort(rec.lookupListIndex);
        });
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

    function writeClassDef(writer, classDef) {
        if (classDef.format === 1) {
            writer.addUShort(1);
            writer.addUShort(classDef.startGlyph);
            writer.addUShort(classDef.classes.length);
            classDef.classes.forEach(c => writer.addUShort(c));
        } else if (classDef.format === 2) {
            writer.addUShort(2);
            writer.addUShort(classDef.ranges.length);
            classDef.ranges.forEach(r => {
                writer.addUShort(r.start);
                writer.addUShort(r.end);
                writer.addUShort(r.classId);
            });
        } else {
            throw new Error("ClassDef Format " + classDef.format + " not implemented");
        }
    }

    /**
     * Patches the font to add digit grouping GPOS rules (Async version, supports WOFF2).
     * @param {ArrayBuffer} arrayBuffer - The input font buffer.
     * @returns {Promise<ArrayBuffer>} - The patched font buffer.
     */
    async function patchFontAsync(arrayBuffer) {
        if (!opentype) throw new Error("opentype.js is required");

        const view = new DataView(arrayBuffer);
        const signature = (view.byteLength >= 4) ? String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)) : "";

        let workingBuffer = arrayBuffer;
        let isWoff2 = (signature === 'wOF2');

        if (isWoff2) {
            if (!wawoff2) {
                try {
                    wawoff2 = await import('wawoff2');
                } catch (e) {
                    throw new Error("wawoff2 is required to patch WOFF2 fonts");
                }
            }
            const decompressed = await wawoff2.decompress(new Uint8Array(arrayBuffer));
            workingBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
        }

        const patchedBuffer = patchFont(workingBuffer);

        if (isWoff2) {
            const recompressed = await wawoff2.compress(new Uint8Array(patchedBuffer));
            return recompressed.buffer.slice(recompressed.byteOffset, recompressed.byteOffset + recompressed.byteLength);
        }

        return patchedBuffer;
    }

    function buildGSUBLookup(lookupType, rules, glyphMap) {
        if (lookupType === 1) {
            const mappings = [];
            for (const [inName, outName] of Object.entries(rules.substitutions)) {
                const inputId = glyphMap[inName];
                const outputId = typeof outName === 'string' ? glyphMap[outName] : outName.map(name => glyphMap[name]);
                if (inputId !== undefined && outputId !== undefined) {
                    mappings.push({ inputId, outputId });
                }
            }
            mappings.sort((a, b) => a.inputId - b.inputId);

            const firstDelta = (mappings[0].outputId - mappings[0].inputId + 65536) % 65536;
            let isFormat1 = true;
            for (const m of mappings) {
                const delta = (m.outputId - m.inputId + 65536) % 65536;
                if (delta !== firstDelta) {
                    isFormat1 = false;
                    break;
                }
            }
            
            const coverageGlyphs = mappings.map(m => m.inputId);
            
            let subtable;
            if (isFormat1) {
                subtable = {
                    substFormat: 1,
                    coverage: {
                        format: 1,
                        glyphs: coverageGlyphs
                    },
                    deltaGlyphId: firstDelta
                };
            } else {
                subtable = {
                    substFormat: 2,
                    coverage: {
                        format: 1,
                        glyphs: coverageGlyphs
                    },
                    substitute: mappings.map(m => m.outputId)
                };
            }

            return {
                lookupType: 1,
                lookupFlag: 0,
                subtables: [subtable]
            };
        } else if (lookupType === 2) {
            const mappings = [];
            for (const [inName, outNames] of Object.entries(rules.substitutions)) {
                const inputId = glyphMap[inName];
                if (!Array.isArray(outNames)) {
                     throw new Error("Lookup Type 2 substitutions must map to array of names");
                }
                const outputIds = outNames.map(name => glyphMap[name]);
                if (inputId !== undefined && !outputIds.includes(undefined)) {
                    mappings.push({ inputId, outputIds });
                }
            }
            mappings.sort((a, b) => a.inputId - b.inputId);

            const coverageGlyphs = mappings.map(m => m.inputId);
            const sequences = mappings.map(m => m.outputIds);

            const subtable = {
                substFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: coverageGlyphs
                },
                sequences: sequences
            };

            return {
                lookupType: 2,
                lookupFlag: 0,
                subtables: [subtable]
            };
        } else if (lookupType === 4) {
            const ligatureSets = {};
            for (const [outName, inNames] of Object.entries(rules.substitutions)) {
                const outId = glyphMap[outName];
                if (!Array.isArray(inNames) || inNames.length < 2) {
                     throw new Error("Lookup Type 4 substitutions must map to array of at least 2 names");
                }
                const inIds = inNames.map(name => glyphMap[name]);
                if (outId !== undefined && !inIds.includes(undefined)) {
                    const firstComp = inIds[0];
                    const comps = inIds.slice(1);
                    if (!ligatureSets[firstComp]) {
                        ligatureSets[firstComp] = [];
                    }
                    ligatureSets[firstComp].push({
                        ligGlyph: outId,
                        components: comps
                    });
                }
            }

            const sortedFirstComps = Object.keys(ligatureSets)
                .map(Number)
                .sort((a, b) => a - b);

            const subtable = {
                substFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: sortedFirstComps
                },
                ligatureSets: sortedFirstComps.map(firstComp => {
                    const ligs = ligatureSets[firstComp];
                    ligs.sort((a, b) => b.components.length - a.components.length);
                    return ligs;
                })
            };

            return {
                lookupType: 4,
                lookupFlag: 0,
                subtables: [subtable]
            };
        } else if (lookupType === 8) {
            const backtrackCoverages = rules.backtrack.map(names => {
                return {
                    format: 1,
                    glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
                };
            });

            const lookaheadCoverages = rules.lookahead.map(names => {
                return {
                    format: 1,
                    glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
                };
            });

            const inputGlyphs = rules.coverage.map(name => glyphMap[name]).sort((a, b) => a - b);

            const substitutes = inputGlyphs.map(inputId => {
                const inputName = Object.keys(glyphMap).find(key => glyphMap[key] === inputId);
                const outName = rules.substitutions[inputName];
                const outId = glyphMap[outName];
                if (outId === undefined) {
                    throw new Error(`No substitution mapping for ${inputName}`);
                }
                return outId;
            });

            const subtable = {
                substFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: inputGlyphs
                },
                backtrackCoverages: backtrackCoverages,
                lookaheadCoverages: lookaheadCoverages,
                substitutes: substitutes
            };

            return {
                lookupType: 8,
                lookupFlag: 0,
                subtables: [subtable]
            };
        } else {
            throw new Error("Lookup type " + lookupType + " not implemented yet");
        }
    }

    function writeGSUBLookupList(writer, lookups) {
        const start = writer.getPointer();
        writer.addUShort(lookups.length);
        const offsetsPos = [];
        lookups.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        lookups.forEach((l, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            writeGSUBLookupTable(writer, l);
        });
    }

    function writeGSUBLookupTable(writer, lookup) {
        const start = writer.getPointer();
        writer.addUShort(lookup.lookupType);
        writer.addUShort(lookup.lookupFlag);
        writer.addUShort(lookup.subtables.length);
        const offsetsPos = [];
        lookup.subtables.forEach(() => {
            offsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        lookup.subtables.forEach((st, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            if (lookup.lookupType === 1) writeGSUBLookupType1(writer, st);
            else if (lookup.lookupType === 2) writeGSUBLookupType2(writer, st);
            else if (lookup.lookupType === 4) writeGSUBLookupType4(writer, st);
            else if (lookup.lookupType === 8) writeGSUBLookupType8(writer, st);
            else throw new Error("Unsupported GSUB lookup type " + lookup.lookupType);
        });
    }

    function writeGSUBLookupType1(writer, subtable) {
        const start = writer.getPointer();
        if (subtable.substFormat === 1) {
            writer.addUShort(1); // substFormat
            const coverageOffsetPos = writer.getPointer();
            writer.addUShort(0); // Placeholder for coverageOffset
            writer.addUShort(subtable.deltaGlyphId);
            
            // Write coverage table
            const covOffset = writer.getPointer() - start;
            setUShort(writer.data, coverageOffsetPos, covOffset);
            writeCoverage(writer, subtable.coverage);
        } else if (subtable.substFormat === 2) {
            writer.addUShort(2); // substFormat
            const coverageOffsetPos = writer.getPointer();
            writer.addUShort(0); // Placeholder for coverageOffset
            writer.addUShort(subtable.substitute.length);
            subtable.substitute.forEach(id => writer.addUShort(id));
            
            // Write coverage table
            const covOffset = writer.getPointer() - start;
            setUShort(writer.data, coverageOffsetPos, covOffset);
            writeCoverage(writer, subtable.coverage);
        } else {
            throw new Error("Unsupported GSUB Lookup Type 1 Subtable Format " + subtable.substFormat);
        }
    }

    function writeGSUBLookupType2(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1); // substFormat = 1
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0); // Placeholder for coverageOffset
        
        writer.addUShort(subtable.sequences.length); // sequenceCount
        
        const sequenceOffsetsPos = [];
        subtable.sequences.forEach(() => {
            sequenceOffsetsPos.push(writer.getPointer());
            writer.addUShort(0); // Placeholder for sequenceOffset
        });
        
        // Write Coverage table
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
        
        // Write Sequence tables
        subtable.sequences.forEach((seq, i) => {
            const seqOffset = writer.getPointer() - start;
            setUShort(writer.data, sequenceOffsetsPos[i], seqOffset);
            writer.addUShort(seq.length); // glyphCount
            seq.forEach(id => writer.addUShort(id)); // substituteGlyphIDs
        });
    }

    function writeGSUBLookupType4(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1); // substFormat = 1
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0); // Placeholder for coverageOffset
        
        writer.addUShort(subtable.ligatureSets.length); // ligSetCount
        
        const setOffsetsPos = [];
        subtable.ligatureSets.forEach(() => {
            setOffsetsPos.push(writer.getPointer());
            writer.addUShort(0); // Placeholder for ligatureSetOffset
        });
        
        // Write LigatureSet tables FIRST
        subtable.ligatureSets.forEach((ligSet, i) => {
            const setOffset = writer.getPointer() - start;
            setUShort(writer.data, setOffsetsPos[i], setOffset);
            
            writeGSUBDoubleOffsetLigatureSet(writer, ligSet);
        });

        // Write Coverage table LAST
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
    }

    function writeGSUBDoubleOffsetLigatureSet(writer, ligSet) {
        const setStart = writer.getPointer();
        writer.addUShort(ligSet.length); // ligatureCount
        
        const ligOffsetsPos = [];
        ligSet.forEach(() => {
            ligOffsetsPos.push(writer.getPointer());
            writer.addUShort(0); // Placeholder for ligatureOffset
        });
        
        ligSet.forEach((lig, i) => {
            const ligOffset = writer.getPointer() - setStart; // relative to setStart
            setUShort(writer.data, ligOffsetsPos[i], ligOffset);
            
            writer.addUShort(lig.ligGlyph);
            writer.addUShort(lig.components.length + 1); // compCount (including first component)
            lig.components.forEach(id => writer.addUShort(id));
        });
    }

    function writeGSUBLookupType8(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1); // substFormat = 1
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0); // Placeholder for coverageOffset
        
        writer.addUShort(subtable.backtrackCoverages.length); // backtrackGlyphCount
        const backtrackOffsetsPos = [];
        subtable.backtrackCoverages.forEach(() => {
            backtrackOffsetsPos.push(writer.getPointer());
            writer.addUShort(0); // Placeholder for backtrackCoverageOffset
        });
        
        writer.addUShort(subtable.lookaheadCoverages.length); // lookaheadGlyphCount
        const lookaheadOffsetsPos = [];
        subtable.lookaheadCoverages.forEach(() => {
            lookaheadOffsetsPos.push(writer.getPointer());
            writer.addUShort(0); // Placeholder for lookaheadCoverageOffset
        });
        
        writer.addUShort(subtable.substitutes.length); // glyphCount
        subtable.substitutes.forEach(id => writer.addUShort(id)); // substituteGlyphIDs
        
        // Write Input Coverage Table
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
        
        // Write Backtrack Coverage Tables
        subtable.backtrackCoverages.forEach((cov, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, backtrackOffsetsPos[i], offset);
            writeCoverage(writer, cov);
        });
        
        // Write Lookahead Coverage Tables
        subtable.lookaheadCoverages.forEach((cov, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, lookaheadOffsetsPos[i], offset);
            writeCoverage(writer, cov);
        });
    }

    function writeGSUB(lookupType, rules, glyphMap) {
        const writer = new BinaryWriter();
        writer.addULong(0x00010000); // Version 1.0
        
        const scriptListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const featureListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const lookupListOffsetPos = writer.getPointer(); writer.addUShort(0);
        
        const scripts = [{
            tag: 'DFLT',
            script: {
                defaultLangSys: {
                    requiredFeatureIndex: 0xffff,
                    featureIndexes: [0]
                },
                langSysRecords: []
            }
        }];
        
        const features = [{
            tag: 'test',
            feature: {
                featureParams: 0,
                lookupListIndexes: [0]
            }
        }];
        
        const lookupTable = buildGSUBLookup(lookupType, rules, glyphMap);
        
        const scriptListOffset = writer.getPointer();
        writeScriptList(writer, scripts);
        
        const featureListOffset = writer.getPointer();
        writeFeatureList(writer, features);
        
        const lookupListOffset = writer.getPointer();
        writeGSUBLookupList(writer, [lookupTable]);
        
        const data = writer.getData();
        
        setUShort(data, scriptListOffsetPos, scriptListOffset);
        setUShort(data, featureListOffsetPos, featureListOffset);
        setUShort(data, lookupListOffsetPos, lookupListOffset);
        
        return data;
    }

    return {
        patchFont: patchFont,
        patchFontAsync: patchFontAsync,
        writeGSUB: writeGSUB
    };

}));
