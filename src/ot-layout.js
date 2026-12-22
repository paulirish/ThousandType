'use strict';

const SFNT = require('./sfnt.js');

function writeLangSys(writer, langSys) {
    writer.addUShort(0);
    const reqIdx = langSys.requiredFeatureIndex !== undefined
        ? langSys.requiredFeatureIndex
        : (langSys.reqFeatureIndex !== undefined ? langSys.reqFeatureIndex : 0xffff);
    writer.addUShort(reqIdx);
    writer.addUShort(langSys.featureIndexes.length);
    langSys.featureIndexes.forEach(idx => writer.addUShort(idx));
}

function writeScriptTable(writer, script) {
    const start = writer.getPointer();
    let writeDefaultLangSys = null;
    if (script.defaultLangSys) {
        writeDefaultLangSys = SFNT.writeSingleOffset(writer, start, w => writeLangSys(w, script.defaultLangSys));
    } else {
        writer.addUShort(0);
    }

    writer.addUShort(script.langSysRecords.length);
    const writeLangSysRecords = script.langSysRecords.map(ls => {
        writer.addTag(ls.tag);
        return SFNT.writeSingleOffset(writer, start, w => writeLangSys(w, ls.langSys));
    });

    if (writeDefaultLangSys) writeDefaultLangSys();
    writeLangSysRecords.forEach(fn => fn());
}

