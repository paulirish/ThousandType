'use strict';

const opentype = require('opentype.js');
const SFNT = require('./sfnt.js');
const OTLayout = require('./ot-layout.js');
const Rules = require('./grouping-rules.js');

const SFNT_SIGNATURE_TTF = 0x00010000;
const SFNT_SIGNATURE_CFF = 0x4F54544F;
const WOFF2_SIGNATURE = 0x774F4632;
const STRIPPED_TABLES = ['feat', 'morx', 'mort', 'HVAR', 'MVAR', 'VVAR'];

let wawoff2 = null;
try {
    wawoff2 = require('wawoff2');
} catch (e) {}

function isIconFont(name) {
    if (!name || typeof name !== 'string') return false;
    return /icon|symbol|awesome|glyph|feather|icomoon|octicon/i.test(name);
}

function isFontMonospaced(font) {
    const widths = [];
    for (const char of ['i', 'I', 'l', 'W']) {
        try {
            const glyph = font.charToGlyph(char);
            if (glyph && glyph.index !== 0) {
                widths.push(glyph.advanceWidth);
            }
        } catch (e) {}
    }
    return widths.length > 0 && widths.every(w => w === widths[0]);
}

function getFontName(names, property) {
    if (!names) return '';
    for (const platform of ['windows', 'macintosh', 'unicode']) {
        if (names[platform] && names[platform][property]) {
            const val = names[platform][property];
            if (typeof val === 'string') return val;
            if (val.en) return val.en;
            const values = Object.values(val);
            if (values.length > 0) return values[0];
        }
    }
    return '';
}

