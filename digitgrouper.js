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

    if (opentype && opentype.Font && !opentype.Font.prototype._originalToTables) {
        opentype.Font.prototype._originalToTables = opentype.Font.prototype.toTables;
        opentype.Font.prototype.toTables = function() {
            function computeCheckSum(bytes) {
                let sum = 0;
                const count = Math.floor((bytes.length + 3) / 4);
                for (let i = 0; i < count; i += 1) {
                    sum += (bytes[i * 4] << 24) +
                           (bytes[i * 4 + 1] << 16) +
                           (bytes[i * 4 + 2] << 8) +
                           (bytes[i * 4 + 3] || 0);
                }
                return sum & 0xFFFFFFFF;
            }

            // Fix OS/2 usMaxContext
            if (this.tables && this.tables.os2) {
                if (this.tables.os2.usMaxContent !== undefined) {
                    this.tables.os2.usMaxContext = this.tables.os2.usMaxContent;
                }
            }

            const sfntTable = this._originalToTables();

            if (sfntTable && sfntTable.fields) {
                // Fix post Table Metrics
                const postField = sfntTable.fields.find(f => f.name === 'post table');
                if (postField && postField.value && this.tables && this.tables.post) {
                    const postTable = this.tables.post;
                    if (postTable.italicAngle !== undefined) {
                        postField.value.italicAngle = Math.round(postTable.italicAngle * 0x10000);
                    }
                    if (postTable.underlinePosition !== undefined) {
                        postField.value.underlinePosition = postTable.underlinePosition;
                    }
                    if (postTable.underlineThickness !== undefined) {
                        postField.value.underlineThickness = postTable.underlineThickness;
                    }
                }

                // Fix CFF FontBBox
                const cffField = sfntTable.fields.find(f => f.name === 'CFF  table');
                if (cffField && cffField.value && this.tables && this.tables.head) {
                    const head = this.tables.head;
                    const cffTable = cffField.value;
                    const topDictIndex = cffTable.topDictIndex;
                    if (topDictIndex && topDictIndex.topDicts && topDictIndex.topDicts[0]) {
                        const topDict = topDictIndex.topDicts[0].value;
                        if (topDict && topDict.dict) {
                            const oldBBox = topDict.dict[5] ? topDict.dict[5].value : [0, 0, 0, 0];
                            const bbox = [head.xMin, head.yMin, head.xMax, head.yMax];

                            function sizeOfNumber(v) {
                                if (v >= -107 && v <= 107) return 1;
                                if (v >= 108 && v <= 1131) return 2;
                                if (v >= -1131 && v <= -108) return 2;
                                if (v >= -32768 && v <= 32767) return 3;
                                return 5;
                            }
                            function sizeOfBBox(b) {
                                return b.reduce((sum, v) => sum + sizeOfNumber(v), 0);
                            }

                            const diff = sizeOfBBox(bbox) - sizeOfBBox(oldBBox);

                            if (topDict.dict[5]) {
                                topDict.dict[5].value = bbox;
                            } else {
                                topDict.dict[5] = {
                                    name: 'fontBBox',
                                    type: ['number', 'number', 'number', 'number'],
                                    value: bbox
                                };
                            }

                            if (diff !== 0) {
                                if (topDict.dict[15]) topDict.dict[15].value += diff;
                                if (topDict.dict[17]) topDict.dict[17].value += diff;
                                if (topDict.dict[18]) topDict.dict[18].value[1] += diff;

                                // Reconstruct the SFNT directory table fields to fix padding issues
                                const tables = sfntTable.fields.filter(f => f.name.endsWith(' table')).map(f => f.value);
                                const recordFields = sfntTable.fields.filter(f => f.name.endsWith(' Table Record'));

                                const newTableFields = [];
                                let offset = 12 + recordFields.length * 16;
                                while (offset % 4 !== 0) {
                                    offset += 1;
                                    newTableFields.push({name: 'padding', type: 'BYTE', value: 0});
                                }

                                for (let i = 0; i < tables.length; i += 1) {
                                    const t = tables[i];
                                    const tableLength = t.sizeOf();

                                    const recordField = recordFields.find(rf => rf.value.tag === t.tableName);
                                    if (recordField) {
                                        const tableRecord = recordField.value;
                                        tableRecord.offset = offset;
                                        tableRecord.length = tableLength;
                                        if (t.tableName === 'head') {
                                            t.checkSumAdjustment = 0;
                                        }
                                        tableRecord.checkSum = computeCheckSum(t.encode());
                                    }

                                    newTableFields.push({name: t.tableName + ' table', type: 'RECORD', value: t});
                                    offset += tableLength;
                                    while (offset % 4 !== 0) {
                                        offset += 1;
                                        newTableFields.push({name: 'padding', type: 'BYTE', value: 0});
                                    }
                                }

                                const headerFields = sfntTable.fields.slice(0, 5);
                                recordFields.sort(function(r1, r2) {
                                    if (r1.value.tag > r2.value.tag) return 1;
                                    return -1;
                                });

                                sfntTable.fields = headerFields.concat(recordFields).concat(newTableFields);

                                const headField = newTableFields.find(f => f.name === 'head table');
                                if (headField) {
                                    const headTable = headField.value;
                                    const bytes = sfntTable.encode();
                                    const checkSum = computeCheckSum(bytes);
                                    headTable.checkSumAdjustment = 0xB1B0AFBA - checkSum;
                                }
                            }
                        }
                    }
                }
            }

            return sfntTable;
        };
    }

    let wawoff2 = null;
    if (typeof require === 'function') {
        try {
            wawoff2 = require('wawoff2');
        } catch (e) {}
    }

    const GLYPH_CAPTURE = 'thsp.capture3';
    const GLYPH_SEP = 'thsp.sep3';
    const GLYPH_SEP_UNDERSCORE = 'thsp.sep3_underscore';
    const FEATURE_CALT = 'calt';
    const FEATURE_DGUN = 'dgun';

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
    function ensureCffGlyphNames(font) {
        if ((!font.glyphNames.names || font.glyphNames.names.length === 0) && font.cffEncoding) {
            font.glyphNames.names = font.cffEncoding.charset.slice();
        }
    }

    function addNewGlyphs(font, gapSize = 300) {
        const captureGlyph = new opentype.Glyph({
            name: GLYPH_CAPTURE,
            unicode: undefined,
            advanceWidth: 0,
            path: new opentype.Path()
        });

        const sepGlyph = new opentype.Glyph({
            name: GLYPH_SEP,
            unicode: undefined,
            advanceWidth: gapSize,
            path: new opentype.Path()
        });

        let underscoreGlyph;
        try {
            underscoreGlyph = font.charToGlyph('_');
        } catch (e) {
            // ignore
        }

        let sepUnderscoreGlyph;
        if (underscoreGlyph && underscoreGlyph.index !== 0) {
            sepUnderscoreGlyph = new opentype.Glyph({
                name: GLYPH_SEP_UNDERSCORE,
                unicode: undefined,
                advanceWidth: underscoreGlyph.advanceWidth,
                path: underscoreGlyph.path
            });
        } else {
            sepUnderscoreGlyph = new opentype.Glyph({
                name: GLYPH_SEP_UNDERSCORE,
                unicode: undefined,
                advanceWidth: gapSize,
                path: new opentype.Path()
            });
        }

        const captureIndex = font.glyphs.length;
        font.glyphs.push(captureIndex, captureGlyph);
        font.glyphNames.names.push(captureGlyph.name);

        const sepIndex = font.glyphs.length;
        font.glyphs.push(sepIndex, sepGlyph);
        font.glyphNames.names.push(sepGlyph.name);

        const sepUnderscoreIndex = font.glyphs.length;
        font.glyphs.push(sepUnderscoreIndex, sepUnderscoreGlyph);
        font.glyphNames.names.push(sepUnderscoreGlyph.name);
    }

    function buildDigitGroupingGSUBTable(font, glyphMap, originalGSUBLookupBlobs, options = {}) {
        const digitRegex = /^(zero|one|two|three|four|five|six|seven|eight|nine)(\.1)?(\.tnum)?(\.sc)?(\.soft)?$/i;
        const digitGlyphs = Object.keys(glyphMap).filter(name => digitRegex.test(name));
        const digitGlyphIds = digitGlyphs.map(name => glyphMap[name]).filter(id => id !== undefined && id !== -1);
        if (digitGlyphIds.length === 0) {
             throw new Error("No digit glyphs found in font");
        }



        const featuresConfig = Object.assign({
            space: 'dgsp',
            underscore: 'calt'
        }, options.features);

        let scripts = [];
        let features = [];
        let lookups = [];

        if (font.tables.gsub) {
            scripts = font.tables.gsub.scripts || [];
            features = font.tables.gsub.features || [];
            lookups = font.tables.gsub.lookups || [];
            lookups.forEach((l, i) => {
                if (originalGSUBLookupBlobs[i]) {
                    l.rawBytes = originalGSUBLookupBlobs[i];
                }
            });
        } else {
            scripts = [{
                tag: 'DFLT',
                script: {
                    defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: [] },
                    langSysRecords: []
                }
            }];
        }

        const l1Substitutions = {};
        digitGlyphs.forEach(name => {
             l1Substitutions[name] = [name, GLYPH_CAPTURE];
        });
        const lookup1 = buildGSUBLookup(2, { substitutions: l1Substitutions }, glyphMap, font);

        const lookup2Rule = {
            backtrack: [],
            lookahead: [
                digitGlyphs,
                [GLYPH_CAPTURE],
                digitGlyphs,
                [GLYPH_CAPTURE],
                digitGlyphs
            ],
            coverage: [GLYPH_CAPTURE],
            substitutions: {
                [GLYPH_CAPTURE]: GLYPH_SEP
            }
        };
        const lookup2 = buildGSUBLookup(8, lookup2Rule, glyphMap, font);

        const lookup2UnderscoreRule = {
            backtrack: [],
            lookahead: [
                digitGlyphs,
                [GLYPH_CAPTURE],
                digitGlyphs,
                [GLYPH_CAPTURE],
                digitGlyphs
            ],
            coverage: [GLYPH_CAPTURE],
            substitutions: {
                [GLYPH_CAPTURE]: GLYPH_SEP_UNDERSCORE
            }
        };
        const lookup2_underscore = buildGSUBLookup(8, lookup2UnderscoreRule, glyphMap, font);

        const l3Substitutions = {};
        digitGlyphs.forEach(name => {
             l3Substitutions[name] = [name, GLYPH_CAPTURE];
        });
        const lookup3 = buildGSUBLookup(4, { substitutions: l3Substitutions }, glyphMap, font);

        const l1Index = lookups.length;
        lookups.push(lookup1);
        const l2Index = lookups.length;
        lookups.push(lookup2);
        const l2UnderIndex = lookups.length;
        lookups.push(lookup2_underscore);
        const l3Index = lookups.length;
        lookups.push(lookup3);

        const featureLookupsMap = {};

        function addLookupsToFeature(tag, lookupIndices) {
            if (!tag || typeof tag !== 'string') return;
            if (tag.length !== 4) {
                 throw new Error(`Invalid OpenType feature tag: "${tag}". Must be exactly 4 characters.`);
            }
            if (!featureLookupsMap[tag]) {
                featureLookupsMap[tag] = [];
            }
            featureLookupsMap[tag].push(...lookupIndices);
        }

        if (featuresConfig.space) {
            addLookupsToFeature(featuresConfig.space, [l1Index, l2Index, l3Index]);
        }

        if (featuresConfig.underscore) {
            addLookupsToFeature(featuresConfig.underscore, [l1Index, l2UnderIndex, l3Index]);
        }

        const newlyCreatedFeatures = [];
        for (const [tag, lookupIndices] of Object.entries(featureLookupsMap)) {
            const matchingRecords = features.filter(f => f.tag === tag);
            if (matchingRecords.length === 0) {
                const record = { tag: tag, feature: { featureParams: 0, lookupListIndexes: [] } };
                features.push(record);
                matchingRecords.push(record);
                newlyCreatedFeatures.push(record);
            }
            matchingRecords.forEach(record => {
                lookupIndices.forEach(idx => {
                    if (!record.feature.lookupListIndexes.includes(idx)) {
                        record.feature.lookupListIndexes.push(idx);
                    }
                });
            });
        }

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

        newlyCreatedFeatures.forEach(record => {
             addFeatureToAllScripts(scripts, features.indexOf(record));
        });

        try {
            return writeGSUBTable(scripts, features, lookups);
        } catch (e) {
            console.warn("Failed to merge existing GSUB. Overwriting with minimal GSUB.", e);

            const cleanFeatures = [];
            const cleanFeatureIndexes = [];
            let featIdx = 0;

            for (const [tag, lookupIndices] of Object.entries(featureLookupsMap)) {
                const mappedIndices = lookupIndices.map(idx => {
                    if (idx === l1Index) return 0;
                    if (idx === l2Index) return 1;
                    if (idx === l2UnderIndex) return 2;
                    if (idx === l3Index) return 3;
                });
                cleanFeatures.push({
                    tag: tag,
                    feature: { featureParams: 0, lookupListIndexes: mappedIndices }
                });
                cleanFeatureIndexes.push(featIdx++);
            }

            const cleanScripts = [{
                tag: 'DFLT',
                script: {
                    defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: cleanFeatureIndexes },
                    langSysRecords: []
                }
            }];

            const cleanLookups = [lookup1, lookup2, lookup2_underscore, lookup3];
            return writeGSUBTable(cleanScripts, cleanFeatures, cleanLookups);
        }
    }

    function serializeBaseFont(font) {
        const originalGpos = font.tables.gpos;
        const originalGsub = font.tables.gsub;

        delete font.tables.gpos;
        delete font.tables.gsub;

        font._fastSerialization = true;
        let fontBuffer = font.toArrayBuffer();
        delete font._fastSerialization;

        if (originalGpos) font.tables.gpos = originalGpos;
        if (originalGsub) font.tables.gsub = originalGsub;

        const sigView = new DataView(fontBuffer);
        if (sigView.byteLength >= 4 && sigView.getUint32(0) === 0) {
            const signature = (font.outlinesFormat === 'cff') ? 0x4F54544F : 0x00010000;
            sigView.setUint32(0, signature);
        }

        return fontBuffer;
    }

    function patchFont(arrayBuffer, options = {}) {
        if (!opentype) throw new Error("opentype.js is required");

        const view = new DataView(arrayBuffer);
        if (view.byteLength >= 4) {
            const signature = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
            if (signature === 'wOF2') {
                throw new Error("WOFF2 support requires async processing. Use patchFontAsync instead.");
            }
        }

        const font = opentype.parse(arrayBuffer);

        const gposBytes = getTableData(arrayBuffer, 'GPOS');
        const gsubBuffer = getTableData(arrayBuffer, 'GSUB');
        const originalGSUBLookupBlobs = getLookupBlobs(gsubBuffer);

        ensureCffGlyphNames(font);
        addNewGlyphs(font);

        const glyphMap = {};
        for (let i = 0; i < font.glyphs.length; i++) {
            const glyph = font.glyphs.get(i);
            if (glyph.name) {
                glyphMap[glyph.name] = i;
            }
        }

        const digitNames = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
        digitNames.forEach((name, idx) => {
            if (glyphMap[name] === undefined) {
                const glyphIndex = font.charToGlyphIndex(String(idx));
                if (glyphIndex !== 0) {
                    glyphMap[name] = glyphIndex;
                    const glyph = font.glyphs.get(glyphIndex);
                    if (glyph) {
                        glyph.name = name;
                    }
                }
            }
        });

        const gsubData = buildDigitGroupingGSUBTable(font, glyphMap, originalGSUBLookupBlobs, options);
        let fontBuffer = serializeBaseFont(font);

        fontBuffer = injectTable(fontBuffer, 'GSUB', gsubData);
        if (gposBytes) {
            fontBuffer = injectTable(fontBuffer, 'GPOS', gposBytes);
        }

        return fontBuffer;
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

    function getLookupBlobs(tableBuffer) {
        const originalLookupBlobs = [];
        if (tableBuffer) {
            try {
                const view = new DataView(tableBuffer.buffer, tableBuffer.byteOffset, tableBuffer.byteLength);
                const scriptListOffset = view.getUint16(4);
                const featureListOffset = view.getUint16(6);
                const lookupListOffset = view.getUint16(8);
                const lookupListStart = lookupListOffset;
                const lookupCount = view.getUint16(lookupListStart);
                const offsetInfo = [];
                for (let i = 0; i < lookupCount; i++) {
                    offsetInfo.push({
                        index: i,
                        offset: lookupListStart + view.getUint16(lookupListStart + 2 + i * 2)
                    });
                }
                const version = view.getUint32(0);
                const otherOffsets = [scriptListOffset, featureListOffset, tableBuffer.byteLength];
                if (version === 0x00010001) {
                    otherOffsets.push(view.getUint32(10));
                }

                const sorted = offsetInfo.slice().sort((a, b) => a.offset - b.offset);
                for (let i = 0; i < sorted.length; i++) {
                    let end = tableBuffer.byteLength;
                    if (i < sorted.length - 1) {
                        end = sorted[i + 1].offset;
                    } else {
                        const following = otherOffsets.filter(o => o > sorted[i].offset).sort((a, b) => a - b);
                        if (following.length > 0) end = following[0];
                    }
                    originalLookupBlobs[sorted[i].index] = tableBuffer.subarray(sorted[i].offset, end);
                }
            } catch (e) {
                console.warn("Failed to parse table for opaque lookup preservation", e);
            }
        }
        return originalLookupBlobs;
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
        addBytes(bytes) {
            for (let i = 0; i < bytes.length; i++) {
                this.addByte(bytes[i]);
            }
        }
        getData() { return new Uint8Array(this.data); }
        getPointer() { return this.offset; }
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



    /**
     * Patches the font to add digit grouping GPOS rules (Async version, supports WOFF2).
     * @param {ArrayBuffer} arrayBuffer - The input font buffer.
     * @returns {Promise<ArrayBuffer>} - The patched font buffer.
     */
    async function patchFontAsync(arrayBuffer, options = {}) {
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

        const patchedBuffer = patchFont(workingBuffer, options);

        if (isWoff2) {
            const recompressed = await wawoff2.compress(new Uint8Array(patchedBuffer));
            return recompressed.buffer.slice(recompressed.byteOffset, recompressed.byteOffset + recompressed.byteLength);
        }

        return patchedBuffer;
    }

    function buildGSUBLookupType1(rules, glyphMap) {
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
    }

    function buildGSUBLookupType2(rules, glyphMap) {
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
    }

    function buildGSUBLookupType4(rules, glyphMap) {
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
    }

    function buildGSUBLookupType8(rules, glyphMap, font) {
        const rulesArray = Array.isArray(rules) ? rules : [rules];
        const subtables = rulesArray.map(rule => {
            const backtrackCoverages = rule.backtrack.map(names => {
                return {
                    format: 1,
                    glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
                };
            });

            const lookaheadCoverages = rule.lookahead.map(names => {
                return {
                    format: 1,
                    glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
                };
            });

            const inputGlyphs = rule.coverage.map(name => glyphMap[name]).sort((a, b) => a - b);

            const substitutes = inputGlyphs.map(inputId => {
                if (!font) {
                    throw new Error("Font object is required for Type 8 GSUB lookup");
                }
                const glyph = font.glyphs.get(inputId);
                if (!glyph) {
                    throw new Error(`Glyph not found for ID ${inputId}`);
                }
                const inputName = glyph.name;
                if (!inputName) {
                    throw new Error(`Glyph name missing for ID ${inputId}`);
                }
                const outName = rule.substitutions[inputName];
                const outId = glyphMap[outName];
                if (outId === undefined) {
                    throw new Error(`No substitution mapping for ${inputName}`);
                }
                return outId;
            });

            return {
                substFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: inputGlyphs
                },
                backtrackCoverages: backtrackCoverages,
                lookaheadCoverages: lookaheadCoverages,
                substitutes: substitutes
            };
        });

        return {
            lookupType: 8,
            lookupFlag: 0,
            subtables: subtables
        };
    }

    const GSUB_AST_BUILDERS = {
        1: buildGSUBLookupType1,
        2: buildGSUBLookupType2,
        4: buildGSUBLookupType4,
        8: buildGSUBLookupType8
    };

    function buildGSUBLookup(lookupType, rules, glyphMap, font) {
        const builder = GSUB_AST_BUILDERS[lookupType];
        if (!builder) {
            throw new Error("Lookup type " + lookupType + " not implemented yet");
        }
        return builder(rules, glyphMap, font);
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

    const GSUB_WRITERS = {
        1: writeGSUBLookupType1,
        2: writeGSUBLookupType2,
        4: writeGSUBLookupType4,
        8: writeGSUBLookupType8
    };

    function writeGSUBLookupTable(writer, lookup) {
        if (lookup.rawBytes) {
            writer.addBytes(lookup.rawBytes);
            return;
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

        const subtableWriter = GSUB_WRITERS[lookup.lookupType];
        if (!subtableWriter) {
            throw new Error("Unsupported GSUB lookup type " + lookup.lookupType);
        }

        lookup.subtables.forEach((st, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, offsetsPos[i], offset);
            subtableWriter(writer, st);
        });
    }

    function writeGSUBLookupType1(writer, subtable) {
        const start = writer.getPointer();
        let coverageOffsetPos;
        if (subtable.substFormat === 1) {
            writer.addUShort(1);
            coverageOffsetPos = writer.getPointer();
            writer.addUShort(0);
            writer.addUShort(subtable.deltaGlyphId);
        } else if (subtable.substFormat === 2) {
            writer.addUShort(2);
            coverageOffsetPos = writer.getPointer();
            writer.addUShort(0);
            writer.addUShort(subtable.substitute.length);
            subtable.substitute.forEach(id => writer.addUShort(id));
        } else {
            throw new Error("Unsupported GSUB Lookup Type 1 Subtable Format " + subtable.substFormat);
        }
        
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
    }

    function writeGSUBLookupType2(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0);
        
        writer.addUShort(subtable.sequences.length);
        
        const sequenceOffsetsPos = [];
        subtable.sequences.forEach(() => {
            sequenceOffsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
        
        subtable.sequences.forEach((seq, i) => {
            const seqOffset = writer.getPointer() - start;
            setUShort(writer.data, sequenceOffsetsPos[i], seqOffset);
            writer.addUShort(seq.length);
            seq.forEach(id => writer.addUShort(id));
        });
    }

    function writeGSUBLookupType4(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0);
        
        writer.addUShort(subtable.ligatureSets.length);
        
        const setOffsetsPos = [];
        subtable.ligatureSets.forEach(() => {
            setOffsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        
        subtable.ligatureSets.forEach((ligSet, i) => {
            const setOffset = writer.getPointer() - start;
            setUShort(writer.data, setOffsetsPos[i], setOffset);
            writeGSUBDoubleOffsetLigatureSet(writer, ligSet);
        });

        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
    }

    function writeGSUBDoubleOffsetLigatureSet(writer, ligSet) {
        const setStart = writer.getPointer();
        writer.addUShort(ligSet.length);
        
        const ligOffsetsPos = [];
        ligSet.forEach(() => {
            ligOffsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        
        ligSet.forEach((lig, i) => {
            const ligOffset = writer.getPointer() - setStart; // relative to setStart
            setUShort(writer.data, ligOffsetsPos[i], ligOffset);
            
            writer.addUShort(lig.ligGlyph);
            writer.addUShort(lig.components.length + 1);
            lig.components.forEach(id => writer.addUShort(id));
        });
    }

    function writeGSUBLookupType8(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const coverageOffsetPos = writer.getPointer();
        writer.addUShort(0);
        
        writer.addUShort(subtable.backtrackCoverages.length);
        const backtrackOffsetsPos = [];
        subtable.backtrackCoverages.forEach(() => {
            backtrackOffsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        
        writer.addUShort(subtable.lookaheadCoverages.length);
        const lookaheadOffsetsPos = [];
        subtable.lookaheadCoverages.forEach(() => {
            lookaheadOffsetsPos.push(writer.getPointer());
            writer.addUShort(0);
        });
        
        writer.addUShort(subtable.substitutes.length);
        subtable.substitutes.forEach(id => writer.addUShort(id));
        
        const covOffset = writer.getPointer() - start;
        setUShort(writer.data, coverageOffsetPos, covOffset);
        writeCoverage(writer, subtable.coverage);
        
        subtable.backtrackCoverages.forEach((cov, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, backtrackOffsetsPos[i], offset);
            writeCoverage(writer, cov);
        });
        
        subtable.lookaheadCoverages.forEach((cov, i) => {
            const offset = writer.getPointer() - start;
            setUShort(writer.data, lookaheadOffsetsPos[i], offset);
            writeCoverage(writer, cov);
        });
    }

    function writeGSUBTable(scripts, features, lookups) {
        const writer = new BinaryWriter();
        writer.addULong(0x00010000); // Version 1.0
        
        const scriptListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const featureListOffsetPos = writer.getPointer(); writer.addUShort(0);
        const lookupListOffsetPos = writer.getPointer(); writer.addUShort(0);
        
        const scriptListOffset = writer.getPointer();
        writeScriptList(writer, scripts);
        
        const featureListOffset = writer.getPointer();
        writeFeatureList(writer, features);
        
        const lookupListOffset = writer.getPointer();
        writeGSUBLookupList(writer, lookups);
        
        const data = writer.getData();
        
        setUShort(data, scriptListOffsetPos, scriptListOffset);
        setUShort(data, featureListOffsetPos, featureListOffset);
        setUShort(data, lookupListOffsetPos, lookupListOffset);
        
        return data;
    }

    function writeGSUB(lookupType, rules, glyphMap) {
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
        
        const mockFont = {
            glyphs: {
                get(id) {
                    const name = Object.keys(glyphMap).find(key => glyphMap[key] === id);
                    return name ? { name: name } : null;
                }
            }
        };
        
        const lookupTable = buildGSUBLookup(lookupType, rules, glyphMap, mockFont);
        return writeGSUBTable(scripts, features, [lookupTable]);
    }

    return {
        patchFont: patchFont,
        patchFontAsync: patchFontAsync,
        writeGSUB: writeGSUB
    };

}));