function writeScriptList(writer, scripts) {
    const start = writer.getPointer();
    writer.addUShort(scripts.length);
    const writeScripts = scripts.map(s => {
        writer.addTag(s.tag);
        return SFNT.writeSingleOffset(writer, start, w => writeScriptTable(w, s.script));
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
    const writeFeatures = features.map(f => {
        writer.addTag(f.tag);
        return SFNT.writeSingleOffset(writer, start, w => writeFeatureTable(w, f.feature));
    });
    writeFeatures.forEach(fn => fn());
}

function writeLookupList(writer, lookups, writeLookupTableFn) {
    const start = writer.getPointer();
    const writeLookups = SFNT.writeOffsetList(writer, start, lookups, writeLookupTableFn);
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
        throw new Error('Coverage Format ' + coverage.format + ' not implemented');
    }
}

function mergeLookupList(origLookupListBytes, newTablesBytes, newTablesOffsets) {
    const view = new DataView(origLookupListBytes.buffer, origLookupListBytes.byteOffset, origLookupListBytes.byteLength);
    const origLookupCount = view.getUint16(0);
    const n = newTablesBytes.length;

    const shift = n * 2;
    const origHeaderSize = 2 + origLookupCount * 2;
    const origTablesLength = origLookupListBytes.length - origHeaderSize;
    const newOffsetsAfterStart = origHeaderSize + shift + origTablesLength;
    const maxNewOffsetAfter = n > 0
        ? Math.max(...newTablesOffsets.map(o => newOffsetsAfterStart + o))
        : 0;

    const writer = new SFNT.BinaryWriter();
    writer.addUShort(origLookupCount + n);

    if (n === 0 || maxNewOffsetAfter <= 0xFFFF) {
        for (let i = 0; i < origLookupCount; i++) {
            writer.addUShort(view.getUint16(2 + i * 2) + shift);
        }
        for (let i = 0; i < n; i++) {
            writer.addUShort(newOffsetsAfterStart + newTablesOffsets[i]);
        }
        writer.addBytes(origLookupListBytes.subarray(origHeaderSize));
        newTablesBytes.forEach(bytes => writer.addBytes(bytes));
        return writer.getData();
    }

    // Large LookupList (>64KB, e.g. Extension lookups): place new lookup headers before
    // the opaque original block so both new and original Offset16s stay within uint16.
    const newTablesLength = newTablesBytes.reduce((sum, bytes) => sum + bytes.length, 0);
    const origShift = shift + newTablesLength;
    const newOffsetsBeforeStart = origHeaderSize + shift;
    const maxOrigOffsetAfter = origLookupCount > 0
        ? Math.max(...Array.from({ length: origLookupCount }, (_, i) => view.getUint16(2 + i * 2) + origShift))
        : 0;
    const maxNewOffsetBefore = Math.max(...newTablesOffsets.map(o => newOffsetsBeforeStart + o));

    if (maxOrigOffsetAfter > 0xFFFF || maxNewOffsetBefore > 0xFFFF) {
        throw new Error(
            `LookupList offset exceeds uint16 limit (maxOrig=${maxOrigOffsetAfter}, maxNew=${maxNewOffsetBefore})`
        );
    }

    for (let i = 0; i < origLookupCount; i++) {
        writer.addUShort(view.getUint16(2 + i * 2) + origShift);
    }
    for (let i = 0; i < n; i++) {
        writer.addUShort(newOffsetsBeforeStart + newTablesOffsets[i]);
    }
    newTablesBytes.forEach(bytes => writer.addBytes(bytes));
    writer.addBytes(origLookupListBytes.subarray(origHeaderSize));
    return writer.getData();
}

function readLayoutContext(arrayBuffer, tag) {
    const tableBuffer = SFNT.getTable(arrayBuffer, tag);
    const blobs = [];
    let origLookupListBytes = null;

    if (tableBuffer) {
        const view = new DataView(tableBuffer.buffer, tableBuffer.byteOffset, tableBuffer.byteLength);
        const lookupListOffset = view.getUint16(8);
        origLookupListBytes = tableBuffer.subarray(lookupListOffset);

        try {
            const version = view.getUint32(0);
            const scriptListOffset = view.getUint16(4);
            const featureListOffset = view.getUint16(6);
            const lookupCount = view.getUint16(lookupListOffset);
            const offsetInfo = [];
            for (let i = 0; i < lookupCount; i++) {
                offsetInfo.push(lookupListOffset + view.getUint16(lookupListOffset + 2 + i * 2));
            }
            const otherOffsets = [scriptListOffset, featureListOffset, tableBuffer.byteLength];
            if (version === 0x00010001) {
                otherOffsets.push(view.getUint32(10));
            }
            const allOffsets = offsetInfo.concat(otherOffsets);
            for (let i = 0; i < lookupCount; i++) {
                const currentOffset = offsetInfo[i];
                const following = allOffsets.filter(o => o > currentOffset).sort((a, b) => a - b);
                const end = following.length > 0 ? following[0] : tableBuffer.byteLength;
                blobs[i] = tableBuffer.subarray(currentOffset, end);
            }
        } catch (e) {
            console.warn('Failed to parse table for opaque lookup preservation', e);
        }
    }

    return { tableBuffer, blobs, origLookupListBytes };
}

// --- GSUB AST Builders ---

function buildGSUBLookupType1(rules, glyphMap) {
    const mappings = [];
    for (const [inName, outName] of Object.entries(rules.substitutions)) {
        const inputId = glyphMap[inName];
        const outputId = typeof outName === 'string' ? glyphMap[outName] : outName.map(name => glyphMap[name]);
        if (inputId !== undefined && outputId !== undefined) {
            mappings.push({ inputId, outputId });
        }
    }
    if (mappings.length === 0) {
        return {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{ substFormat: 1, coverage: { format: 1, glyphs: [] }, deltaGlyphId: 0 }]
        };
    }

    mappings.sort((a, b) => a.inputId - b.inputId);

    const firstDelta = (mappings[0].outputId - mappings[0].inputId + 65536) % 65536;
    const isFormat1 = mappings.every(m => ((m.outputId - m.inputId + 65536) % 65536) === firstDelta);
    const coverage = { format: 1, glyphs: mappings.map(m => m.inputId) };

    const subtable = isFormat1
        ? { substFormat: 1, coverage, deltaGlyphId: firstDelta }
        : { substFormat: 2, coverage, substitute: mappings.map(m => m.outputId) };

    return { lookupType: 1, lookupFlag: 0, subtables: [subtable] };
}