function getZeroGlyphWidth(font) {
    try {
        const zeroGlyph = font.charToGlyph('0');
        if (zeroGlyph && zeroGlyph.index !== 0) {
            return zeroGlyph.advanceWidth;
        }
    } catch (e) {}
    return 300;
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

function renameFontNames(names, suffix) {
    const psSuffix = '-' + suffix.trim().replace(/[-\s]+/g, '');
    for (const platform of ['unicode', 'macintosh', 'windows']) {
        const table = names[platform];
        if (!table) continue;

        if (table.fontFamily) {
            for (const lang in table.fontFamily) {
                table.fontFamily[lang] = table.fontFamily[lang].trim() + ' ' + suffix;
            }
        }
        if (table.preferredFamily) {
            for (const lang in table.preferredFamily) {
                table.preferredFamily[lang] = table.preferredFamily[lang].trim() + ' ' + suffix;
            }
        }
        if (table.uniqueID) {
            for (const lang in table.uniqueID) {
                table.uniqueID[lang] = table.uniqueID[lang].trim() + ';' + suffix.trim();
            }
        }
        if (table.postScriptName) {
            for (const lang in table.postScriptName) {
                const orig = table.postScriptName[lang].trim();
                if (orig.includes('-')) {
                    const parts = orig.split('-');
                    parts[0] += psSuffix;
                    table.postScriptName[lang] = parts.join('-');
                } else {
                    table.postScriptName[lang] = orig + psSuffix;
                }
            }
        }
        if (table.fullName) {
            for (const lang in table.fullName) {
                const origFullName = table.fullName[lang].trim();
                const origFamily = table.fontFamily ? table.fontFamily[lang] : '';
                if (origFamily && origFamily.length > suffix.length + 1) {
                    const familyWithoutSuffix = origFamily.substring(0, origFamily.length - (suffix.length + 1));
                    if (origFullName.startsWith(familyWithoutSuffix)) {
                        table.fullName[lang] = origFullName.replace(familyWithoutSuffix, origFamily);
                        continue;
                    }
                }
                table.fullName[lang] = origFullName + ' ' + suffix;
            }
        }
    }
}

function encodeNameTable(names) {
    const tempFont = new opentype.Font({
        familyName: 'tmp',
        styleName: 'Regular',
        unitsPerEm: 1000,
        ascender: 800,
        descender: -200,
        glyphs: []
    });
    tempFont.names = names;
    const sfntTable = tempFont.toTables();
    const nameField = sfntTable.fields.find(f => f.name === 'name table');
    return new Uint8Array(nameField.value.encode());
}

function buildGlyphMap(font) {
    const glyphMap = {};
    for (let i = 0; i < font.glyphs.length; i++) {
        const glyph = font.glyphs.get(i);
        if (glyph.name) {
            glyphMap[glyph.name] = i;
        }
    }
    return glyphMap;
}

function ensureDigitGlyphNames(font, glyphMap) {
    Rules.DIGIT_NAMES.forEach((name, idx) => {
        if (glyphMap[name] === undefined) {
            const glyphIndex = font.charToGlyphIndex(String(idx));
            if (glyphIndex !== 0) {
                const glyph = font.glyphs.get(glyphIndex);
                if (glyph) {
                    glyph.name = name;
                    glyphMap[name] = glyphIndex;
                }
            }
        }
    });
}

function ensureCffGlyphNames(font) {
    if (!font.glyphNames) {
        font.glyphNames = { names: [] };
    }
    if ((!font.glyphNames.names || font.glyphNames.names.length === 0) && font.cffEncoding) {
        font.glyphNames.names = font.cffEncoding.charset.slice();
    }
}

function planPatch(font, options = {}) {
    const terminal = Boolean(options.terminal);
    const monospaced = isFontMonospaced(font);
    const zeroWidth = getZeroGlyphWidth(font);
    const visualGapSize = Math.round(zeroWidth / 3);
    const gapSize = monospaced ? 0 : Math.round(zeroWidth / 4);
    const shifts = Rules.getTerminalShifts(visualGapSize);

    const glyphMap = buildGlyphMap(font);
    ensureDigitGlyphNames(font, glyphMap);
    ensureCffGlyphNames(font);

    let underscoreGlyph = null;
    try {
        const g = font.charToGlyph('_');
        if (g && g.index !== 0) underscoreGlyph = g;
    } catch (e) {}

    const terminalDigits = terminal
        ? Rules.DIGIT_NAMES.filter(d => glyphMap[d] !== undefined)
        : [];
    const numShiftGlyphs = terminalDigits.length * shifts.length;

    return {
        monospaced,
        terminal,
        zeroWidth,
        visualGapSize,
        gapSize,
        glyphMap,
        underscoreGlyph,
        shifts,
        terminalDigits,
        numShiftGlyphs,
        features: options.features
    };
}

function appendGlyph(font, glyphMap, glyph) {
    const idx = font.glyphs.length;
    font.glyphs.push(idx, glyph);
    font.glyphNames.names.push(glyph.name);
    glyphMap[glyph.name] = idx;
}

function addNewGlyphs(font, plan) {
    const { gapSize, visualGapSize, monospaced, terminal, underscoreGlyph, shifts, glyphMap } = plan;

    appendGlyph(font, glyphMap, new opentype.Glyph({
        name: Rules.GLYPH_CAPTURE,
        unicode: undefined,
        advanceWidth: 0,
        path: new opentype.Path()
    }));

    appendGlyph(font, glyphMap, new opentype.Glyph({
        name: Rules.GLYPH_SEP,
        unicode: undefined,
        advanceWidth: gapSize,
        path: new opentype.Path()
    }));

    let sepUnderscoreGlyph;
    if (underscoreGlyph) {
        let path = underscoreGlyph.path;
        if (monospaced) {
            const scaleX = 2 * (visualGapSize / underscoreGlyph.advanceWidth);
            const dx = -Math.round(visualGapSize / 2);
            const scaledPath = clonePath(underscoreGlyph.path);
            if (scaledPath.commands) {
                scaledPath.commands.forEach(cmd => {
                    if (cmd.x !== undefined) cmd.x = cmd.x * scaleX + dx;
                    if (cmd.x1 !== undefined) cmd.x1 = cmd.x1 * scaleX + dx;
                    if (cmd.x2 !== undefined) cmd.x2 = cmd.x2 * scaleX + dx;
                });
            }
            path = scaledPath;
        }
        sepUnderscoreGlyph = new opentype.Glyph({
            name: Rules.GLYPH_SEP_UNDERSCORE,
            unicode: undefined,
            advanceWidth: monospaced ? 0 : underscoreGlyph.advanceWidth,
            path
        });
    } else {
        sepUnderscoreGlyph = new opentype.Glyph({
            name: Rules.GLYPH_SEP_UNDERSCORE,
            unicode: undefined,
            advanceWidth: gapSize,
            path: new opentype.Path()
        });
    }
    appendGlyph(font, glyphMap, sepUnderscoreGlyph);

    appendGlyph(font, glyphMap, new opentype.Glyph({
        name: Rules.GLYPH_IGNORE_CAPTURE,
        unicode: undefined,
        advanceWidth: 0,
        path: new opentype.Path()
    }));

    if (terminal) {
        Rules.DIGIT_NAMES.forEach((digitName, digitIdx) => {
            let origGlyph = null;
            try {
                origGlyph = font.charToGlyph(String(digitIdx));
            } catch (e) {}
            if (!origGlyph && glyphMap[digitName] !== undefined) {
                origGlyph = font.glyphs.get(glyphMap[digitName]);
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
            if (!origGlyph) return;

            shifts.forEach(shift => {
                const shiftedPath = clonePath(origGlyph.path);
                shiftedPath.commands.forEach(cmd => {
                    if (cmd.x !== undefined) cmd.x += shift.dx;
                    if (cmd.x1 !== undefined) cmd.x1 += shift.dx;
                    if (cmd.x2 !== undefined) cmd.x2 += shift.dx;
                });
                appendGlyph(font, glyphMap, new opentype.Glyph({
                    name: `${digitName}.${shift.name}`,
                    unicode: undefined,
                    advanceWidth: origGlyph.advanceWidth,
                    path: shiftedPath
                }));
            });
        });
    }
}

// --- CFF / Serial Fallback Helpers ---

function sizeOfCffNumber(v) {
    if (v >= -107 && v <= 107) return 1;
    if ((v >= 108 && v <= 1131) || (v >= -1131 && v <= -108)) return 2;
    if (v >= -32768 && v <= 32767) return 3;
    return 5;
}

function reconstructSfntDirectory(sfntTable) {
    const tables = sfntTable.fields.filter(f => f.name.endsWith(' table')).map(f => f.value);
    const recordFields = sfntTable.fields.filter(f => f.name.endsWith(' Table Record'));

    const newTableFields = [];
    let offset = 12 + recordFields.length * 16;
    while (offset % 4 !== 0) {
        offset += 1;
        newTableFields.push({ name: 'padding', type: 'BYTE', value: 0 });
    }

    for (const t of tables) {
        const tableLength = t.sizeOf();
        const recordField = recordFields.find(rf => rf.value.tag === t.tableName);
        if (recordField) {
            recordField.value.offset = offset;
            recordField.value.length = tableLength;
            if (t.tableName === 'head') t.checkSumAdjustment = 0;
            recordField.value.checkSum = SFNT.calcChecksum(t.encode());
        }
        newTableFields.push({ name: t.tableName + ' table', type: 'RECORD', value: t });
        offset += tableLength;
        while (offset % 4 !== 0) {
            offset += 1;
            newTableFields.push({ name: 'padding', type: 'BYTE', value: 0 });
        }
    }

    const headerFields = sfntTable.fields.slice(0, 5);
    recordFields.sort((r1, r2) => (r1.value.tag > r2.value.tag ? 1 : -1));
    sfntTable.fields = headerFields.concat(recordFields).concat(newTableFields);

    const headField = newTableFields.find(f => f.name === 'head table');
    if (headField) {
        const checkSum = SFNT.calcChecksum(sfntTable.encode());
        headField.value.checkSumAdjustment = 0xB1B0AFBA - checkSum;
    }
}

function adjustCffFontBBox(sfntTable, head) {
    const cffField = sfntTable.fields.find(f => f.name === 'CFF  table');
    if (!cffField || !cffField.value || !head) return;

    const topDictIndex = cffField.value.topDictIndex;
    if (!topDictIndex || !topDictIndex.topDicts || !topDictIndex.topDicts[0]) return;

    const topDict = topDictIndex.topDicts[0].value;
    if (!topDict || !topDict.dict) return;

    const oldBBox = topDict.dict[5] ? topDict.dict[5].value : [0, 0, 0, 0];
    const bbox = [head.xMin, head.yMin, head.xMax, head.yMax];
    const sizeOf = b => b.reduce((sum, v) => sum + sizeOfCffNumber(v), 0);
    const diff = sizeOf(bbox) - sizeOf(oldBBox);

    if (topDict.dict[5]) {
        topDict.dict[5].value = bbox;
    } else {
        topDict.dict[5] = { name: 'fontBBox', type: ['number', 'number', 'number', 'number'], value: bbox };
    }

    if (diff !== 0) {
        if (topDict.dict[15]) topDict.dict[15].value += diff;
        if (topDict.dict[17]) topDict.dict[17].value += diff;
        if (topDict.dict[18]) topDict.dict[18].value[1] += diff;
        reconstructSfntDirectory(sfntTable);
    }
}

function serializeBaseFont(font) {
    const originalGpos = font.tables.gpos;
    const originalGsub = font.tables.gsub;
    const originalToTables = font.toTables;

    delete font.tables.gpos;
    delete font.tables.gsub;

    font.toTables = function() {
        if (this.tables && this.tables.hhea) {
            if (!this.ascent) this.ascent = this.tables.hhea.ascender;
            if (!this.descent) this.descent = this.tables.hhea.descender;
            if (this.lineGap === undefined) this.lineGap = this.tables.hhea.lineGap;
        }
        if (this.tables && this.tables.os2 && this.tables.os2.usMaxContent !== undefined) {
            this.tables.os2.usMaxContext = this.tables.os2.usMaxContent;
        }

        const sfntTable = originalToTables.call(this);
        if (sfntTable && sfntTable.fields) {
            const hheaField = sfntTable.fields.find(f => f.name === 'hhea table');
            if (hheaField && hheaField.value && this.tables && this.tables.hhea) {
                const orig = this.tables.hhea;
                const val = hheaField.value;
                for (const k of ['lineGap', 'caretSlopeRise', 'caretSlopeRun', 'caretOffset', 'metricDataFormat']) {
                    if (orig[k] !== undefined) val[k] = orig[k];
                }
            }

            const postField = sfntTable.fields.find(f => f.name === 'post table');
            if (postField && postField.value && this.tables && this.tables.post) {
                const post = this.tables.post;
                if (post.italicAngle !== undefined) postField.value.italicAngle = Math.round(post.italicAngle * 0x10000);
                if (post.underlinePosition !== undefined) postField.value.underlinePosition = post.underlinePosition;
                if (post.underlineThickness !== undefined) postField.value.underlineThickness = post.underlineThickness;
            }

            adjustCffFontBBox(sfntTable, this.tables && this.tables.head);
        }
        return sfntTable;
    };

    let fontBuffer;
    try {
        font._fastSerialization = true;
        fontBuffer = font.toArrayBuffer();
    } finally {
        delete font._fastSerialization;
        font.toTables = originalToTables;
        if (originalGpos) font.tables.gpos = originalGpos;
        if (originalGsub) font.tables.gsub = originalGsub;
    }

    const sigView = new DataView(fontBuffer);
    if (sigView.byteLength >= 4 && sigView.getUint32(0) === 0) {
        sigView.setUint32(0, font.outlinesFormat === 'cff' ? SFNT_SIGNATURE_CFF : SFNT_SIGNATURE_TTF);
    }
    return fontBuffer;
}

// --- TTF Binary Table Rebuilders ---

function writeLocaOffset(locaView, indexToLocFormat, index, value) {
    if (indexToLocFormat === 0) {
        locaView.setUint16(index * 2, value / 2);
    } else {
        locaView.setUint32(index * 4, value);
    }
}

function rebuildHmtxAndHhea(hheaData, hmtxData, numGlyphs, newNumGlyphs, plan) {
    const hheaView = new DataView(hheaData.buffer, hheaData.byteOffset, hheaData.byteLength);
    const numberOfHMetrics = hheaView.getUint16(34);

    const newHmtxData = new Uint8Array(newNumGlyphs * 4);
    const newHmtxView = new DataView(newHmtxData.buffer);
    const hmtxView = new DataView(hmtxData.buffer, hmtxData.byteOffset, hmtxData.byteLength);

    let hmtxOffset = 0;
    let lastWidth = 0;
    for (let i = 0; i < numberOfHMetrics; i++) {
        lastWidth = hmtxView.getUint16(hmtxOffset);
        newHmtxView.setUint16(i * 4, lastWidth);
        newHmtxView.setInt16(i * 4 + 2, hmtxView.getInt16(hmtxOffset + 2));
        hmtxOffset += 4;
    }
    for (let i = numberOfHMetrics; i < numGlyphs; i++) {
        newHmtxView.setUint16(i * 4, lastWidth);
        newHmtxView.setInt16(i * 4 + 2, hmtxView.getInt16(hmtxOffset));
        hmtxOffset += 2;
    }

    const underscoreIndex = plan.underscoreGlyph ? plan.underscoreGlyph.index : 0;
    const underscoreWidth = underscoreIndex > 0 && underscoreIndex < numGlyphs
        ? (plan.monospaced ? plan.gapSize : newHmtxView.getUint16(underscoreIndex * 4))
        : plan.gapSize;
    const underscoreLsb = underscoreIndex > 0 && underscoreIndex < numGlyphs
        ? newHmtxView.getInt16(underscoreIndex * 4 + 2)
        : 0;

    // 4 added glyphs: capture3, sep3, sep3_underscore, ignore_capture
    newHmtxView.setUint16(numGlyphs * 4, 0);
    newHmtxView.setInt16(numGlyphs * 4 + 2, 0);
    newHmtxView.setUint16((numGlyphs + 1) * 4, plan.gapSize);
    newHmtxView.setInt16((numGlyphs + 1) * 4 + 2, 0);
    newHmtxView.setUint16((numGlyphs + 2) * 4, underscoreWidth);
    newHmtxView.setInt16((numGlyphs + 2) * 4 + 2, underscoreLsb);
    newHmtxView.setUint16((numGlyphs + 3) * 4, 0);
    newHmtxView.setInt16((numGlyphs + 3) * 4 + 2, 0);

    if (plan.terminal) {
        let idx = numGlyphs + 4;
        for (const digitName of plan.terminalDigits) {
            const origIdx = plan.glyphMap[digitName];
            const origWidth = newHmtxView.getUint16(origIdx * 4);
            const origLsb = newHmtxView.getInt16(origIdx * 4 + 2);
            for (const shift of plan.shifts) {
                newHmtxView.setUint16(idx * 4, origWidth);
                newHmtxView.setInt16(idx * 4 + 2, origLsb + shift.dx);
                idx++;
            }
        }
    }

    const newHheaData = new Uint8Array(hheaData);
    new DataView(newHheaData.buffer).setUint16(34, newNumGlyphs);
    return { newHmtxData, newHheaData };
}

function rebuildGlyfAndLoca(glyfData, locaData, indexToLocFormat, numGlyphs, newNumGlyphs, newHmtxData, plan) {
    const locaView = new DataView(locaData.buffer, locaData.byteOffset, locaData.byteLength);
    const readLoca = (idx) => (indexToLocFormat === 0 ? locaView.getUint16(idx * 2) * 2 : locaView.getUint32(idx * 4));

    const getGlyphHeader = (glyphIndex) => {
        const start = readLoca(glyphIndex);
        const end = readLoca(glyphIndex + 1);
        if (start === end) return null;
        const v = new DataView(glyfData.buffer, glyfData.byteOffset + start, end - start);
        return {
            numberOfContours: v.getInt16(0),
            xMin: v.getInt16(2),
            yMin: v.getInt16(4),
            xMax: v.getInt16(6),
            yMax: v.getInt16(8)
        };
    };

    const underscoreIndex = plan.underscoreGlyph ? plan.underscoreGlyph.index : 0;
    let underscoreGlyfData = new Uint8Array(0);
    if (underscoreIndex > 0 && underscoreIndex < numGlyphs) {
        const start = readLoca(underscoreIndex);
        const end = readLoca(underscoreIndex + 1);
        if (end > start) {
            underscoreGlyfData = new Uint8Array(glyfData.buffer, glyfData.byteOffset + start, end - start);
        }
    }

    const isMonoCompositeUnderscore = plan.monospaced && underscoreIndex > 0;
    const pad = underscoreGlyfData.length % 2;
    const finalUnderscoreSize = isMonoCompositeUnderscore ? 22 : (underscoreGlyfData.length + pad);
    const shiftGlyphsSize = plan.numShiftGlyphs * 18;
    const newGlyfData = new Uint8Array(glyfData.length + finalUnderscoreSize + shiftGlyphsSize);
    newGlyfData.set(glyfData, 0);

    const newGlyfView = new DataView(newGlyfData.buffer);
    if (isMonoCompositeUnderscore) {
        const newHmtxView = new DataView(newHmtxData.buffer, newHmtxData.byteOffset, newHmtxData.byteLength);
        const origWidth = underscoreIndex > 0 && underscoreIndex < numGlyphs ? newHmtxView.getUint16(underscoreIndex * 4) : 0;
        const scaleX = origWidth > 0 ? (plan.visualGapSize / origWidth) * 2 : 1.0;
        const dx = -Math.round(plan.visualGapSize / 2);
        const origHeader = getGlyphHeader(underscoreIndex) || { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };

        const off = glyfData.length;
        newGlyfView.setInt16(off, -1);
        newGlyfView.setInt16(off + 2, Math.round(origHeader.xMin * scaleX) + dx);
        newGlyfView.setInt16(off + 4, origHeader.yMin);
        newGlyfView.setInt16(off + 6, Math.round(origHeader.xMax * scaleX) + dx);
        newGlyfView.setInt16(off + 8, origHeader.yMax);
        newGlyfView.setUint16(off + 10, 0x0043);
        newGlyfView.setUint16(off + 12, underscoreIndex);
        newGlyfView.setInt16(off + 14, dx);
        newGlyfView.setInt16(off + 16, 0);
        newGlyfView.setInt16(off + 18, Math.round(scaleX * 16384));
        newGlyfView.setInt16(off + 20, 0x4000);
    } else {
        newGlyfData.set(underscoreGlyfData, glyfData.length);
    }

    let glyfCursor = glyfData.length + finalUnderscoreSize;
    const shiftOffsets = [];
    if (plan.terminal) {
        for (const digitName of plan.terminalDigits) {
            const origIndex = plan.glyphMap[digitName];
            const header = getGlyphHeader(origIndex) || { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
            for (const shift of plan.shifts) {
                shiftOffsets.push(glyfCursor);
                newGlyfView.setInt16(glyfCursor, -1);
                newGlyfView.setInt16(glyfCursor + 2, header.xMin + shift.dx);
                newGlyfView.setInt16(glyfCursor + 4, header.yMin);
                newGlyfView.setInt16(glyfCursor + 6, header.xMax + shift.dx);
                newGlyfView.setInt16(glyfCursor + 8, header.yMax);
                newGlyfView.setUint16(glyfCursor + 10, 0x0003);
                newGlyfView.setUint16(glyfCursor + 12, origIndex);
                newGlyfView.setInt16(glyfCursor + 14, shift.dx);
                newGlyfView.setInt16(glyfCursor + 16, 0);
                glyfCursor += 18;
            }
        }
    }

    if (indexToLocFormat === 0 && glyfCursor > 0x1FFFF) {
        return { newGlyfData: null, newLocaData: null };
    }

    const entrySize = indexToLocFormat === 0 ? 2 : 4;
    const newLocaData = new Uint8Array((newNumGlyphs + 1) * entrySize);
    newLocaData.set(locaData);
    const newLocaView = new DataView(newLocaData.buffer);

    writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 1, glyfData.length);
    writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 2, glyfData.length);
    writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 3, glyfData.length + finalUnderscoreSize);
    writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 4, glyfData.length + finalUnderscoreSize);
    shiftOffsets.forEach((offset, idx) => writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 4 + idx, offset));
    writeLocaOffset(newLocaView, indexToLocFormat, newNumGlyphs, glyfCursor);

    return { newGlyfData, newLocaData };
}

