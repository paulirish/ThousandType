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

    function calcChecksum(data) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        let sum = 0;
        const count = Math.floor((bytes.length + 3) / 4);
        for (let i = 0; i < count; i += 1) {
            sum += (bytes[i * 4] << 24) +
                   (bytes[i * 4 + 1] << 16) +
                   (bytes[i * 4 + 2] << 8) +
                   (bytes[i * 4 + 3] || 0);
        }
        return sum >>> 0;
    }

    if (opentype && opentype.Font && !opentype.Font.prototype._originalToTables) {
        opentype.Font.prototype._originalToTables = opentype.Font.prototype.toTables;
        opentype.Font.prototype.toTables = function() {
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
                                        tableRecord.checkSum = calcChecksum(t.encode());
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
                                    const checkSum = calcChecksum(bytes);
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

    function calculateGapSize(font) {
        let zeroWidth = 300;
        try {
            const zeroGlyph = font.charToGlyph('0');
            if (zeroGlyph && zeroGlyph.index !== 0) {
                zeroWidth = zeroGlyph.advanceWidth;
            }
        } catch (e) {
            // ignore
        }
        if (isFontMonospaced(font)) {
            return 0;
        } else {
            return Math.round(zeroWidth / 4);
        }
    }

    function ensureCffGlyphNames(font) {
        if ((!font.glyphNames.names || font.glyphNames.names.length === 0) && font.cffEncoding) {
            font.glyphNames.names = font.cffEncoding.charset.slice();
        }
    }

    function ensureDigitGlyphNames(font) {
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
                    const glyph = font.glyphs.get(glyphIndex);
                    if (glyph) {
                        glyph.name = name;
                    }
                }
            }
        });
    }

    function clonePath(path) {
        const newPath = new opentype.Path();
        if (path && path.commands) {
            newPath.commands = JSON.parse(JSON.stringify(path.commands));
        }
        newPath.fill = path ? path.fill : null;
        newPath.stroke = path ? path.stroke : null;
        return newPath;
    }

    function addNewGlyphs(font, gapSize = 300, options = {}) {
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
            let path = underscoreGlyph.path;
            if (isFontMonospaced(font)) {
                let zeroWidth = 300;
                try {
                    const zeroGlyph = font.charToGlyph('0');
                    if (zeroGlyph && zeroGlyph.index !== 0) {
                        zeroWidth = zeroGlyph.advanceWidth;
                    }
                } catch (e) {}
                const visualGapSize = Math.round(zeroWidth / 3);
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
                name: GLYPH_SEP_UNDERSCORE,
                unicode: undefined,
                advanceWidth: isFontMonospaced(font) ? 0 : underscoreGlyph.advanceWidth,
                path: path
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

        if (options.terminal) {
            let zeroWidth = 300;
            try {
                const zeroGlyph = font.charToGlyph('0');
                if (zeroGlyph && zeroGlyph.index !== 0) {
                    zeroWidth = zeroGlyph.advanceWidth;
                }
            } catch (e) {}
            const visualGapSize = Math.round(zeroWidth / 3);

            const shiftsList = [
                { name: 'lf_1_4', dx: -Math.round(visualGapSize / 4) },
                { name: 'lf_1_2', dx: -Math.round(visualGapSize / 2) },
                { name: 'lf_3_4', dx: -Math.round(visualGapSize * 3 / 4) },
                { name: 'lf_1_1', dx: -visualGapSize },
                { name: 'rt_1_1', dx: visualGapSize },
                { name: 'rt_2_3', dx: Math.round(visualGapSize * 2 / 3) },
                { name: 'rt_1_3', dx: Math.round(visualGapSize / 3) },
                { name: 'rt_1_2', dx: Math.round(visualGapSize / 2) }
            ];
            const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
            
            digits.forEach(digitName => {
                let origGlyph = null;
                try {
                    origGlyph = font.charToGlyph(digitName === 'zero' ? '0' : digitName === 'one' ? '1' : digitName === 'two' ? '2' : digitName === 'three' ? '3' : digitName === 'four' ? '4' : digitName === 'five' ? '5' : digitName === 'six' ? '6' : digitName === 'seven' ? '7' : digitName === 'eight' ? '8' : '9');
                } catch(e) {}
                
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
                    });
                }
            });
        }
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
            underscore: FEATURE_CALT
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

        const sharedSubstitutions = {};
        digitGlyphs.forEach(name => {
             sharedSubstitutions[name] = [name, GLYPH_CAPTURE];
        });
        const lookup1 = buildGSUBLookup(2, { substitutions: sharedSubstitutions }, glyphMap);

        const makeLookup2Rule = (targetSep) => ({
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
                [GLYPH_CAPTURE]: targetSep
            }
        });
        const lookup2 = buildGSUBLookup(8, makeLookup2Rule(GLYPH_SEP), glyphMap);
        const lookup2_underscore = buildGSUBLookup(8, makeLookup2Rule(GLYPH_SEP_UNDERSCORE), glyphMap);

        const lookup3 = buildGSUBLookup(4, { substitutions: sharedSubstitutions }, glyphMap);

        const l1Index = lookups.length;
        lookups.push(lookup1);
        const l2Index = lookups.length;
        lookups.push(lookup2);
        const l2UnderIndex = lookups.length;
        lookups.push(lookup2_underscore);
        const l3Index = lookups.length;
        lookups.push(lookup3);
        const pinchLookupIndexes = [];
        if (options.terminal) {
            const sepNames = [GLYPH_SEP, GLYPH_SEP_UNDERSCORE];

            const makeShiftSubstitutions = (shiftSuffix) => {
                const substitutions = {};
                digitGlyphs.forEach(digitName => {
                    const baseDigit = digitName.split('.')[0];
                    const shiftedName = `${digitName}.${shiftSuffix}`;
                    if (glyphMap[shiftedName] !== undefined) {
                        substitutions[digitName] = shiftedName;
                    } else {
                        const baseShiftedName = `${baseDigit}.${shiftSuffix}`;
                        if (glyphMap[baseShiftedName] !== undefined) {
                            substitutions[digitName] = baseShiftedName;
                        }
                    }
                });
                return substitutions;
            };

            const pinch_right_3 = buildGSUBLookup(8, {
                backtrack: [sepNames, digitGlyphs, digitGlyphs],
                coverage: digitGlyphs,
                lookahead: [],
                substitutions: makeShiftSubstitutions('rt_1_3')
            }, glyphMap);

            const pinch_right_2 = buildGSUBLookup(8, [
                {
                    backtrack: [sepNames, digitGlyphs],
                    coverage: digitGlyphs,
                    lookahead: [digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.rt_1_3`] !== undefined ? `${d}.rt_1_3` : `${base}.rt_1_3`;
                    }).filter(name => glyphMap[name] !== undefined)],
                    substitutions: makeShiftSubstitutions('rt_2_3')
                },
                {
                    backtrack: [sepNames, digitGlyphs],
                    coverage: digitGlyphs,
                    lookahead: [],
                    substitutions: makeShiftSubstitutions('rt_1_2')
                }
            ], glyphMap);

            const pinch_right_1 = buildGSUBLookup(8, {
                backtrack: [sepNames],
                coverage: digitGlyphs,
                lookahead: [],
                substitutions: makeShiftSubstitutions('rt_1_1')
            }, glyphMap);

            const L1 = buildGSUBLookup(8, {
                backtrack: [],
                coverage: digitGlyphs,
                lookahead: [sepNames],
                substitutions: makeShiftSubstitutions('lf_1_1')
            }, glyphMap);

            const L2 = buildGSUBLookup(8, [
                {
                    backtrack: [digitGlyphs, digitGlyphs],
                    coverage: digitGlyphs,
                    lookahead: [digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                    }).filter(name => glyphMap[name] !== undefined), sepNames],
                    substitutions: makeShiftSubstitutions('lf_3_4')
                },
                {
                    backtrack: [digitGlyphs],
                    coverage: digitGlyphs,
                    lookahead: [digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                    }).filter(name => glyphMap[name] !== undefined), sepNames],
                    substitutions: makeShiftSubstitutions('lf_1_2')
                },
                {
                    backtrack: [],
                    coverage: digitGlyphs,
                    lookahead: [digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                    }).filter(name => glyphMap[name] !== undefined), sepNames],
                    substitutions: makeShiftSubstitutions('lf_1_2')
                }
            ], glyphMap);

            const L3 = buildGSUBLookup(8, [
                {
                    backtrack: [digitGlyphs],
                    coverage: digitGlyphs,
                    lookahead: [
                        digitGlyphs.map(d => {
                            const base = d.split('.')[0];
                            return glyphMap[`${d}.lf_3_4`] !== undefined ? `${d}.lf_3_4` : `${base}.lf_3_4`;
                        }).filter(name => glyphMap[name] !== undefined),
                        digitGlyphs.map(d => {
                            const base = d.split('.')[0];
                            return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                        }).filter(name => glyphMap[name] !== undefined),
                        sepNames
                    ],
                    substitutions: makeShiftSubstitutions('lf_1_2')
                },
                {
                    backtrack: [],
                    coverage: digitGlyphs,
                    lookahead: [
                        digitGlyphs.map(d => {
                            const base = d.split('.')[0];
                            return glyphMap[`${d}.lf_1_2`] !== undefined ? `${d}.lf_1_2` : `${base}.lf_1_2`;
                        }).filter(name => glyphMap[name] !== undefined),
                        digitGlyphs.map(d => {
                            const base = d.split('.')[0];
                            return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                        }).filter(name => glyphMap[name] !== undefined),
                        sepNames
                    ],
                    substitutions: makeShiftSubstitutions('lf_1_4')
                }
            ], glyphMap);

            const L4 = buildGSUBLookup(8, {
                backtrack: [],
                coverage: digitGlyphs,
                lookahead: [
                    digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_1_2`] !== undefined ? `${d}.lf_1_2` : `${base}.lf_1_2`;
                    }).filter(name => glyphMap[name] !== undefined),
                    digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_3_4`] !== undefined ? `${d}.lf_3_4` : `${base}.lf_3_4`;
                    }).filter(name => glyphMap[name] !== undefined),
                    digitGlyphs.map(d => {
                        const base = d.split('.')[0];
                        return glyphMap[`${d}.lf_1_1`] !== undefined ? `${d}.lf_1_1` : `${base}.lf_1_1`;
                    }).filter(name => glyphMap[name] !== undefined),
                    sepNames
                ],
                substitutions: makeShiftSubstitutions('lf_1_4')
            }, glyphMap);

            const r3Idx = lookups.length; lookups.push(pinch_right_3);
            const r2Idx = lookups.length; lookups.push(pinch_right_2);
            const r1Idx = lookups.length; lookups.push(pinch_right_1);
            const l1Idx_pinch = lookups.length; lookups.push(L1);
            const l2Idx_pinch = lookups.length; lookups.push(L2);
            const l3Idx_pinch = lookups.length; lookups.push(L3);
            const l4Idx_pinch = lookups.length; lookups.push(L4);

            pinchLookupIndexes.push(r3Idx, r2Idx, r1Idx, l1Idx_pinch, l2Idx_pinch, l3Idx_pinch, l4Idx_pinch);
        }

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
            addLookupsToFeature(featuresConfig.space, [l1Index, l2Index, l3Index, ...pinchLookupIndexes]);
        }

        if (featuresConfig.underscore) {
            addLookupsToFeature(featuresConfig.underscore, [l1Index, l2UnderIndex, l3Index, ...pinchLookupIndexes]);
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
            return writeGPOSTable(scripts, features, lookups);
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

    function patchTTFBinary(arrayBuffer, font, gsubData, gposData, gapSize = 300, options = {}, glyphMap = {}) {
        const view = new DataView(arrayBuffer);
        if (view.byteLength < 12) return null;
        const signature = view.getUint32(0);
        if (signature !== 0x00010000) {
            return null; // Fallback to existing path
        }

        const numTables = view.getUint16(4);
        const originalTables = [];
        const tableMap = {};
        for (let i = 0; i < numTables; i++) {
            const offset = 12 + i * 16;
            const tag = readTag(view, offset);
            const checksum = view.getUint32(offset + 4);
            const tableOffset = view.getUint32(offset + 8);
            const length = view.getUint32(offset + 12);
            const tableEntry = { tag, checksum, offset: tableOffset, length };
            originalTables.push(tableEntry);
            tableMap[tag] = tableEntry;
        }

        const getTable = (tag) => {
            const t = tableMap[tag];
            if (!t) return null;
            return new Uint8Array(arrayBuffer, t.offset, t.length);
        };

        const headData = getTable('head');
        const maxpData = getTable('maxp');
        const hmtxData = getTable('hmtx');
        const hheaData = getTable('hhea');
        const locaData = getTable('loca');
        const glyfData = getTable('glyf');
        const postData = getTable('post');

        if (!headData || !maxpData || !hmtxData || !hheaData || !locaData || !glyfData || !postData) {
            return null; // Missing critical tables
        }

        // 1. Rebuild maxp
        const maxpView = new DataView(maxpData.buffer, maxpData.byteOffset, maxpData.byteLength);
        const numGlyphs = maxpView.getUint16(4);

        let zeroWidth = 300;
        try {
            const zeroGlyph = font.charToGlyph('0');
            if (zeroGlyph && zeroGlyph.index !== 0) {
                zeroWidth = zeroGlyph.advanceWidth;
            }
        } catch (e) {}
        const visualGapSize = Math.round(zeroWidth / 3);

        const shiftsList = [
            { name: 'lf_1_4', dx: -Math.round(visualGapSize / 4) },
            { name: 'lf_1_2', dx: -Math.round(visualGapSize / 2) },
            { name: 'lf_3_4', dx: -Math.round(visualGapSize * 3 / 4) },
            { name: 'lf_1_1', dx: -visualGapSize },
            { name: 'rt_1_1', dx: visualGapSize },
            { name: 'rt_2_3', dx: Math.round(visualGapSize * 2 / 3) },
            { name: 'rt_1_3', dx: Math.round(visualGapSize / 3) },
            { name: 'rt_1_2', dx: Math.round(visualGapSize / 2) }
        ];
        const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

        let numShiftGlyphs = 0;
        if (options.terminal) {
            digits.forEach(digitName => {
                if (glyphMap[digitName] !== undefined) {
                    numShiftGlyphs += shiftsList.length;
                }
            });
        }

        const newNumGlyphs = numGlyphs + 3 + numShiftGlyphs;
        const newMaxpData = new Uint8Array(maxpData);
        const newMaxpView = new DataView(newMaxpData.buffer, newMaxpData.byteOffset, newMaxpData.byteLength);
        newMaxpView.setUint16(4, newNumGlyphs);

        // 2. Rebuild hmtx & hhea
        const hheaView = new DataView(hheaData.buffer, hheaData.byteOffset, hheaData.byteLength);
        const numberOfHMetrics = hheaView.getUint16(34);

        const newHmtxData = new Uint8Array(newNumGlyphs * 4);
        const newHmtxView = new DataView(newHmtxData.buffer, newHmtxData.byteOffset, newHmtxData.byteLength);
        const hmtxView = new DataView(hmtxData.buffer, hmtxData.byteOffset, hmtxData.byteLength);
        let hmtxOffset = 0;
        let lastWidth = 0;
        for (let i = 0; i < numberOfHMetrics; i++) {
            const width = hmtxView.getUint16(hmtxOffset);
            const lsb = hmtxView.getInt16(hmtxOffset + 2);
            newHmtxView.setUint16(i * 4, width);
            newHmtxView.setInt16(i * 4 + 2, lsb);
            lastWidth = width;
            hmtxOffset += 4;
        }
        for (let i = numberOfHMetrics; i < numGlyphs; i++) {
            const lsb = hmtxView.getInt16(hmtxOffset);
            newHmtxView.setUint16(i * 4, lastWidth);
            newHmtxView.setInt16(i * 4 + 2, lsb);
            hmtxOffset += 2;
        }

        // Add 3 new metrics
        // Glyph 1 (thsp.capture3): width 0, lsb 0
        newHmtxView.setUint16(numGlyphs * 4, 0);
        newHmtxView.setInt16(numGlyphs * 4 + 2, 0);

        // Glyph 2 (thsp.sep3): width gapSize, lsb 0
        newHmtxView.setUint16((numGlyphs + 1) * 4, gapSize);
        newHmtxView.setInt16((numGlyphs + 1) * 4 + 2, 0);

        // Glyph 3 (thsp.sep3_underscore): width of '_', lsb of '_'
        const underscoreIndex = font.charToGlyphIndex('_');
        let underscoreWidth = gapSize;
        let underscoreLsb = 0;
        if (underscoreIndex !== 0 && underscoreIndex < numGlyphs) {
            underscoreWidth = isFontMonospaced(font) ? gapSize : newHmtxView.getUint16(underscoreIndex * 4);
            underscoreLsb = newHmtxView.getInt16(underscoreIndex * 4 + 2);
        }
        newHmtxView.setUint16((numGlyphs + 2) * 4, underscoreWidth);
        newHmtxView.setInt16((numGlyphs + 2) * 4 + 2, underscoreLsb);

        const getOriginalMetrics = (glyphIndex) => {
            const width = newHmtxView.getUint16(glyphIndex * 4);
            const lsb = newHmtxView.getInt16(glyphIndex * 4 + 2);
            return { width, lsb };
        };

        let currentGlyphIndex = numGlyphs + 3;
        if (options.terminal) {
            digits.forEach(digitName => {
                const origIndex = glyphMap[digitName];
                if (origIndex !== undefined && origIndex < numGlyphs) {
                    const origMetrics = getOriginalMetrics(origIndex);
                    shiftsList.forEach(shift => {
                        const newLsb = origMetrics.lsb + shift.dx;
                        newHmtxView.setUint16(currentGlyphIndex * 4, origMetrics.width);
                        newHmtxView.setInt16(currentGlyphIndex * 4 + 2, newLsb);
                        currentGlyphIndex++;
                    });
                }
            });
        }

        const newHheaData = new Uint8Array(hheaData);
        const newHheaView = new DataView(newHheaData.buffer, newHheaData.byteOffset, newHheaData.byteLength);
        newHheaView.setUint16(34, newNumGlyphs);

        // 3. Rebuild glyf & loca
        const headView = new DataView(headData.buffer, headData.byteOffset, headData.byteLength);
        const indexToLocFormat = headView.getInt16(50);
        const locaView = new DataView(locaData.buffer, locaData.byteOffset, locaData.byteLength);

        let underscoreGlyfData = new Uint8Array(0);
        if (underscoreIndex !== 0 && underscoreIndex < numGlyphs) {
            let start, end;
            if (indexToLocFormat === 0) {
                start = locaView.getUint16(underscoreIndex * 2) * 2;
                end = locaView.getUint16((underscoreIndex + 1) * 2) * 2;
            } else {
                start = locaView.getUint32(underscoreIndex * 4);
                end = locaView.getUint32((underscoreIndex + 1) * 4);
            }
            const size = end - start;
            if (size > 0) {
                underscoreGlyfData = new Uint8Array(glyfData.buffer, glyfData.byteOffset + start, size);
            }
        }

        let pad = 0;
        if (underscoreGlyfData.length % 2 !== 0) {
            pad = 1;
        }

        const isMonospacedAndNotTerminal = isFontMonospaced(font) && !options.terminal;
        let origUnderscoreWidth = 0;
        let scaleX = 1.0;
        let dx = 0;
        if (isMonospacedAndNotTerminal && underscoreIndex !== 0 && underscoreIndex < numGlyphs) {
            origUnderscoreWidth = newHmtxView.getUint16(underscoreIndex * 4);
            scaleX = origUnderscoreWidth > 0 ? (visualGapSize / origUnderscoreWidth) * 2 : 1.0;
            dx = -Math.round(visualGapSize / 2);
        }

        let finalUnderscoreSize;
        if (isMonospacedAndNotTerminal) {
            finalUnderscoreSize = 22;
        } else {
            finalUnderscoreSize = underscoreGlyfData.length + pad;
        }

        const getGlyphHeader = (glyphIndex) => {
            let start, end;
            if (indexToLocFormat === 0) {
                start = locaView.getUint16(glyphIndex * 2) * 2;
                end = locaView.getUint16((glyphIndex + 1) * 2) * 2;
            } else {
                start = locaView.getUint32(glyphIndex * 4);
                end = locaView.getUint32((glyphIndex + 1) * 4);
            }
            if (start === end) {
                return null; // Empty glyph
            }
            const glyfView = new DataView(glyfData.buffer, glyfData.byteOffset + start, end - start);
            const numberOfContours = glyfView.getInt16(0);
            const xMin = glyfView.getInt16(2);
            const yMin = glyfView.getInt16(4);
            const xMax = glyfView.getInt16(6);
            const yMax = glyfView.getInt16(8);
            return { numberOfContours, xMin, yMin, xMax, yMax };
        };

        const shiftGlyphsSize = numShiftGlyphs * 18;
        const newGlyfData = new Uint8Array(glyfData.length + finalUnderscoreSize + shiftGlyphsSize);
        newGlyfData.set(glyfData, 0);

        const newGlyfView = new DataView(newGlyfData.buffer, newGlyfData.byteOffset, newGlyfData.byteLength);
        if (isMonospacedAndNotTerminal) {
            const origHeader = getGlyphHeader(underscoreIndex) || {xMin: 0, yMin: 0, xMax: 0, yMax: 0};
            const xMin = Math.round(origHeader.xMin * scaleX) + dx;
            const yMin = origHeader.yMin;
            const xMax = Math.round(origHeader.xMax * scaleX) + dx;
            const yMax = origHeader.yMax;

            const offset = glyfData.length;
            newGlyfView.setInt16(offset, -1); // numberOfContours
            newGlyfView.setInt16(offset + 2, xMin);
            newGlyfView.setInt16(offset + 4, yMin);
            newGlyfView.setInt16(offset + 6, xMax);
            newGlyfView.setInt16(offset + 8, yMax);
            newGlyfView.setUint16(offset + 10, 0x0043); // flags
            newGlyfView.setUint16(offset + 12, underscoreIndex);
            newGlyfView.setInt16(offset + 14, dx); // argument1
            newGlyfView.setInt16(offset + 16, 0); // argument2
            newGlyfView.setInt16(offset + 18, Math.round(scaleX * 16384)); // scaleX
            newGlyfView.setInt16(offset + 20, 0x4000); // scaleY
        } else {
            newGlyfData.set(underscoreGlyfData, glyfData.length);
            if (pad > 0) {
                newGlyfData[glyfData.length + underscoreGlyfData.length] = 0;
            }
        }

        let glyfWriteOffset = glyfData.length + finalUnderscoreSize;
        
        const shiftOffsets = [];
        let glyfCurrentOffset = glyfWriteOffset;

        if (options.terminal) {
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
        }

        let newLocaData;
        const totalLocaEntries = newNumGlyphs + 1;
        if (indexToLocFormat === 0) {
            newLocaData = new Uint8Array(totalLocaEntries * 2);
            newLocaData.set(locaData);
            const newLocaView = new DataView(newLocaData.buffer, newLocaData.byteOffset, newLocaData.byteLength);
            newLocaView.setUint16((numGlyphs + 1) * 2, glyfData.length / 2);
            newLocaView.setUint16((numGlyphs + 2) * 2, glyfData.length / 2);
            newLocaView.setUint16((numGlyphs + 3) * 2, (glyfData.length + finalUnderscoreSize) / 2);
            
            if (options.terminal) {
                shiftOffsets.forEach((offset, idx) => {
                    newLocaView.setUint16((numGlyphs + 3 + idx) * 2, offset / 2);
                });
                newLocaView.setUint16(newNumGlyphs * 2, glyfCurrentOffset / 2);
            } else {
                newLocaView.setUint16(newNumGlyphs * 2, (glyfData.length + finalUnderscoreSize) / 2);
            }
        } else if (indexToLocFormat === 1) {
            newLocaData = new Uint8Array(totalLocaEntries * 4);
            newLocaData.set(locaData);
            const newLocaView = new DataView(newLocaData.buffer, newLocaData.byteOffset, newLocaData.byteLength);
            newLocaView.setUint32((numGlyphs + 1) * 4, glyfData.length);
            newLocaView.setUint32((numGlyphs + 2) * 4, glyfData.length);
            newLocaView.setUint32((numGlyphs + 3) * 4, glyfData.length + finalUnderscoreSize);
            
            if (options.terminal) {
                shiftOffsets.forEach((offset, idx) => {
                    newLocaView.setUint32((numGlyphs + 3 + idx) * 4, offset);
                });
                newLocaView.setUint32(newNumGlyphs * 4, glyfCurrentOffset);
            } else {
                newLocaView.setUint32(newNumGlyphs * 4, glyfData.length + finalUnderscoreSize);
            }
        } else {
            return null;
        }

        // 4. Rebuild post
        const postView = new DataView(postData.buffer, postData.byteOffset, postData.byteLength);
        const postVersion = postView.getUint32(0);
        let newPostData;
        if (postVersion === 0x00020000) {
            const numberOfGlyphs = postView.getUint16(32);
            let postOffset = 34 + numberOfGlyphs * 2;
            let customNamesCount = 0;
            while (postOffset < postData.length) {
                const len = postData[postOffset];
                customNamesCount++;
                postOffset += 1 + len;
            }

            const newNumberOfGlyphs = numberOfGlyphs + 3 + numShiftGlyphs;
            const newNames = [GLYPH_CAPTURE, GLYPH_SEP, GLYPH_SEP_UNDERSCORE];
            if (options.terminal) {
                digits.forEach(digitName => {
                    if (glyphMap[digitName] !== undefined) {
                        shiftsList.forEach(shift => {
                            newNames.push(`${digitName}.${shift.name}`);
                        });
                    }
                });
            }
            const nextCustomIndex = 258 + customNamesCount;

            let newSize = postData.length + (3 + numShiftGlyphs) * 2;
            newNames.forEach(name => {
                newSize += 1 + name.length;
            });

            newPostData = new Uint8Array(newSize);
            const newPostView = new DataView(newPostData.buffer, newPostData.byteOffset, newPostData.byteLength);
            newPostData.set(postData.subarray(0, 32), 0);
            newPostView.setUint16(32, newNumberOfGlyphs);
            
            newPostData.set(postData.subarray(34, 34 + numberOfGlyphs * 2), 34);
            
            for (let i = 0; i < 3 + numShiftGlyphs; i++) {
                newPostView.setUint16(34 + numberOfGlyphs * 2 + i * 2, nextCustomIndex + i);
            }

            const oldNamesStart = 34 + numberOfGlyphs * 2;
            const oldNamesLength = postData.length - oldNamesStart;
            const newNamesStart = 34 + newNumberOfGlyphs * 2;
            newPostData.set(postData.subarray(oldNamesStart, postData.length), newNamesStart);

            let writeOffset = newNamesStart + oldNamesLength;
            newNames.forEach(name => {
                newPostData[writeOffset] = name.length;
                for (let i = 0; i < name.length; i++) {
                    newPostData[writeOffset + 1 + i] = name.charCodeAt(i);
                }
                writeOffset += 1 + name.length;
            });
        } else {
            newPostData = new Uint8Array(postData);
        }

        // Clear checkSumAdjustment in head
        const newHeadData = new Uint8Array(headData);
        const newHeadView = new DataView(newHeadData.buffer, newHeadData.byteOffset, newHeadData.byteLength);
        newHeadView.setUint32(8, 0);

        // Assemble
        const tags = [];
        let hasGsub = false;
        let hasGpos = false;
        for (let i = 0; i < originalTables.length; i++) {
            const tag = originalTables[i].tag;
            tags.push(tag);
            if (tag === 'GSUB') {
                hasGsub = true;
            }
            if (tag === 'GPOS') {
                hasGpos = true;
            }
        }
        if (!hasGsub) {
            tags.push('GSUB');
        }
        if (gposData && !hasGpos) {
            tags.push('GPOS');
        }
        tags.sort();

        const getFinalTableData = (tag) => {
            switch (tag) {
                case 'hhea': return newHheaData;
                case 'maxp': return newMaxpData;
                case 'hmtx': return newHmtxData;
                case 'loca': return newLocaData;
                case 'glyf': return newGlyfData;
                case 'post': return newPostData;
                case 'GSUB': return gsubData;
                case 'GPOS': return gposData || getTable('GPOS');
                case 'head': return newHeadData;
                default: {
                    const entry = tableMap[tag];
                    return new Uint8Array(arrayBuffer, entry.offset, entry.length);
                }
            }
        };

        const newNumTables = tags.length;
        let currentOffset = 12 + newNumTables * 16;
        const tableRecords = new Array(newNumTables);
        for (let i = 0; i < newNumTables; i++) {
            const tag = tags[i];
            const data = getFinalTableData(tag);
            const length = data.length;
            const padding = (4 - (length % 4)) % 4;
            tableRecords[i] = {
                tag: tag,
                data: data,
                offset: currentOffset,
                length: length
            };
            currentOffset += length + padding;
        }

        const totalSize = currentOffset;
        const newBuffer = new ArrayBuffer(totalSize);
        const newBytes = new Uint8Array(newBuffer);
        const newView = new DataView(newBuffer);

        newView.setUint32(0, 0x00010000);
        newView.setUint16(4, newNumTables);
        const entrySelector = Math.floor(Math.log2(newNumTables));
        const searchRange = Math.pow(2, entrySelector) * 16;
        const rangeShift = newNumTables * 16 - searchRange;
        newView.setUint16(6, searchRange);
        newView.setUint16(8, entrySelector);
        newView.setUint16(10, rangeShift);

        for (let i = 0; i < newNumTables; i++) {
            const r = tableRecords[i];
            const dirOffset = 12 + i * 16;
            writeTag(newView, dirOffset, r.tag);
            const checksum = calcChecksum(r.data);
            newView.setUint32(dirOffset + 4, checksum);
            newView.setUint32(dirOffset + 8, r.offset);
            newView.setUint32(dirOffset + 12, r.length);
            newBytes.set(r.data, r.offset);
        }

        const fileChecksum = calcChecksum(newBytes);
        const adjustment = (0xB1B0AFBA - fileChecksum) >>> 0;

        let headOffset = 0;
        for (let i = 0; i < newNumTables; i++) {
            if (tableRecords[i].tag === 'head') {
                headOffset = tableRecords[i].offset;
                break;
            }
        }
        if (headOffset > 0) {
            newView.setUint32(headOffset + 8, adjustment);
        }

        return newBuffer;
    }

    function patchFont(arrayBuffer, options = {}) {
        if (!opentype) throw new Error("opentype.js is required");

        if (options.terminal) {
            options = { ...options, monospace: true };
        }

        const view = new DataView(arrayBuffer);
        if (view.byteLength >= 4) {
            if (view.getUint32(0) === 0x774F4632) {
                throw new Error("WOFF2 support requires async processing. Use patchFontAsync instead.");
            }
        }

        const font = opentype.parse(arrayBuffer);

        const gposBytes = getTableData(arrayBuffer, 'GPOS');
        const gsubBuffer = getTableData(arrayBuffer, 'GSUB');
        const originalGSUBLookupBlobs = getLookupBlobs(gsubBuffer);
        const originalGPOSLookupBlobs = getLookupBlobs(gposBytes);

        ensureDigitGlyphNames(font);
        const gapSize = calculateGapSize(font);
        ensureCffGlyphNames(font);
        addNewGlyphs(font, gapSize, options);

        const glyphMap = {};
        for (let i = 0; i < font.glyphs.length; i++) {
            const glyph = font.glyphs.get(i);
            if (glyph.name) {
                glyphMap[glyph.name] = i;
            }
        }

        const gsubData = buildDigitGroupingGSUBTable(font, glyphMap, originalGSUBLookupBlobs, options);

        let finalGposBytes = gposBytes;
        if (isFontMonospaced(font) && !options.terminal) {
            let zeroWidth = 300;
            try {
                const zeroGlyph = font.charToGlyph('0');
                if (zeroGlyph && zeroGlyph.index !== 0) {
                    zeroWidth = zeroGlyph.advanceWidth;
                }
            } catch (e) {}
            const visualGapSize = Math.round(zeroWidth / 3);
            finalGposBytes = buildDigitGroupingGPOSTable(font, glyphMap, originalGPOSLookupBlobs, visualGapSize, options);
        }

        // Try binary patching first (only for TrueType)
        console.log('Attempting patchTTFBinary...');
        const binaryPatched = patchTTFBinary(arrayBuffer, font, gsubData, finalGposBytes, gapSize, options, glyphMap);
        if (binaryPatched) {
            console.log('patchTTFBinary SUCCESS');
            return binaryPatched;
        }
        console.log('patchTTFBinary FAILED (returned null)');

        let fontBuffer = serializeBaseFont(font);

        fontBuffer = injectTable(fontBuffer, 'GSUB', gsubData);
        if (finalGposBytes) {
            fontBuffer = injectTable(fontBuffer, 'GPOS', finalGposBytes);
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

    function getTableData(buffer, tag) {
        const view = new DataView(buffer);
        if (view.byteLength < 12) return null;
        const tagVal = (tag.charCodeAt(0) << 24) |
                       (tag.charCodeAt(1) << 16) |
                       (tag.charCodeAt(2) << 8) |
                       tag.charCodeAt(3);
        const numTables = view.getUint16(4);
        for (let i = 0; i < numTables; i++) {
            const offset = 12 + i * 16;
            const tableVal = view.getUint32(offset);
            if (tableVal === tagVal) {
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

    function writeLangSys(writer, langSys) {
        writer.addUShort(0);
        writer.addUShort(langSys.requiredFeatureIndex !== undefined ? langSys.requiredFeatureIndex : (langSys.reqFeatureIndex !== undefined ? langSys.reqFeatureIndex : 0xffff));
        writer.addUShort(langSys.featureIndexes.length);
        langSys.featureIndexes.forEach(idx => writer.addUShort(idx));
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
        const signatureVal = (view.byteLength >= 4) ? view.getUint32(0) : 0;
        let workingBuffer = arrayBuffer;
        let isWoff2 = (signatureVal === 0x774F4632);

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

    function buildGSUBLookupType8(rules, glyphMap) {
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

    function buildGSUBLookup(lookupType, rules, glyphMap) {
        const builder = GSUB_AST_BUILDERS[lookupType];
        if (!builder) {
            throw new Error("Lookup type " + lookupType + " not implemented yet");
        }
        return builder(rules, glyphMap);
    }

    function writeGSUBLookupList(writer, lookups) {
        const start = writer.getPointer();
        const writeLookups = writeOffsetList(writer, start, lookups, writeGSUBLookupTable);
        writeLookups();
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
        const writeSubtables = writeOffsetList(writer, start, lookup.subtables, GSUB_WRITERS[lookup.lookupType]);
        writeSubtables();
    }

    function writeGSUBLookupType1(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(subtable.substFormat);
        const writeCoverageTable = writeSingleOffset(writer, start, (w) => writeCoverage(w, subtable.coverage));
        if (subtable.substFormat === 1) {
            writer.addUShort(subtable.deltaGlyphId);
        } else if (subtable.substFormat === 2) {
            writer.addUShort(subtable.substitute.length);
            subtable.substitute.forEach(id => writer.addUShort(id));
        } else {
            throw new Error("Unsupported GSUB Lookup Type 1 Subtable Format " + subtable.substFormat);
        }
        writeCoverageTable();
    }

    function writeGSUBLookupType2(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const writeCoverageTable = writeSingleOffset(writer, start, (w) => writeCoverage(w, subtable.coverage));
        const writeSequences = writeOffsetList(writer, start, subtable.sequences, (w, seq) => {
            w.addUShort(seq.length);
            seq.forEach(id => w.addUShort(id));
        });
        
        writeCoverageTable();
        writeSequences();
    }

    function writeGSUBLookupType4(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const writeCoverageTable = writeSingleOffset(writer, start, (w) => writeCoverage(w, subtable.coverage));
        const writeLigatureSets = writeOffsetList(writer, start, subtable.ligatureSets, writeGSUBDoubleOffsetLigatureSet);
        
        writeLigatureSets();
        writeCoverageTable();
    }

    function writeGSUBDoubleOffsetLigatureSet(writer, ligSet) {
        const setStart = writer.getPointer();
        const writeLigs = writeOffsetList(writer, setStart, ligSet, (w, lig) => {
            w.addUShort(lig.ligGlyph);
            w.addUShort(lig.components.length + 1);
            lig.components.forEach(id => w.addUShort(id));
        });
        writeLigs();
    }

    function writeGSUBLookupType8(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);
        
        const writeCoverageTable = writeSingleOffset(writer, start, (w) => writeCoverage(w, subtable.coverage));
        const writeBacktrack = writeOffsetList(writer, start, subtable.backtrackCoverages, writeCoverage);
        const writeLookahead = writeOffsetList(writer, start, subtable.lookaheadCoverages, writeCoverage);
        
        writer.addUShort(subtable.substitutes.length);
        subtable.substitutes.forEach(id => writer.addUShort(id));
        
        writeCoverageTable();
        writeBacktrack();
        writeLookahead();
    }

    function writeGPOSLookupList(writer, lookups) {
        const start = writer.getPointer();
        const writeLookups = writeOffsetList(writer, start, lookups, writeGPOSLookupTable);
        writeLookups();
    }

    function writeGPOSLookupTable(writer, lookup) {
        if (lookup.rawBytes) {
            writer.addBytes(lookup.rawBytes);
            return;
        }
        const start = writer.getPointer();
        writer.addUShort(lookup.lookupType);
        writer.addUShort(lookup.lookupFlag);
        const writeSubtables = writeOffsetList(writer, start, lookup.subtables, GPOS_WRITERS[lookup.lookupType]);
        writeSubtables();
    }

    const GPOS_WRITERS = {
        1: writeGPOSLookupType1,
        8: writeGPOSLookupType8
    };

    function writeGPOSLookupType1(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(subtable.posFormat);
        const writeCoverageTable = writeSingleOffset(writer, start, (w) => writeCoverage(w, subtable.coverage));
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
        
        const writeBacktrack = writeOffsetList(writer, start, subtable.backtrackCoverages, writeCoverage);
        const writeInput = writeOffsetList(writer, start, subtable.inputCoverages, writeCoverage);
        const writeLookahead = writeOffsetList(writer, start, subtable.lookaheadCoverages, writeCoverage);
        
        writer.addUShort(subtable.posLookupRecords.length);
        subtable.posLookupRecords.forEach(r => {
            writer.addUShort(r.sequenceIndex);
            writer.addUShort(r.lookupListIndex);
        });
        
        writeBacktrack();
        writeInput();
        writeLookahead();
    }


    function writeGPOSTable(scripts, features, lookups) {
        const writer = new BinaryWriter();
        writer.addULong(0x00010000); // Version 1.0
        
        const writeScripts = writeSingleOffset(writer, 0, (w) => writeScriptList(w, scripts));
        const writeFeatures = writeSingleOffset(writer, 0, (w) => writeFeatureList(w, features));
        const writeLookups = writeSingleOffset(writer, 0, (w) => writeGPOSLookupList(w, lookups));
        
        writeScripts();
        writeFeatures();
        writeLookups();
        
        return writer.getData();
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

    function writeGSUBTable(scripts, features, lookups) {
        const writer = new BinaryWriter();
        writer.addULong(0x00010000); // Version 1.0
        
        const writeScripts = writeSingleOffset(writer, 0, (w) => writeScriptList(w, scripts));
        const writeFeatures = writeSingleOffset(writer, 0, (w) => writeFeatureList(w, features));
        const writeLookups = writeSingleOffset(writer, 0, (w) => writeGSUBLookupList(w, lookups));
        
        writeScripts();
        writeFeatures();
        writeLookups();
        
        return writer.getData();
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
        
        const lookupTable = buildGSUBLookup(lookupType, rules, glyphMap);
        return writeGSUBTable(scripts, features, [lookupTable]);
    }

    return {
        patchFont: patchFont,
        patchFontAsync: patchFontAsync,
        writeGSUB: writeGSUB,
        writeGPOS: writeGPOS,
        isFontMonospaced: isFontMonospaced
    };

}));