function buildGSUBLookupType2(rules, glyphMap) {
    const mappings = [];
    for (const [inName, outNames] of Object.entries(rules.substitutions)) {
        const inputId = glyphMap[inName];
        if (!Array.isArray(outNames)) {
            throw new Error('Lookup Type 2 substitutions must map to array of names');
        }
        const outputIds = outNames.map(name => glyphMap[name]);
        if (inputId !== undefined && !outputIds.includes(undefined)) {
            mappings.push({ inputId, outputIds });
        }
    }
    mappings.sort((a, b) => a.inputId - b.inputId);

    return {
        lookupType: 2,
        lookupFlag: 0,
        subtables: [{
            substFormat: 1,
            coverage: { format: 1, glyphs: mappings.map(m => m.inputId) },
            sequences: mappings.map(m => m.outputIds)
        }]
    };
}

function buildGSUBLookupType4(rules, glyphMap) {
    const ligatureSets = {};
    for (const [outName, inNames] of Object.entries(rules.substitutions)) {
        const outId = glyphMap[outName];
        if (!Array.isArray(inNames) || inNames.length < 2) {
            throw new Error('Lookup Type 4 substitutions must map to array of at least 2 names');
        }
        const inIds = inNames.map(name => glyphMap[name]);
        if (outId !== undefined && !inIds.includes(undefined)) {
            const firstComp = inIds[0];
            if (!ligatureSets[firstComp]) ligatureSets[firstComp] = [];
            ligatureSets[firstComp].push({ ligGlyph: outId, components: inIds.slice(1) });
        }
    }

    const sortedFirstComps = Object.keys(ligatureSets).map(Number).sort((a, b) => a - b);
    return {
        lookupType: 4,
        lookupFlag: 0,
        subtables: [{
            substFormat: 1,
            coverage: { format: 1, glyphs: sortedFirstComps },
            ligatureSets: sortedFirstComps.map(firstComp => {
                const ligs = ligatureSets[firstComp];
                ligs.sort((a, b) => b.components.length - a.components.length);
                return ligs;
            })
        }]
    };
}

function buildGSUBLookupType8(rules, glyphMap) {
    const rulesArray = Array.isArray(rules) ? rules : [rules];
    const subtables = rulesArray.map(rule => {
        // Reverse backtrack from logical LTR order into OpenType's nearest-to-target-first order.
        const backtrackCoverages = [...rule.backtrack].reverse().map(names => ({
            format: 1,
            glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
        }));

        const lookaheadCoverages = rule.lookahead.map(names => ({
            format: 1,
            glyphs: names.map(name => glyphMap[name]).sort((a, b) => a - b)
        }));

        const inputGlyphs = rule.coverage.map(name => glyphMap[name]).sort((a, b) => a - b);
        const idSubstitutions = {};
        for (const [inName, outName] of Object.entries(rule.substitutions)) {
            const inId = glyphMap[inName];
            const outId = glyphMap[outName];
            if (inId !== undefined && outId !== undefined) {
                idSubstitutions[inId] = outId;
            }
        }

        const substitutes = inputGlyphs.map(inputId => {
            const outId = idSubstitutions[inputId];
            if (outId === undefined) {
                throw new Error(`No substitution mapping for glyph ID ${inputId}`);
            }
            return outId;
        });

        return {
            substFormat: 1,
            coverage: { format: 1, glyphs: inputGlyphs },
            backtrackCoverages,
            lookaheadCoverages,
            substitutes
        };
    });

    return { lookupType: 8, lookupFlag: 0, subtables };
}

const GSUB_AST_BUILDERS = {
    1: buildGSUBLookupType1,
    2: buildGSUBLookupType2,
    4: buildGSUBLookupType4,
    8: buildGSUBLookupType8
};