function rebuildPostTable(postData, plan) {
    if (postData.length < 32) return null;
    const postView = new DataView(postData.buffer, postData.byteOffset, postData.byteLength);
    if (postView.getUint32(0) !== 0x00020000) {
        return new Uint8Array(postData);
    }

    const numberOfGlyphs = postView.getUint16(32);
    if (34 + numberOfGlyphs * 2 > postData.length) return null;

    let postOffset = 34 + numberOfGlyphs * 2;
    let customNamesCount = 0;
    while (postOffset < postData.length) {
        customNamesCount++;
        postOffset += 1 + postData[postOffset];
    }

    const newNames = [
        Rules.GLYPH_CAPTURE,
        Rules.GLYPH_SEP,
        Rules.GLYPH_SEP_UNDERSCORE,
        Rules.GLYPH_IGNORE_CAPTURE
    ];
    if (plan.terminal) {
        for (const digitName of plan.terminalDigits) {
            for (const shift of plan.shifts) {
                newNames.push(`${digitName}.${shift.name}`);
            }
        }
    }

    const newNumberOfGlyphs = numberOfGlyphs + newNames.length;
    const nextCustomIndex = 258 + customNamesCount;
    const extraNameBytes = newNames.reduce((sum, name) => sum + 1 + name.length, 0);
    const newPostData = new Uint8Array(postData.length + newNames.length * 2 + extraNameBytes);
    const newPostView = new DataView(newPostData.buffer);

    newPostData.set(postData.subarray(0, 32), 0);
    newPostView.setUint16(32, newNumberOfGlyphs);
    newPostData.set(postData.subarray(34, 34 + numberOfGlyphs * 2), 34);

    for (let i = 0; i < newNames.length; i++) {
        newPostView.setUint16(34 + numberOfGlyphs * 2 + i * 2, nextCustomIndex + i);
    }

    const oldNamesStart = 34 + numberOfGlyphs * 2;
    const newNamesStart = 34 + newNumberOfGlyphs * 2;
    newPostData.set(postData.subarray(oldNamesStart), newNamesStart);

    let writeOffset = newNamesStart + (postData.length - oldNamesStart);
    for (const name of newNames) {
        newPostData[writeOffset] = name.length;
        for (let i = 0; i < name.length; i++) {
            newPostData[writeOffset + 1 + i] = name.charCodeAt(i);
        }
        writeOffset += 1 + name.length;
    }
    return newPostData;
}

