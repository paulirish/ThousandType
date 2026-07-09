(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['opentype.js', './writer-utils.js'], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('opentype.js'), require('./writer-utils.js'));
    } else {
        root.Monospace = factory(root.opentype, root.WriterUtils);
    }
}(typeof self !== 'undefined' ? self : this, function (opentype, WriterUtils) {
    'use strict';

    const FEATURE_CALT = 'calt';
    const GLYPH_SEP = 'thsp.sep3';
    const GLYPH_SEP_UNDERSCORE = 'thsp.sep3_underscore';

    function isFontMonospaced(font) {
        const chars = ['i', 'I', 'l', 'W'];
        const widths = [];
        for (const char of chars) {
            try {
                const glyph = font.charToGlyph(char);
                if (glyph && glyph.index !== 0) {
                    widths.push(glyph.advanceWidth);
                }
            } catch (e) {
                // ignore
            }
        }
        if (widths.length === 0) {
            return false;
        }
        const firstWidth = widths[0];
        return widths.every(w => w === firstWidth);
    }

    function buildDigitGroupingGPOSTable(font, glyphMap, originalGPOSLookupBlobs, gapSize, options = {}) {
        const digitRegex = /^(zero|one|two|three|four|five|six|seven|eight|nine)(\.1)?(\.tnum)?(\.sc)?(\.soft)?$/i;
        const digitGlyphs = Object.keys(glyphMap).filter(name => digitRegex.test(name));
        const digitGlyphIds = digitGlyphs.map(name => glyphMap[name]).filter(id => id !== undefined && id !== -1);
        if (digitGlyphIds.length === 0) {
             return null;
        }

        const featuresConfig = Object.assign({
            space: 'dgsp',
            underscore: FEATURE_CALT
        }, options.features);

        let scripts = [];
        let features = [];
        let lookups = [];

        if (font.tables.gpos) {
            scripts = font.tables.gpos.scripts || [];
            features = font.tables.gpos.features || [];
            lookups = font.tables.gpos.lookups || [];
            lookups.forEach((l, i) => {
                if (originalGPOSLookupBlobs[i]) {
                    l.rawBytes = originalGPOSLookupBlobs[i];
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

        const lookup1 = {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: digitGlyphIds
                },
                valueFormat: 1,
                valueRecord: { xPlacement: gapSize }
            }]
        };

        const lookup2 = {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: {
                    format: 1,
                    glyphs: digitGlyphIds
                },
                valueFormat: 1,
                valueRecord: { xPlacement: Math.round(gapSize / 2) }
            }]
        };

        const l1Index = lookups.length;
        lookups.push(lookup1);
        const l2Index = lookups.length;
        lookups.push(lookup2);

        const sepIds = [];
        if (glyphMap[GLYPH_SEP] !== undefined) sepIds.push(glyphMap[GLYPH_SEP]);
        if (glyphMap[GLYPH_SEP_UNDERSCORE] !== undefined) sepIds.push(glyphMap[GLYPH_SEP_UNDERSCORE]);

        if (sepIds.length === 0) {
            return null;
        }

        const lookup3 = {
            lookupType: 8,
            lookupFlag: 0,
            subtables: [{
                backtrackCoverages: [
                    { format: 1, glyphs: sepIds }
                ],
                inputCoverages: [
                    { format: 1, glyphs: digitGlyphIds },
                    { format: 1, glyphs: digitGlyphIds }
                ],
                lookaheadCoverages: [],
                posLookupRecords: [
                    { sequenceIndex: 0, lookupListIndex: l1Index },
                    { sequenceIndex: 1, lookupListIndex: l2Index }
                ]
            }]
        };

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
            addLookupsToFeature(featuresConfig.space, [l3Index]);
        }
        if (featuresConfig.underscore) {
            addLookupsToFeature(featuresConfig.underscore, [l3Index]);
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
            return writeGPOSTable(scripts, features, lookups, options.origLookupListBytesGPOS);
        } catch (e) {
            console.warn("Failed to merge existing GPOS. Overwriting with minimal GPOS.", e);
            const cleanFeatures = [];
            const cleanFeatureIndexes = [];
            let featIdx = 0;

            for (const [tag, lookupIndices] of Object.entries(featureLookupsMap)) {
                cleanFeatures.push({
                    tag: tag,
                    feature: { featureParams: 0, lookupListIndexes: [] }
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

            const cleanLookups = [lookup1, lookup2, lookup3];

            cleanFeatures.forEach((cf, i) => {
                cf.feature.lookupListIndexes = featureLookupsMap[cf.tag].map(idx => {
                    if (idx === l1Index) return 0;
                    if (idx === l2Index) return 1;
                    if (idx === l3Index) return 2;
                });
            });

            return writeGPOSTable(cleanScripts, cleanFeatures, cleanLookups);
        }
    }

    function clonePath(path) {
        const newPath = new opentype.Path();
        if (path && path.commands) {
            newPath.commands = path.commands.map(cmd => ({ ...cmd }));
        }
        newPath.fill = path ? path.fill : null;
        newPath.stroke = path ? path.stroke : null;
        return newPath;
    }

    function getShiftsList(visualGapSize) {
        return [
            { name: 'lf_1_4', dx: -Math.round(visualGapSize / 4) },
            { name: 'lf_1_2', dx: -Math.round(visualGapSize / 2) },
            { name: 'lf_3_4', dx: -Math.round(visualGapSize * 3 / 4) },
            { name: 'lf_1_1', dx: -visualGapSize },
            { name: 'rt_1_1', dx: visualGapSize },
            { name: 'rt_2_3', dx: Math.round(visualGapSize * 2 / 3) },
            { name: 'rt_1_3', dx: Math.round(visualGapSize / 3) },
            { name: 'rt_1_2', dx: Math.round(visualGapSize / 2) }
        ];
    }

    function applyTerminalCFFShifts(font, visualGapSize, glyphMap) {
        const shiftsList = getShiftsList(visualGapSize);
        const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

        digits.forEach(digitName => {
            let origGlyph = null;
            try {
                origGlyph = font.charToGlyph(digitName === 'zero' ? '0' : digitName === 'one' ? '1' : digitName === 'two' ? '2' : digitName === 'three' ? '3' : digitName === 'four' ? '4' : digitName === 'five' ? '5' : digitName === 'six' ? '6' : digitName === 'seven' ? '7' : digitName === 'eight' ? '8' : '9');
            } catch(e) {}

            if (!origGlyph && glyphMap) {
                const idx = glyphMap[digitName];
                if (idx !== undefined) {
                    origGlyph = font.glyphs.get(idx);
                }
            }

            if (!origGlyph) {
                for (let i = 0; i < font.glyphs.length; i++) {
                    const g = font.glyphs.get(i);
                    if (g.name === digitName) {
                        origGlyph = g;
                        break;
                    }
                }
            }

            if (origGlyph) {
                shiftsList.forEach(shift => {
                    const newName = `${digitName}.${shift.name}`;
                    const shiftedPath = clonePath(origGlyph.path);
                    shiftedPath.commands.forEach(cmd => {
                        if (cmd.x !== undefined) cmd.x += shift.dx;
                        if (cmd.y !== undefined) cmd.y += 0;
                        if (cmd.x1 !== undefined) cmd.x1 += shift.dx;
                        if (cmd.y1 !== undefined) cmd.y1 += 0;
                        if (cmd.x2 !== undefined) cmd.x2 += shift.dx;
                        if (cmd.y2 !== undefined) cmd.y2 += 0;
                    });

                    const newGlyph = new opentype.Glyph({
                        name: newName,
                        unicode: undefined,
                        advanceWidth: origGlyph.advanceWidth,
                        path: shiftedPath
                    });

                    const newIndex = font.glyphs.length;
                    font.glyphs.push(newIndex, newGlyph);
                    font.glyphNames.names.push(newGlyph.name);
                    if (glyphMap) {
                        glyphMap[newName] = newIndex;
                    }
                });
            }
        });
    }

    function writeTerminalTTFShifts(newGlyfView, startOffset, glyphMap, numGlyphs, digits, shiftsList, getGlyphHeader) {
        let glyfCurrentOffset = startOffset;
        const shiftOffsets = [];
        digits.forEach(digitName => {
            const origIndex = glyphMap[digitName];
            if (origIndex !== undefined && origIndex < numGlyphs) {
                const header = getGlyphHeader(origIndex) || { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
                shiftsList.forEach(shift => {
                    shiftOffsets.push(glyfCurrentOffset);

                    newGlyfView.setInt16(glyfCurrentOffset, -1); // numberOfContours
                    newGlyfView.setInt16(glyfCurrentOffset + 2, header.xMin + shift.dx);
                    newGlyfView.setInt16(glyfCurrentOffset + 4, header.yMin);
                    newGlyfView.setInt16(glyfCurrentOffset + 6, header.xMax + shift.dx);
                    newGlyfView.setInt16(glyfCurrentOffset + 8, header.yMax);
                    newGlyfView.setUint16(glyfCurrentOffset + 10, 0x0003); // flags
                    newGlyfView.setUint16(glyfCurrentOffset + 12, origIndex);
                    newGlyfView.setInt16(glyfCurrentOffset + 14, shift.dx); // argument1 (dx)
                    newGlyfView.setInt16(glyfCurrentOffset + 16, 0); // argument2 (dy)

                    glyfCurrentOffset += 18;
                });
            }
        });
        return { glyfCurrentOffset, shiftOffsets };
    }

    function writeMonospaceUnderscoreComposite(newGlyfView, offset, origHeader, scaleX, dx, underscoreIndex) {
        newGlyfView.setInt16(offset, -1); // numberOfContours
        newGlyfView.setInt16(offset + 2, Math.round(origHeader.xMin * scaleX) + dx);
        newGlyfView.setInt16(offset + 4, origHeader.yMin);
        newGlyfView.setInt16(offset + 6, Math.round(origHeader.xMax * scaleX) + dx);
        newGlyfView.setInt16(offset + 8, origHeader.yMax);
        newGlyfView.setUint16(offset + 10, 0x0043); // flags
        newGlyfView.setUint16(offset + 12, underscoreIndex);
        newGlyfView.setInt16(offset + 14, dx); // argument1
        newGlyfView.setInt16(offset + 16, 0); // argument2
        newGlyfView.setInt16(offset + 18, Math.round(scaleX * 16384)); // scaleX
        newGlyfView.setInt16(offset + 20, 0x4000); // scaleY
    }

    function writeGPOSTable(scripts, features, lookups, origLookupListBytes) {
        const writer = new WriterUtils.BinaryWriter();
        writer.addULong(0x00010000); // Version 1.0

        const writeScripts = WriterUtils.writeSingleOffset(writer, 0, (w) => WriterUtils.writeScriptList(w, scripts));
        const writeFeatures = WriterUtils.writeSingleOffset(writer, 0, (w) => WriterUtils.writeFeatureList(w, features));
        
        let writeLookups;
        if (origLookupListBytes) {
            const firstNewLookupIdx = lookups.findIndex(l => !l.rawBytes);
            const newLookups = firstNewLookupIdx === -1 ? [] : lookups.slice(firstNewLookupIdx);
            
            const newTablesBytes = [];
            const newTablesOffsets = [];
            let currentOffset = 0;
            newLookups.forEach(lookup => {
                const w = new WriterUtils.BinaryWriter();
                writeGPOSLookupTable(w, lookup);
                const bytes = w.getData();
                newTablesBytes.push(bytes);
                newTablesOffsets.push(currentOffset);
                currentOffset += bytes.length;
            });
            
            const mergedLookupListBytes = WriterUtils.mergeLookupList(origLookupListBytes, newTablesBytes, newTablesOffsets);
            writeLookups = WriterUtils.writeSingleOffset(writer, 0, (w) => {
                w.addBytes(mergedLookupListBytes);
            });
        } else {
            writeLookups = WriterUtils.writeSingleOffset(writer, 0, (w) => WriterUtils.writeLookupList(w, lookups, writeGPOSLookupTable));
        }

        writeScripts();
        writeFeatures();
        writeLookups();

        return writer.getData();
    }

    const GPOS_WRITERS = {
        1: writeGPOSLookupType1,
        8: writeGPOSLookupType8
    };

    function writeGPOSLookupTable(writer, lookup) {
        if (lookup.rawBytes) {
            writer.addBytes(lookup.rawBytes);
            return;
        }
        const start = writer.getPointer();
        writer.addUShort(lookup.lookupType);
        writer.addUShort(lookup.lookupFlag);
        const writeSubtables = WriterUtils.writeOffsetList(writer, start, lookup.subtables, GPOS_WRITERS[lookup.lookupType]);
        writeSubtables();
    }

    function writeGPOSLookupType1(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(subtable.posFormat);
        const writeCoverageTable = WriterUtils.writeSingleOffset(writer, start, (w) => WriterUtils.writeCoverage(w, subtable.coverage));
        writer.addUShort(subtable.valueFormat);
        if (subtable.posFormat === 1) {
            writeValueRecord(writer, subtable.valueFormat, subtable.valueRecord);
        } else if (subtable.posFormat === 2) {
            writer.addUShort(subtable.valueRecords.length);
            subtable.valueRecords.forEach(vr => writeValueRecord(writer, subtable.valueFormat, vr));
        } else {
            throw new Error("Unsupported GPOS Lookup Type 1 Subtable Format " + subtable.posFormat);
        }
        writeCoverageTable();
    }

    function writeValueRecord(writer, format, record) {
        if (format & 0x0001) writer.addShort(record.xPlacement || 0);
        if (format & 0x0002) writer.addShort(record.yPlacement || 0);
        if (format & 0x0004) writer.addShort(record.xAdvance || 0);
        if (format & 0x0008) writer.addShort(record.yAdvance || 0);
    }

    function writeGPOSLookupType8(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(3); // Format 3 (Coverage-based)

        const writeBacktrack = WriterUtils.writeOffsetList(writer, start, subtable.backtrackCoverages, WriterUtils.writeCoverage);
        const writeInput = WriterUtils.writeOffsetList(writer, start, subtable.inputCoverages, WriterUtils.writeCoverage);
        const writeLookahead = WriterUtils.writeOffsetList(writer, start, subtable.lookaheadCoverages, WriterUtils.writeCoverage);

        writer.addUShort(subtable.posLookupRecords.length);
        subtable.posLookupRecords.forEach(r => {
            writer.addUShort(r.sequenceIndex);
            writer.addUShort(r.lookupListIndex);
        });

        writeBacktrack();
        writeInput();
        writeLookahead();
    }

    function writeGPOS(lookups, glyphMap) {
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

        const lookupList = Array.isArray(lookups) ? lookups : [lookups];
        return writeGPOSTable(scripts, features, lookupList);
    }

    return {
        isFontMonospaced,
        buildDigitGroupingGPOSTable,
        writeGPOS,
        applyTerminalCFFShifts,
        writeTerminalTTFShifts,
        writeMonospaceUnderscoreComposite,
        clonePath,
        getShiftsList
    };
}));