function compileLookupAST(lookupType, rules, glyphMap) {
    const builder = GSUB_AST_BUILDERS[lookupType];
    if (!builder) {
        throw new Error('Lookup type ' + lookupType + ' not implemented yet');
    }
    return builder(rules, glyphMap);
}

// --- Binary Lookup Writers ---

const GSUB_WRITERS = {
    1: writeGSUBLookupType1,
    2: writeGSUBLookupType2,
    4: writeGSUBLookupType4,
    8: writeGSUBLookupType8
};

function writeGSUBLookupType1(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(subtable.substFormat);
    const writeCov = SFNT.writeSingleOffset(writer, start, w => writeCoverage(w, subtable.coverage));
    if (subtable.substFormat === 1) {
        writer.addUShort(subtable.deltaGlyphId);
    } else if (subtable.substFormat === 2) {
        writer.addUShort(subtable.substitute.length);
        subtable.substitute.forEach(id => writer.addUShort(id));
    } else {
        throw new Error('Unsupported GSUB Lookup Type 1 Subtable Format ' + subtable.substFormat);
    }
    writeCov();
}

function writeGSUBLookupType2(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(1);
    const writeCov = SFNT.writeSingleOffset(writer, start, w => writeCoverage(w, subtable.coverage));
    const writeSeqs = SFNT.writeOffsetList(writer, start, subtable.sequences, (w, seq) => {
        w.addUShort(seq.length);
        seq.forEach(id => w.addUShort(id));
    });
    writeCov();
    writeSeqs();
}

function writeGSUBLookupType4(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(1);
    const writeCov = SFNT.writeSingleOffset(writer, start, w => writeCoverage(w, subtable.coverage));
    const writeSets = SFNT.writeOffsetList(writer, start, subtable.ligatureSets, (w, ligSet) => {
        const setStart = w.getPointer();
        const writeLigs = SFNT.writeOffsetList(w, setStart, ligSet, (w2, lig) => {
            w2.addUShort(lig.ligGlyph);
            w2.addUShort(lig.components.length + 1);
            lig.components.forEach(id => w2.addUShort(id));
        });
        writeLigs();
    });
    writeSets();
    writeCov();
}

function writeGSUBLookupType8(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(1);
    const writeCov = SFNT.writeSingleOffset(writer, start, w => writeCoverage(w, subtable.coverage));
    const writeBacktrack = SFNT.writeOffsetList(writer, start, subtable.backtrackCoverages, writeCoverage);
    const writeLookahead = SFNT.writeOffsetList(writer, start, subtable.lookaheadCoverages, writeCoverage);
    writer.addUShort(subtable.substitutes.length);
    subtable.substitutes.forEach(id => writer.addUShort(id));
    writeCov();
    writeBacktrack();
    writeLookahead();
}

function writeValueRecord(writer, format, record) {
    if (format & 0x0001) writer.addShort(record.xPlacement || 0);
    if (format & 0x0002) writer.addShort(record.yPlacement || 0);
    if (format & 0x0004) writer.addShort(record.xAdvance || 0);
    if (format & 0x0008) writer.addShort(record.yAdvance || 0);
}

function writeGPOSLookupType1(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(subtable.posFormat);
    const writeCov = SFNT.writeSingleOffset(writer, start, w => writeCoverage(w, subtable.coverage));
    writer.addUShort(subtable.valueFormat);
    if (subtable.posFormat === 1) {
        writeValueRecord(writer, subtable.valueFormat, subtable.valueRecord);
    } else if (subtable.posFormat === 2) {
        writer.addUShort(subtable.valueRecords.length);
        subtable.valueRecords.forEach(vr => writeValueRecord(writer, subtable.valueFormat, vr));
    } else {
        throw new Error('Unsupported GPOS Lookup Type 1 Subtable Format ' + subtable.posFormat);
    }
    writeCov();
}