function rebuildGvarTable(gvarData, numNewGlyphs) {
    if (!gvarData) return null;
    const view = new DataView(gvarData.buffer, gvarData.byteOffset, gvarData.byteLength);
    const glyphCount = view.getUint16(12);
    const isLongOffsets = (view.getUint16(14) & 0x0001) !== 0;
    const offsetSize = isLongOffsets ? 4 : 2;
    const sharedTuplesOffset = view.getUint32(8);
    const glyphVariationDataArrayOffset = view.getUint32(16);

    const offsets = [];
    for (let i = 0; i <= glyphCount; i++) {
        offsets.push(isLongOffsets ? view.getUint32(20 + i * 4) : view.getUint16(20 + i * 2));
    }
    const lastOffset = offsets[offsets.length - 1];
    for (let i = 0; i < numNewGlyphs; i++) {
        offsets.push(lastOffset);
    }

    const addedBytes = numNewGlyphs * offsetSize;
    const newGvarData = new Uint8Array(gvarData.length + addedBytes);
    const newView = new DataView(newGvarData.buffer);

    newGvarData.set(gvarData.subarray(0, 20), 0);
    if (sharedTuplesOffset > 0) newView.setUint32(8, sharedTuplesOffset + addedBytes);
    newView.setUint16(12, glyphCount + numNewGlyphs);
    newView.setUint32(16, glyphVariationDataArrayOffset + addedBytes);

    let writePos = 20;
    for (const offset of offsets) {
        if (isLongOffsets) {
            newView.setUint32(writePos, offset);
            writePos += 4;
        } else {
            newView.setUint16(writePos, offset);
            writePos += 2;
        }
    }

    const restStart = 20 + (glyphCount + 1) * offsetSize;
    newGvarData.set(gvarData.subarray(restStart), writePos);
    return newGvarData;
}

function patchTTFBinary(arrayBuffer, gsubData, gposData, plan, newNameTableData) {
    const parsed = SFNT.parseDirectory(arrayBuffer);
    if (!parsed || parsed.signature !== SFNT_SIGNATURE_TTF) return null;

    const getTable = (tag) => {
        const entry = parsed.tableMap[tag];
        return entry ? new Uint8Array(arrayBuffer, entry.offset, entry.length) : null;
    };

    const headData = getTable('head');
    const maxpData = getTable('maxp');
    const hmtxData = getTable('hmtx');
    const hheaData = getTable('hhea');
    const locaData = getTable('loca');
    const glyfData = getTable('glyf');
    const postData = getTable('post');
    if (!headData || !maxpData || !hmtxData || !hheaData || !locaData || !glyfData || !postData) {
        return null;
    }

    const numGlyphs = new DataView(maxpData.buffer, maxpData.byteOffset, maxpData.byteLength).getUint16(4);
    const addedGlyphCount = 4 + plan.numShiftGlyphs;
    const newNumGlyphs = numGlyphs + addedGlyphCount;

    const newMaxpData = new Uint8Array(maxpData);
    new DataView(newMaxpData.buffer).setUint16(4, newNumGlyphs);

    const { newHmtxData, newHheaData } = rebuildHmtxAndHhea(hheaData, hmtxData, numGlyphs, newNumGlyphs, plan);

    const indexToLocFormat = new DataView(headData.buffer, headData.byteOffset, headData.byteLength).getInt16(50);
    const { newGlyfData, newLocaData } = rebuildGlyfAndLoca(
        glyfData, locaData, indexToLocFormat, numGlyphs, newNumGlyphs, newHmtxData, plan
    );
    if (!newLocaData) return null;

    const newPostData = rebuildPostTable(postData, plan);
    if (!newPostData) return null;

    const gvarData = getTable('gvar');
    const replace = {
        hhea: newHheaData,
        maxp: newMaxpData,
        hmtx: newHmtxData,
        loca: newLocaData,
        glyf: newGlyfData,
        post: newPostData,
        GSUB: gsubData
    };
    if (gposData) replace.GPOS = gposData;
    if (gvarData) replace.gvar = rebuildGvarTable(gvarData, addedGlyphCount);
    if (newNameTableData) replace.name = newNameTableData;

    return SFNT.rewrite(arrayBuffer, {
        replace,
        strip: STRIPPED_TABLES,
        signature: SFNT_SIGNATURE_TTF
    });
}