function writeGPOSLookupType8(writer, subtable) {
    const start = writer.getPointer();
    writer.addUShort(3);
    const writeBacktrack = SFNT.writeOffsetList(writer, start, subtable.backtrackCoverages, writeCoverage);
    const writeInput = SFNT.writeOffsetList(writer, start, subtable.inputCoverages, writeCoverage);
    const writeLookahead = SFNT.writeOffsetList(writer, start, subtable.lookaheadCoverages, writeCoverage);
    writer.addUShort(subtable.posLookupRecords.length);
    subtable.posLookupRecords.forEach(r => {
        writer.addUShort(r.sequenceIndex);
        writer.addUShort(r.lookupListIndex);
    });
    writeBacktrack();
    writeInput();
    writeLookahead();
}

const GPOS_WRITERS = {
    1: writeGPOSLookupType1,
    8: writeGPOSLookupType8
};

function makeLookupTableWriter(writersMap) {
    return function writeLookupTable(writer, lookup) {
        if (lookup.rawBytes) {
            writer.addBytes(lookup.rawBytes);
            return;
        }
        const start = writer.getPointer();
        writer.addUShort(lookup.lookupType);
        writer.addUShort(lookup.lookupFlag);
        const writeSubtables = SFNT.writeOffsetList(writer, start, lookup.subtables, writersMap[lookup.lookupType]);
        writeSubtables();
    };
}

const writeGSUBLookupTable = makeLookupTableWriter(GSUB_WRITERS);
const writeGPOSLookupTable = makeLookupTableWriter(GPOS_WRITERS);

function writeLayoutTable(scripts, features, lookups, writeLookupFn, origLookupListBytes) {
    const writer = new SFNT.BinaryWriter();
    writer.addULong(0x00010000);

    const writeScripts = SFNT.writeSingleOffset(writer, 0, w => writeScriptList(w, scripts));
    const writeFeatures = SFNT.writeSingleOffset(writer, 0, w => writeFeatureList(w, features));

    let writeLookups;
    if (origLookupListBytes) {
        const firstNewIdx = lookups.findIndex(l => !l.rawBytes);
        const newLookups = firstNewIdx === -1 ? [] : lookups.slice(firstNewIdx);
        const newTablesBytes = [];
        const newTablesOffsets = [];
        let currentOffset = 0;

        newLookups.forEach(lookup => {
            const w = new SFNT.BinaryWriter();
            writeLookupFn(w, lookup);
            const bytes = w.getData();
            newTablesBytes.push(bytes);
            newTablesOffsets.push(currentOffset);
            currentOffset += bytes.length;
        });

        const merged = mergeLookupList(origLookupListBytes, newTablesBytes, newTablesOffsets);
        writeLookups = SFNT.writeSingleOffset(writer, 0, w => w.addBytes(merged));
    } else {
        writeLookups = SFNT.writeSingleOffset(writer, 0, w => writeLookupList(w, lookups, writeLookupFn));
    }

    writeScripts();
    writeFeatures();
    writeLookups();
    return writer.getData();
}