function measureAndLog(name, startMark, endMark) {
    try {
        performance.measure(name, startMark, endMark);
        const entries = performance.getEntriesByName(name);
        if (entries.length > 0) {
            console.log(`[Perf] ${name}: ${entries[entries.length - 1].duration.toFixed(2)}ms`);
        }
    } catch (e) {}
}

function coverageIndexOf(coverage, gid) {
    if (!coverage) return -1;
    if (coverage.format === 1 && Array.isArray(coverage.glyphs)) {
        return coverage.glyphs.indexOf(gid);
    }
    if (coverage.format === 2 && Array.isArray(coverage.ranges)) {
        for (const range of coverage.ranges) {
            if (gid >= range.start && gid <= range.end) {
                return range.index + (gid - range.start);
            }
        }
    }
    return -1;
}

function isAlreadyPatched(font, digitGids) {
    if (font.glyphNames && Array.isArray(font.glyphNames.names) && font.glyphNames.names.includes(Rules.GLYPH_CAPTURE)) {
        return true;
    }

    const lookups = font.tables && font.tables.gsub && font.tables.gsub.lookups;
    if (!lookups || digitGids.length === 0) return false;

    const captureMarkers = new Set();
    for (const lookup of lookups) {
        if (lookup.lookupType !== 2 || !Array.isArray(lookup.subtables)) continue;
        for (const sub of lookup.subtables) {
            if (!Array.isArray(sub.sequences)) continue;
            let sharedMarker = null;
            let matchedAll = true;
            for (const gid of digitGids) {
                const covIdx = coverageIndexOf(sub.coverage, gid);
                const seq = covIdx >= 0 ? sub.sequences[covIdx] : null;
                if (!seq || seq.length !== 2 || seq[0] !== gid || seq[1] === gid) {
                    matchedAll = false;
                    break;
                }
                if (sharedMarker === null) sharedMarker = seq[1];
                else if (seq[1] !== sharedMarker) {
                    matchedAll = false;
                    break;
                }
            }
            if (matchedAll && sharedMarker !== null) captureMarkers.add(sharedMarker);
        }
    }

    if (captureMarkers.size === 0) return false;

    for (const lookup of lookups) {
        if (lookup.lookupType !== 8 || !Array.isArray(lookup.subtables)) continue;
        for (const sub of lookup.subtables) {
            for (const markerGid of captureMarkers) {
                if (coverageIndexOf(sub.coverage, markerGid) >= 0) return true;
            }
        }
    }
    return false;
}

function patchFont(arrayBuffer, options = {}) {
    if (!opentype) throw new Error('opentype.js is required');

    const view = new DataView(arrayBuffer);
    if (view.byteLength >= 4 && view.getUint32(0) === WOFF2_SIGNATURE) {
        throw new Error('WOFF2 support requires async processing. Use patchFontAsync instead.');
    }

    performance.mark('patchFont:parse:start');
    const font = opentype.parse(arrayBuffer);
    performance.mark('patchFont:parse:end');
    measureAndLog('patchFont:parse', 'patchFont:parse:start', 'patchFont:parse:end');

    const familyName = getFontName(font.names, 'fontFamily');
    const postScriptName = getFontName(font.names, 'postScriptName');
    const fullName = getFontName(font.names, 'fullName');
    if (isIconFont(familyName) || isIconFont(postScriptName) || isIconFont(fullName)) {
        console.log(`ThousandType: Skipping patching for icon font: ${familyName || postScriptName}`);
        return arrayBuffer;
    }

    const digitGids = [];
    for (let idx = 0; idx <= 9; idx++) {
        const gid = font.charToGlyphIndex(String(idx));
        if (gid !== 0 && !digitGids.includes(gid)) {
            digitGids.push(gid);
        }
    }
    if (digitGids.length === 0) {
        console.log('ThousandType: Skipping font patching because it contains no digit glyphs.');
        return arrayBuffer;
    }

    if (isAlreadyPatched(font, digitGids)) {
        console.log(`ThousandType: Skipping already-patched font: ${familyName || postScriptName}`);
        return arrayBuffer;
    }

    const gsubCtx = OTLayout.readLayoutContext(arrayBuffer, 'GSUB');
    const gposCtx = OTLayout.readLayoutContext(arrayBuffer, 'GPOS');

    const plan = planPatch(font, options);
    addNewGlyphs(font, plan);

    let newNameTableData = null;
    if (options.renameSuffix) {
        renameFontNames(font.names, options.renameSuffix);
        if (font.tables && font.tables.name) {
            font.tables.name = font.names;
        }
        newNameTableData = encodeNameTable(font.names);
    }

    performance.mark('patchFont:tables:start');
    const gsubSpec = Rules.buildGSUBSpec(plan.glyphMap, options);
    const gsubData = OTLayout.patchLayoutTable({
        tableTag: 'GSUB',
        existingTable: font.tables.gsub,
        origLookupListBytes: gsubCtx.origLookupListBytes,
        origLookupBlobs: gsubCtx.blobs,
        newLookups: gsubSpec.newLookups,
        featureAssignments: gsubSpec.featureAssignments,
        writeLookupFn: OTLayout.writeGSUBLookupTable
    });

    let finalGposBytes = gposCtx.tableBuffer;
    if (plan.monospaced && !plan.terminal) {
        const gposSpec = Rules.buildGPOSSpec(plan.glyphMap, plan.visualGapSize, options);
        if (gposSpec) {
            const gposBaseIdx = font.tables.gpos && font.tables.gpos.lookups ? font.tables.gpos.lookups.length : 0;
            if (gposBaseIdx > 0) {
                gposSpec.newLookups[2].subtables[0].posLookupRecords.forEach(r => {
                    r.lookupListIndex += gposBaseIdx;
                });
            }
            finalGposBytes = OTLayout.patchLayoutTable({
                tableTag: 'GPOS',
                existingTable: font.tables.gpos,
                origLookupListBytes: gposCtx.origLookupListBytes,
                origLookupBlobs: gposCtx.blobs,
                newLookups: gposSpec.newLookups,
                featureAssignments: gposSpec.featureAssignments,
                writeLookupFn: OTLayout.writeGPOSLookupTable,
                onFallback: () => {
                    if (gposBaseIdx > 0) {
                        gposSpec.newLookups[2].subtables[0].posLookupRecords.forEach(r => {
                            r.lookupListIndex -= gposBaseIdx;
                        });
                    }
                }
            });
        }
    }
    performance.mark('patchFont:tables:end');
    measureAndLog('patchFont:tables', 'patchFont:tables:start', 'patchFont:tables:end');

    console.log('Attempting patchTTFBinary...');
    performance.mark('patchFont:binaryPatch:start');
    const binaryPatched = patchTTFBinary(arrayBuffer, gsubData, finalGposBytes, plan, newNameTableData);
    performance.mark('patchFont:binaryPatch:end');

    if (binaryPatched) {
        console.log('patchTTFBinary SUCCESS');
        measureAndLog('patchFont:binaryPatch', 'patchFont:binaryPatch:start', 'patchFont:binaryPatch:end');
        return binaryPatched;
    }
    console.log('patchTTFBinary FAILED (returned null)');

    performance.mark('patchFont:fallbackSerial:start');
    let fontBuffer = serializeBaseFont(font);
    const replace = { GSUB: gsubData };
    if (finalGposBytes) replace.GPOS = finalGposBytes;
    fontBuffer = SFNT.rewrite(fontBuffer, { replace });
    performance.mark('patchFont:fallbackSerial:end');
    measureAndLog('patchFont:fallbackSerial', 'patchFont:fallbackSerial:start', 'patchFont:fallbackSerial:end');

    return fontBuffer;
}