function registerFeaturesAndLookups(scripts, features, featureLookupsMap) {
    const newlyCreatedFeatures = [];
    for (const [tag, lookupIndices] of Object.entries(featureLookupsMap)) {
        const matchingRecords = features.filter(f => f.tag === tag);
        if (matchingRecords.length === 0) {
            const record = { tag, feature: { featureParams: 0, lookupListIndexes: [] } };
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

    newlyCreatedFeatures.forEach(record => {
        const featureIdx = features.indexOf(record);
        scripts.forEach(s => {
            if (s.script.defaultLangSys && !s.script.defaultLangSys.featureIndexes.includes(featureIdx)) {
                s.script.defaultLangSys.featureIndexes.push(featureIdx);
            }
            if (s.script.langSysRecords) {
                s.script.langSysRecords.forEach(ls => {
                    if (!ls.langSys.featureIndexes.includes(featureIdx)) {
                        ls.langSys.featureIndexes.push(featureIdx);
                    }
                });
            }
        });
    });
}

function validateFeatureTag(tag) {
    if (!tag || typeof tag !== 'string') return false;
    if (tag.length !== 4) {
        throw new Error(`Invalid OpenType feature tag: "${tag}". Must be exactly 4 characters.`);
    }
    return true;
}

function patchLayoutTable({
    tableTag,
    existingTable,
    origLookupListBytes,
    origLookupBlobs,
    newLookups,
    featureAssignments,
    writeLookupFn,
    onFallback
}) {
    let scripts;
    let features;
    let lookups;

    if (existingTable) {
        scripts = existingTable.scripts || [];
        features = existingTable.features || [];
        lookups = existingTable.lookups || [];
        lookups.forEach((l, i) => {
            if (origLookupBlobs[i]) {
                l.rawBytes = origLookupBlobs[i];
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
        features = [];
        lookups = [];
    }

    const baseIdx = lookups.length;
    lookups.push(...newLookups);

    const featureLookupsMap = {};
    for (const [tag, relIndices] of featureAssignments) {
        if (!validateFeatureTag(tag)) continue;
        if (!featureLookupsMap[tag]) featureLookupsMap[tag] = [];
        relIndices.forEach(relIdx => {
            featureLookupsMap[tag].push(baseIdx + relIdx);
        });
    }

    registerFeaturesAndLookups(scripts, features, featureLookupsMap);

    try {
        return writeLayoutTable(scripts, features, lookups, writeLookupFn, origLookupListBytes);
    } catch (e) {
        console.warn(`Failed to merge existing ${tableTag}. Overwriting with minimal ${tableTag}.`, e);

        const cleanFeatures = [];
        const cleanFeatureIndexes = [];
        Object.entries(featureLookupsMap).forEach(([tag, absIndices], featIdx) => {
            const uniqueRel = [];
            absIndices.forEach(absIdx => {
                const relIdx = absIdx - baseIdx;
                if (!uniqueRel.includes(relIdx)) uniqueRel.push(relIdx);
            });
            cleanFeatures.push({
                tag,
                feature: { featureParams: 0, lookupListIndexes: uniqueRel }
            });
            cleanFeatureIndexes.push(featIdx);
        });

        const cleanScripts = [{
            tag: 'DFLT',
            script: {
                defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: cleanFeatureIndexes },
                langSysRecords: []
            }
        }];

        if (onFallback) onFallback(newLookups);
        return writeLayoutTable(cleanScripts, cleanFeatures, newLookups, writeLookupFn);
    }
}

function compileGSUB(lookupType, rules, glyphMap) {
    const scripts = [{
        tag: 'DFLT',
        script: { defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: [0] }, langSysRecords: [] }
    }];
    const features = [{ tag: 'test', feature: { featureParams: 0, lookupListIndexes: [0] } }];
    const lookupTable = compileLookupAST(lookupType, rules, glyphMap);
    return writeLayoutTable(scripts, features, [lookupTable], writeGSUBLookupTable);
}

function compileGPOS(lookups) {
    const scripts = [{
        tag: 'DFLT',
        script: { defaultLangSys: { requiredFeatureIndex: 0xffff, featureIndexes: [0] }, langSysRecords: [] }
    }];
    const features = [{ tag: 'test', feature: { featureParams: 0, lookupListIndexes: [0] } }];
    const lookupList = Array.isArray(lookups) ? lookups : [lookups];
    return writeLayoutTable(scripts, features, lookupList, writeGPOSLookupTable);
}

module.exports = {
    writeScriptList,
    writeFeatureList,
    writeLookupList,
    writeCoverage,
    mergeLookupList,
    readLayoutContext,
    compileLookupAST,
    writeGSUBLookupTable,
    writeGPOSLookupTable,
    patchLayoutTable,
    compileGSUB,
    compileGPOS
};