async function patchFontAsync(arrayBuffer, options = {}) {
    if (!opentype) throw new Error('opentype.js is required');

    const view = new DataView(arrayBuffer);
    const isWoff2 = view.byteLength >= 4 && view.getUint32(0) === WOFF2_SIGNATURE;
    let workingBuffer = arrayBuffer;

    if (isWoff2) {
        if (!wawoff2) {
            if (typeof globalThis !== 'undefined' && globalThis.wawoff2) {
                wawoff2 = globalThis.wawoff2;
            } else {
                try {
                    wawoff2 = await import('wawoff2');
                } catch (e) {
                    throw new Error('wawoff2 is required to patch WOFF2 fonts');
                }
            }
        }
        performance.mark('patchFontAsync:decompress:start');
        const decompressed = await wawoff2.decompress(new Uint8Array(arrayBuffer));
        performance.mark('patchFontAsync:decompress:end');
        measureAndLog('patchFontAsync:decompress', 'patchFontAsync:decompress:start', 'patchFontAsync:decompress:end');
        workingBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
    }

    performance.mark('patchFontAsync:innerPatch:start');
    const patchedBuffer = patchFont(workingBuffer, options);
    performance.mark('patchFontAsync:innerPatch:end');
    measureAndLog('patchFontAsync:innerPatch', 'patchFontAsync:innerPatch:start', 'patchFontAsync:innerPatch:end');

    if (patchedBuffer === workingBuffer) {
        return arrayBuffer;
    }

    if (isWoff2 && options.recompress === true) {
        performance.mark('patchFontAsync:compress:start');
        const recompressed = await wawoff2.compress(new Uint8Array(patchedBuffer));
        performance.mark('patchFontAsync:compress:end');
        measureAndLog('patchFontAsync:compress', 'patchFontAsync:compress:start', 'patchFontAsync:compress:end');
        return recompressed.buffer.slice(recompressed.byteOffset, recompressed.byteOffset + recompressed.byteLength);
    }

    return patchedBuffer;
}

module.exports = {
    patchFont,
    patchFontAsync,
    writeGSUB: OTLayout.compileGSUB,
    writeGPOS: OTLayout.compileGPOS,
    isFontMonospaced,
    isIconFont
};
