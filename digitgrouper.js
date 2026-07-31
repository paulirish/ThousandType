(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        // AMD
        define(['opentype.js', './writer-utils.js', './monospace.js'], factory);
    } else if (typeof module === 'object' && module.exports) {
        // CommonJS
        module.exports = factory(require('opentype.js'), require('./writer-utils.js'), require('./monospace.js'));
    } else {
        // Browser globals
        root.DigitGrouper = factory(root.opentype, root.WriterUtils, root.Monospace);
    }
}(typeof self !== 'undefined' ? self : this, function (opentype, WriterUtils, Monospace) {



    let wawoff2 = null;
    if (typeof require === 'function') {
        try {
            wawoff2 = require('wawoff2');
        } catch (e) {}
    }

    const GLYPH_CAPTURE = 'thsp.capture3';
    const GLYPH_SEP = 'thsp.sep3';
    const GLYPH_SEP_UNDERSCORE = 'thsp.sep3_underscore';
    const GLYPH_IGNORE_CAPTURE = 'thsp.ignore_capture';
    const FEATURE_CALT = 'calt';
    const DIGIT_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const DIGIT_REGEX = /^(zero|one|two|three|four|five|six|seven|eight|nine)(\.1)?(\.tnum)?(\.sc)?(\.soft)?$/i;
    const FEATURE_DGSP = 'dgsp';
    const SFNT_SIGNATURE_TTF = 0x00010000;
    const SFNT_SIGNATURE_CFF = 0x4F54544F;
    const WOFF2_SIGNATURE = 0x774F4632;
    const TABLE_DIRECTORY_HEADER_SIZE = 12;
    const TABLE_RECORD_SIZE = 16;

    function isIconFont(name) {
        if (!name || typeof name !== 'string') return false;
        return /icon|symbol|awesome|glyph|feather|icomoon|octicon/i.test(name);
    }

    function getFontName(names, property) {
        if (!names) return '';
        const platforms = ['windows', 'macintosh', 'unicode'];
        for (const platform of platforms) {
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
        } catch (e) {
            // ignore
        }
        return 300;
    }


    function renameFontNames(names, suffix) {
        const platforms = ['unicode', 'macintosh', 'windows'];
        platforms.forEach(platform => {
            if (!names[platform]) return;
            
            // 1. Update fontFamily
            if (names[platform].fontFamily) {
                for (const lang in names[platform].fontFamily) {
                    names[platform].fontFamily[lang] = names[platform].fontFamily[lang].trim() + ' ' + suffix;
                }
            }
            
            // 2. Update preferredFamily
            if (names[platform].preferredFamily) {
                for (const lang in names[platform].preferredFamily) {
                    names[platform].preferredFamily[lang] = names[platform].preferredFamily[lang].trim() + ' ' + suffix;
                }
            }

            // 3. Update postScriptName (must not contain spaces)
            if (names[platform].postScriptName) {
                const psSuffix = '-' + suffix.trim().replace(/[-\s]+/g, '');
                for (const lang in names[platform].postScriptName) {
                    const orig = names[platform].postScriptName[lang].trim();
                    let renamed;
                    if (orig.includes('-')) {
                        const parts = orig.split('-');
                        parts[0] = parts[0] + psSuffix;
                        renamed = parts.join('-');
                    } else {
                        renamed = orig + psSuffix;
                    }
                    names[platform].postScriptName[lang] = renamed;
                }
            }

            // 4. Update fullName
            if (names[platform].fullName) {
                for (const lang in names[platform].fullName) {
                    const origFullName = names[platform].fullName[lang].trim();
                    const origFamily = names[platform].fontFamily ? names[platform].fontFamily[lang] : '';
                    // Technical Rationale: Avoid negative substring index underflow if origFamily is shorter than the suffix plus space.
                    // If underflow occurs, substring(0, negative) defaults to 0 and returns an empty string, causing startsWith("") to
                    // match everything and prepend the suffix incorrectly, corrupting the metadata.
                    if (origFamily && origFamily.length > suffix.length + 1) {
                        const familyWithoutSuffix = origFamily.substring(0, origFamily.length - (suffix.length + 1));
                        if (origFullName.startsWith(familyWithoutSuffix)) {
                            names[platform].fullName[lang] = origFullName.replace(familyWithoutSuffix, origFamily);
                            continue;
                        }
                    }
                    names[platform].fullName[lang] = origFullName + ' ' + suffix;
                }
            }
        });
    }

    function ensureCffGlyphNames(font) {
        // Technical Rationale: If the font lacks a post table, font.glyphNames is undefined.
        // We initialize it to { names: [] } to avoid throwing TypeErrors.
        if (!font.glyphNames) {
            font.glyphNames = { names: [] };
        }
        if ((!font.glyphNames.names || font.glyphNames.names.length === 0) && font.cffEncoding) {
            font.glyphNames.names = font.cffEncoding.charset.slice();
        }
    }

    function ensureDigitGlyphNames(font, glyphMap) {
        const digitNames = DIGIT_NAMES;
        digitNames.forEach((name, idx) => {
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

    function addNewGlyphs(font, gapSize = 300, visualGapSize = 100, options = {}, glyphMap = {}) {
        const captureGlyph = new opentype.Glyph({
            name: GLYPH_CAPTURE,
            unicode: undefined,
            advanceWidth: 0,
            path: new opentype.Path()
        });

        const ignoreCaptureGlyph = new opentype.Glyph({
            name: GLYPH_IGNORE_CAPTURE,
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
            if (Monospace.isFontMonospaced(font)) {
                const scaleX = 2 * (visualGapSize / underscoreGlyph.advanceWidth);
                const dx = -Math.round(visualGapSize / 2);
                const scaledPath = Monospace.clonePath(underscoreGlyph.path);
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
                advanceWidth: Monospace.isFontMonospaced(font) ? 0 : underscoreGlyph.advanceWidth,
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
        glyphMap[captureGlyph.name] = captureIndex;

        const sepIndex = font.glyphs.length;
        font.glyphs.push(sepIndex, sepGlyph);
        font.glyphNames.names.push(sepGlyph.name);
        glyphMap[sepGlyph.name] = sepIndex;

        const sepUnderscoreIndex = font.glyphs.length;
        font.glyphs.push(sepUnderscoreIndex, sepUnderscoreGlyph);
        font.glyphNames.names.push(sepUnderscoreGlyph.name);
        glyphMap[sepUnderscoreGlyph.name] = sepUnderscoreIndex;

        const ignoreCaptureIndex = font.glyphs.length;
        font.glyphs.push(ignoreCaptureIndex, ignoreCaptureGlyph);
        font.glyphNames.names.push(ignoreCaptureGlyph.name);
        glyphMap[ignoreCaptureGlyph.name] = ignoreCaptureIndex;

        if (options.terminal) {
            Monospace.applyTerminalCFFShifts(font, visualGapSize, glyphMap);
        }
    }

    /**
     * Builds the GSUB Lookup for date avoidance (preventing YYYYMMDD date grouping).
     * 
     * Uses GSUB Lookup Type 8 (Reverse Chaining Contextual Single Substitution).
     * Since Lookup Type 8 processes characters right-to-left, the rules are evaluated
     * starting from the rightmost digit of the date pattern and cascading leftwards.
     */
    function buildDateAvoidanceLookup(digitGlyphs, glyphMap) {
        const parsedDigits = digitGlyphs.map(name => ({
            name,
            baseLower: name.split('.')[0].toLowerCase()
        }));

        const getDigitGlyphsForValues = (values) => {
            const valStrings = values.map(v => DIGIT_NAMES[v]);
            return parsedDigits
                .filter(d => valStrings.includes(d.baseLower))
                .map(d => d.name);
        };

        const D_Y1 = getDigitGlyphsForValues([1, 2]); // First digit of Year (1 or 2)
        const D_M1 = getDigitGlyphsForValues([0, 1]); // First digit of Month (0 or 1)
        const D_D1 = getDigitGlyphsForValues([0, 1, 2, 3]); // First digit of Day (0, 1, 2, 3)
        const D_any = digitGlyphs;

        const C = [GLYPH_CAPTURE];
        const I = [GLYPH_IGNORE_CAPTURE];

        // GSUB Lookup Type 8 (Reverse Chaining Contextual Single Substitution) requires
        // the backtrack array to be specified in reverse order (nearest to target first).
        // To make rules readable, we write backtrackLTR in logical reading order (left-to-right)
        // and reverse it when constructing the rule object.
        const makeAvoidRuleLTR = (backtrackLTR, lookahead, substituteTo) => ({
            backtrack: [...backtrackLTR].reverse(),
            lookahead,
            coverage: [GLYPH_CAPTURE],
            substitutions: {
                [GLYPH_CAPTURE]: substituteTo
            }
        });

        const rules = [
            // --- YYYYMMDD BOUNDARY GUARDS ---
            // If the YYYYMMDD pattern is part of a longer sequence of digits (e.g., 9+ digits),
            // we must NOT apply date avoidance. These two rules match 9-digit sequences and
            // preserve GLYPH_CAPTURE (noop) so that standard grouping rules can apply to them.
            
            // 0. Boundary Guard: 9+ digits with extra digit before YYYYMMDD (e.g. dYYYYMMDD)
            // Technical Rationale: Lookup 1 replaces every digit with [digit, GLYPH_CAPTURE]. Boundary guard must expect
            // GLYPH_CAPTURE (C) in between the extra prefix digit (D_any) and the first year digit (D_Y1).
            makeAvoidRuleLTR([D_any, C, D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1, C, D_any, C, D_D1, C, D_any], [], GLYPH_CAPTURE),
            
            // 1. Boundary Guard: 9+ digits with extra digit after YYYYMMDD (e.g. YYYYMMDDd)
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1, C, D_any, C, D_D1, C, D_any], [D_any], GLYPH_CAPTURE),

            // --- YYYYMMDD DATE DETECTOR & CASCADING REPLACEMENT ---
            // These rules match a valid 8-digit date and replace all GLYPH_CAPTUREs with
            // GLYPH_IGNORE_CAPTURE. Since GSUB Lookup Type 8 processes the string from right to left
            // (reverse order), the rules cascade from right to left.

            // 2. Rightmost capture (after DD): Initiates the cascade if preceded by YYYYMMDD.
            // Matches: Y1 C Y2 C Y3 C Y4 C M1 C M2 C D1 C D2 <TARGET>
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1, C, D_any, C, D_D1, C, D_any], [], GLYPH_IGNORE_CAPTURE),

            // 3. Capture between D1 and D2: Matches if preceded by Y1..D1 and followed by D2 + Ignored capture.
            // Matches: Y1 C Y2 C Y3 C Y4 C M1 C M2 C D1 <TARGET> D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1, C, D_any, C, D_D1], [D_any, I], GLYPH_IGNORE_CAPTURE),

            // 4. Capture between M2 and D1: Matches if preceded by Y1..M2 and followed by D1 + I + D2 + I.
            // Matches: Y1 C Y2 C Y3 C Y4 C M1 C M2 <TARGET> D1 I D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1, C, D_any], [D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 5. Capture between M1 and M2: Matches if preceded by Y1..M1 and followed by M2 + I + D1 + I + D2 + I.
            // Matches: Y1 C Y2 C Y3 C Y4 C M1 <TARGET> M2 I D1 I D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any, C, D_M1], [D_any, I, D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 6. Capture between Y4 and M1: Matches if preceded by Y1..Y4 and followed by M1 + I + M2 + I + D1 + I + D2 + I.
            // Matches: Y1 C Y2 C Y3 C Y4 <TARGET> M1 I M2 I D1 I D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any, C, D_any], [D_M1, I, D_any, I, D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 7. Capture between Y3 and Y4: Matches if preceded by Y1..Y3 and followed by Y4 + I + M1 + I + M2 + I + D1 + I + D2 + I.
            // Matches: Y1 C Y2 C Y3 <TARGET> Y4 I M1 I M2 I D1 I D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any, C, D_any], [D_any, I, D_M1, I, D_any, I, D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 8. Capture between Y2 and Y3: Matches if preceded by Y1..Y2 and followed by Y3 + I + Y4 + I + M1 + I + M2 + I + D1 + I + D2 + I.
            // Matches: Y1 C Y2 <TARGET> Y3 I Y4 I M1 I M2 I D1 I D2 I
            makeAvoidRuleLTR([D_Y1, C, D_any], [D_any, I, D_any, I, D_M1, I, D_any, I, D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 9. Capture between Y1 and Y2: Matches if preceded by Y1 and followed by Y2 + I + Y3 + I + Y4 + I + M1 + I + M2 + I + D1 + I + D2 + I.
            // Matches: Y1 <TARGET> Y2 I Y3 I Y4 I M1 I M2 I D1 I D2 I
            makeAvoidRuleLTR([D_Y1], [D_any, I, D_any, I, D_any, I, D_M1, I, D_any, I, D_D1, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // --- 4-DIGIT YEAR BOUNDARY GUARDS ---
            // These ensure avoidance only applies to isolated 4-digit numbers (e.g., 2026)
            // and not parts of larger numbers (e.g., 12026).

            // 10. Boundary Guard: 5+ digits with extra digit before dddd (e.g. ddddd)
            // Technical Rationale: Lookup 1 replaces every digit with [digit, GLYPH_CAPTURE]. Boundary guard must expect
            // GLYPH_CAPTURE (C) in between the first two adjacent digits (D_any and D_any).
            makeAvoidRuleLTR([D_any, C, D_any, C, D_any, C, D_any, C, D_any], [], GLYPH_CAPTURE),

            // 11. Boundary Guard: 5+ digits with extra digit after dddd (e.g. ddddd)
            makeAvoidRuleLTR([D_any, C, D_any, C, D_any, C, D_any], [D_any], GLYPH_CAPTURE),

            // --- 4-DIGIT DETECTOR & CASCADING REPLACEMENT ---

            // 12. Rightmost capture: Initiates cascade if preceded by 4 digits.
            // Matches: d1 C d2 C d3 C d4 <TARGET>
            makeAvoidRuleLTR([D_any, C, D_any, C, D_any, C, D_any], [], GLYPH_IGNORE_CAPTURE),

            // 13. Capture between d3 and d4: Matches if preceded by d1..d3 and followed by d4 + I.
            // Matches: d1 C d2 C d3 <TARGET> d4 I
            makeAvoidRuleLTR([D_any, C, D_any, C, D_any], [D_any, I], GLYPH_IGNORE_CAPTURE),

            // 14. Capture between d2 and d3: Matches if preceded by d1..d2 and followed by d3 + I + d4 + I.
            // Matches: d1 C d2 <TARGET> d3 I d4 I
            makeAvoidRuleLTR([D_any, C, D_any], [D_any, I, D_any, I], GLYPH_IGNORE_CAPTURE),

            // 15. Capture between d1 and d2: Matches if preceded by d1 and followed by d2 + I + d3 + I + d4 + I.
            // Matches: d1 <TARGET> d2 I d3 I d4 I
            makeAvoidRuleLTR([D_any], [D_any, I, D_any, I, D_any, I], GLYPH_IGNORE_CAPTURE)
        ];

        return buildGSUBLookup(8, rules, glyphMap);
    }

    function buildTerminalPinchingGSUBLookups(glyphMap, digitGlyphs, lookups) {
        const pinchLookupIndexes = [];
        const sepNames = [GLYPH_SEP, GLYPH_SEP_UNDERSCORE];

        const memoizedSubstitutions = {};
        const getShiftSubstitutions = (shiftSuffix) => {
            if (memoizedSubstitutions[shiftSuffix] !== undefined) {
                return memoizedSubstitutions[shiftSuffix];
            }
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
            memoizedSubstitutions[shiftSuffix] = substitutions;
            return substitutions;
        };

        const memoizedMappedDigits = {};
        const getMappedDigits = (suffix) => {
            if (memoizedMappedDigits[suffix] !== undefined) {
                return memoizedMappedDigits[suffix];
            }
            const mapped = digitGlyphs.map(d => {
                const base = d.split('.')[0];
                return glyphMap[`${d}.${suffix}`] !== undefined ? `${d}.${suffix}` : `${base}.${suffix}`;
            }).filter(name => glyphMap[name] !== undefined);
            memoizedMappedDigits[suffix] = mapped;
            return mapped;
        };

        const pinch_right_3 = buildGSUBLookup(8, {
            backtrack: [sepNames, digitGlyphs, digitGlyphs],
            coverage: digitGlyphs,
            lookahead: [],
            substitutions: getShiftSubstitutions('rt_1_3')
        }, glyphMap);

        const pinch_right_2 = buildGSUBLookup(8, [
            {
                backtrack: [sepNames, digitGlyphs],
                coverage: digitGlyphs,
                lookahead: [getMappedDigits('rt_1_3')],
                substitutions: getShiftSubstitutions('rt_2_3')
            },
            {
                backtrack: [sepNames, digitGlyphs],
                coverage: digitGlyphs,
                lookahead: [],
                substitutions: getShiftSubstitutions('rt_1_2')
            }
        ], glyphMap);

        const pinch_right_1 = buildGSUBLookup(8, {
            backtrack: [sepNames],
            coverage: digitGlyphs,
            lookahead: [],
            substitutions: getShiftSubstitutions('rt_1_1')
        }, glyphMap);

        const L1 = buildGSUBLookup(8, {
            backtrack: [],
            coverage: digitGlyphs,
            lookahead: [sepNames],
            substitutions: getShiftSubstitutions('lf_1_1')
        }, glyphMap);

        const L2 = buildGSUBLookup(8, [
            {
                backtrack: [digitGlyphs, digitGlyphs],
                coverage: digitGlyphs,
                lookahead: [getMappedDigits('lf_1_1'), sepNames],
                substitutions: getShiftSubstitutions('lf_3_4')
            },
            // Technical Rationale: Subtable 2 (backtrack: [digitGlyphs]) is completely redundant because
            // subtable 3 has no backtrack constraint, matches the same coverage and lookahead, and performs
            // the exact same substitutions. Therefore, subtable 3 matches everything subtable 2 matches.
            {
                backtrack: [],
                coverage: digitGlyphs,
                lookahead: [getMappedDigits('lf_1_1'), sepNames],
                substitutions: getShiftSubstitutions('lf_1_2')
            }
        ], glyphMap);

        const L3 = buildGSUBLookup(8, [
            {
                backtrack: [digitGlyphs],
                coverage: digitGlyphs,
                lookahead: [
                    getMappedDigits('lf_3_4'),
                    getMappedDigits('lf_1_1'),
                    sepNames
                ],
                substitutions: getShiftSubstitutions('lf_1_2')
            },
            {
                backtrack: [],
                coverage: digitGlyphs,
                lookahead: [
                    getMappedDigits('lf_1_2'),
                    getMappedDigits('lf_1_1'),
                    sepNames
                ],
                substitutions: getShiftSubstitutions('lf_1_4')
            }
        ], glyphMap);

        const L4 = buildGSUBLookup(8, {
            backtrack: [],
            coverage: digitGlyphs,
            lookahead: [
                getMappedDigits('lf_1_2'),
                getMappedDigits('lf_3_4'),
                getMappedDigits('lf_1_1'),
                sepNames
            ],
            substitutions: getShiftSubstitutions('lf_1_4')
        }, glyphMap);

        pinchLookupIndexes.push(lookups.length); lookups.push(pinch_right_3);
        pinchLookupIndexes.push(lookups.length); lookups.push(pinch_right_2);
        pinchLookupIndexes.push(lookups.length); lookups.push(pinch_right_1);
        pinchLookupIndexes.push(lookups.length); lookups.push(L1);
        pinchLookupIndexes.push(lookups.length); lookups.push(L2);
        pinchLookupIndexes.push(lookups.length); lookups.push(L3);
        pinchLookupIndexes.push(lookups.length); lookups.push(L4);

        return pinchLookupIndexes;
    }

    function getScriptFeatures(font, originalGSUBLookupBlobs) {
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
        return { scripts, features, lookups };
    }

    function registerFeaturesAndLookups(scripts, features, featureLookupsMap) {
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
    }

    function buildDigitGroupingGSUBTable(font, glyphMap, originalGSUBLookupBlobs, options = {}) {
        const digitGlyphs = Object.keys(glyphMap).filter(name => DIGIT_REGEX.test(name));
        const digitGlyphIds = digitGlyphs.map(name => glyphMap[name]).filter(id => id !== undefined && id !== -1);
        if (digitGlyphIds.length === 0) {
             throw new Error("No digit glyphs found in font");
        }

        const featuresConfig = Object.assign({
            space: FEATURE_DGSP,
            underscore: FEATURE_CALT
        }, options.features);

        const { scripts, features, lookups } = getScriptFeatures(font, originalGSUBLookupBlobs);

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

        const lookup_date_avoid = buildDateAvoidanceLookup(digitGlyphs, glyphMap);

        const sharedSubstitutions_ignore = {};
        digitGlyphs.forEach(name => {
             sharedSubstitutions_ignore[name] = [name, GLYPH_IGNORE_CAPTURE];
        });
        const lookup3_ignore = buildGSUBLookup(4, { substitutions: sharedSubstitutions_ignore }, glyphMap);

        const l1Index = lookups.length;
        lookups.push(lookup1);
        const lAvoidIndex = lookups.length;
        lookups.push(lookup_date_avoid);
        const l2Index = lookups.length;
        lookups.push(lookup2);
        const l2UnderIndex = lookups.length;
        lookups.push(lookup2_underscore);
        const l3Index = lookups.length;
        lookups.push(lookup3);
        const l3IgnoreIndex = lookups.length;
        lookups.push(lookup3_ignore);
        let pinchLookupIndexes = [];
        if (options.terminal) {
            pinchLookupIndexes = buildTerminalPinchingGSUBLookups(glyphMap, digitGlyphs, lookups);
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
            addLookupsToFeature(featuresConfig.space, [l1Index, lAvoidIndex, l2Index, l3Index, l3IgnoreIndex, ...pinchLookupIndexes]);
        }

        if (featuresConfig.underscore) {
            addLookupsToFeature(featuresConfig.underscore, [l1Index, lAvoidIndex, l2UnderIndex, l3Index, l3IgnoreIndex, ...pinchLookupIndexes]);
        }

        registerFeaturesAndLookups(scripts, features, featureLookupsMap);

        try {
            return writeGSUBTable(scripts, features, lookups, options.origLookupListBytes);
        } catch (e) {
            console.warn("Failed to merge existing GSUB. Overwriting with minimal GSUB.", e);

            const cleanFeatures = [];
            const cleanFeatureIndexes = [];
            let featIdx = 0;

            for (const [tag, lookupIndices] of Object.entries(featureLookupsMap)) {
                const mappedIndices = lookupIndices.map(idx => {
                    if (idx === l1Index) return 0;
                    if (idx === lAvoidIndex) return 1;
                    if (idx === l2Index) return 2;
                    if (idx === l2UnderIndex) return 3;
                    if (idx === l3Index) return 4;
                    if (idx === l3IgnoreIndex) return 5;
                    // Technical Rationale: Terminal pinch lookups reside at indices greater than l3IgnoreIndex.
                    // We map them dynamically starting at index 6.
                    if (idx > l3IgnoreIndex) {
                        return 6 + (idx - (l3IgnoreIndex + 1));
                    }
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

            const cleanLookups = [
                lookup1,
                lookup_date_avoid,
                lookup2,
                lookup2_underscore,
                lookup3,
                lookup3_ignore,
                // Technical Rationale: Append all terminal pinch lookups dynamically to the fallback table.
                ...lookups.slice(l3IgnoreIndex + 1)
            ];
            return writeGSUBTable(cleanScripts, cleanFeatures, cleanLookups);
        }
    }

    function applySerializationFixes(font) {
        if (font._originalToTables) return;
        font._originalToTables = font.toTables;
        font.toTables = function() {
            // Sync metrics to avoid data loss in hhea table re-compilation
            if (this.tables && this.tables.hhea) {
                if (this.ascent === undefined || this.ascent === 0) {
                    this.ascent = this.tables.hhea.ascender;
                }
                if (this.descent === undefined || this.descent === 0) {
                    this.descent = this.tables.hhea.descender;
                }
                if (this.lineGap === undefined) {
                    this.lineGap = this.tables.hhea.lineGap;
                }
            }

            // Fix OS/2 usMaxContext
            if (this.tables && this.tables.os2) {
                if (this.tables.os2.usMaxContent !== undefined) {
                    this.tables.os2.usMaxContext = this.tables.os2.usMaxContent;
                }
            }

            const sfntTable = this._originalToTables();

            if (sfntTable && sfntTable.fields) {
                // Restore original hhea table metrics that opentype.js fails to re-compile
                const hheaField = sfntTable.fields.find(f => f.name === 'hhea table');
                if (hheaField && hheaField.value && this.tables && this.tables.hhea) {
                    const origHhea = this.tables.hhea;
                    const hheaVal = hheaField.value;
                    if (origHhea.lineGap !== undefined) hheaVal.lineGap = origHhea.lineGap;
                    if (origHhea.caretSlopeRise !== undefined) hheaVal.caretSlopeRise = origHhea.caretSlopeRise;
                    if (origHhea.caretSlopeRun !== undefined) hheaVal.caretSlopeRun = origHhea.caretSlopeRun;
                    if (origHhea.caretOffset !== undefined) hheaVal.caretOffset = origHhea.caretOffset;
                    if (origHhea.metricDataFormat !== undefined) hheaVal.metricDataFormat = origHhea.metricDataFormat;
                }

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
                                        tableRecord.checkSum = WriterUtils.calcChecksum(t.encode());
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
                                    const checkSum = WriterUtils.calcChecksum(bytes);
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

    function restoreSerializationFixes(font) {
        if (font._originalToTables) {
            font.toTables = font._originalToTables;
            delete font._originalToTables;
        }
    }

    function serializeBaseFont(font) {
        const originalGpos = font.tables.gpos;
        const originalGsub = font.tables.gsub;

        delete font.tables.gpos;
        delete font.tables.gsub;

        applySerializationFixes(font);

        let fontBuffer;
        try {
            font._fastSerialization = true;
            fontBuffer = font.toArrayBuffer();
        } finally {
            delete font._fastSerialization;
            restoreSerializationFixes(font);
            if (originalGpos) font.tables.gpos = originalGpos;
            if (originalGsub) font.tables.gsub = originalGsub;
        }

        const sigView = new DataView(fontBuffer);
        if (sigView.byteLength >= 4 && sigView.getUint32(0) === 0) {
            const signature = (font.outlinesFormat === 'cff') ? SFNT_SIGNATURE_CFF : SFNT_SIGNATURE_TTF;
            sigView.setUint32(0, signature);
        }

        return fontBuffer;
    }

    function writeLocaOffset(locaView, indexToLocFormat, index, value) {
        if (indexToLocFormat === 0) {
            locaView.setUint16(index * 2, value / 2);
        } else {
            locaView.setUint32(index * 4, value);
        }
    }

    function rebuildMaxpTable(maxpData, numGlyphs, numShiftGlyphs) {
        const newNumGlyphs = numGlyphs + 4 + numShiftGlyphs;
        const newMaxpData = new Uint8Array(maxpData);
        const newMaxpView = new DataView(newMaxpData.buffer, newMaxpData.byteOffset, newMaxpData.byteLength);
        newMaxpView.setUint16(4, newNumGlyphs);
        return { newNumGlyphs, newMaxpData };
    }

    function rebuildHmtxTable(hheaData, hmtxData, numGlyphs, newNumGlyphs, gapSize, options, glyphMap, shiftsList, digits, font, underscoreIndex) {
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

        // Add 4 new metrics
        // Glyph 1 (thsp.capture3): width 0, lsb 0
        newHmtxView.setUint16(numGlyphs * 4, 0);
        newHmtxView.setInt16(numGlyphs * 4 + 2, 0);

        // Glyph 2 (thsp.sep3): width gapSize, lsb 0
        newHmtxView.setUint16((numGlyphs + 1) * 4, gapSize);
        newHmtxView.setInt16((numGlyphs + 1) * 4 + 2, 0);

        // Glyph 3 (thsp.sep3_underscore): width of '_', lsb of '_'
        let underscoreWidth = gapSize;
        let underscoreLsb = 0;
        if (underscoreIndex !== 0 && underscoreIndex < numGlyphs) {
            underscoreWidth = Monospace.isFontMonospaced(font) ? gapSize : newHmtxView.getUint16(underscoreIndex * 4);
            underscoreLsb = newHmtxView.getInt16(underscoreIndex * 4 + 2);
        }
        newHmtxView.setUint16((numGlyphs + 2) * 4, underscoreWidth);
        newHmtxView.setInt16((numGlyphs + 2) * 4 + 2, underscoreLsb);

        // Glyph 4 (thsp.ignore_capture): width 0, lsb 0
        newHmtxView.setUint16((numGlyphs + 3) * 4, 0);
        newHmtxView.setInt16((numGlyphs + 3) * 4 + 2, 0);

        const getOriginalMetrics = (glyphIndex) => {
            const width = newHmtxView.getUint16(glyphIndex * 4);
            const lsb = newHmtxView.getInt16(glyphIndex * 4 + 2);
            return { width, lsb };
        };

        let currentGlyphIndex = numGlyphs + 4;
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

        return { newHmtxData, newHheaData };
    }

    function rebuildGlyfAndLoca(font, glyfData, locaData, indexToLocFormat, underscoreIndex, numGlyphs, newNumGlyphs, numShiftGlyphs, visualGapSize, options, glyphMap, newHmtxData, shiftsList, digits) {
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

        const isMonospaced = Monospace.isFontMonospaced(font);
        let origUnderscoreWidth = 0;
        let scaleX = 1.0;
        let dx = 0;
        if (isMonospaced && underscoreIndex !== 0 && underscoreIndex < numGlyphs) {
            const newHmtxView = new DataView(newHmtxData.buffer, newHmtxData.byteOffset, newHmtxData.byteLength);
            origUnderscoreWidth = newHmtxView.getUint16(underscoreIndex * 4);
            scaleX = origUnderscoreWidth > 0 ? (visualGapSize / origUnderscoreWidth) * 2 : 1.0;
            dx = -Math.round(visualGapSize / 2);
        }

        let finalUnderscoreSize;
        if (isMonospaced) {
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
        if (isMonospaced) {
            const origHeader = getGlyphHeader(underscoreIndex) || { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
            Monospace.writeMonospaceUnderscoreComposite(newGlyfView, glyfData.length, origHeader, scaleX, dx, underscoreIndex);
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
            const result = Monospace.writeTerminalTTFShifts(newGlyfView, glyfWriteOffset, glyphMap, numGlyphs, digits, shiftsList, getGlyphHeader);
            glyfCurrentOffset = result.glyfCurrentOffset;
            shiftOffsets.push(...result.shiftOffsets);
        }

        const totalLocaEntries = newNumGlyphs + 1;
        const entrySize = indexToLocFormat === 0 ? 2 : 4;
        const newLocaData = new Uint8Array(totalLocaEntries * entrySize);
        newLocaData.set(locaData);
        const newLocaView = new DataView(newLocaData.buffer, newLocaData.byteOffset, newLocaData.byteLength);

        writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 1, glyfData.length);
        writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 2, glyfData.length);
        writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 3, glyfData.length + finalUnderscoreSize);
        writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 4, glyfData.length + finalUnderscoreSize);

        if (options.terminal) {
            shiftOffsets.forEach((offset, idx) => {
                writeLocaOffset(newLocaView, indexToLocFormat, numGlyphs + 4 + idx, offset);
            });
            writeLocaOffset(newLocaView, indexToLocFormat, newNumGlyphs, glyfCurrentOffset);
        } else {
            writeLocaOffset(newLocaView, indexToLocFormat, newNumGlyphs, glyfData.length + finalUnderscoreSize);
        }

        const maxOffset = options.terminal ? glyfCurrentOffset : (glyfData.length + finalUnderscoreSize);
        // Technical Rationale: Format 0 loca table offsets are stored divided by 2 in 16-bit unsigned integers.
        // If the total size of the glyf table exceeds 0x1FFFF (131070 bytes), the offsets will overflow the 16-bit range.
        // We must return null to trigger a graceful fallback to the serial compiler, which can upgrade the loca format to 1 (long format).
        if (indexToLocFormat === 0 && maxOffset > 0x1FFFF) {
            return { newGlyfData: null, newLocaData: null };
        }

        return { newGlyfData, newLocaData };
    }

    function rebuildPostTable(postData, numShiftGlyphs, options, glyphMap, shiftsList, digits) {
        // Technical Rationale: Ensure the table is at least long enough for the header
        // to prevent out-of-bounds reads during version parsing.
        if (postData.length < 32) {
            return null;
        }
        const postView = new DataView(postData.buffer, postData.byteOffset, postData.byteLength);
        const postVersion = postView.getUint32(0);
        if (postVersion === 0x00020000) {
            const numberOfGlyphs = postView.getUint16(32);
            // Technical Rationale: Truncated/corrupted tables can report a numberOfGlyphs that exceeds
            // the remaining physical table size. This check guards against out-of-bounds writes
            // when copying/building the glyph name index array.
            if (34 + numberOfGlyphs * 2 > postData.length) {
                return null;
            }
            let postOffset = 34 + numberOfGlyphs * 2;
            let customNamesCount = 0;
            while (postOffset < postData.length) {
                const len = postData[postOffset];
                customNamesCount++;
                postOffset += 1 + len;
            }

            const newNumberOfGlyphs = numberOfGlyphs + 4 + numShiftGlyphs;
            const newNames = [GLYPH_CAPTURE, GLYPH_SEP, GLYPH_SEP_UNDERSCORE, GLYPH_IGNORE_CAPTURE];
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

            let newSize = postData.length + (4 + numShiftGlyphs) * 2;
            newNames.forEach(name => {
                newSize += 1 + name.length;
            });

            const newPostData = new Uint8Array(newSize);
            const newPostView = new DataView(newPostData.buffer, newPostData.byteOffset, newPostData.byteLength);
            newPostData.set(postData.subarray(0, 32), 0);
            newPostView.setUint16(32, newNumberOfGlyphs);

            newPostData.set(postData.subarray(34, 34 + numberOfGlyphs * 2), 34);

            for (let i = 0; i < 4 + numShiftGlyphs; i++) {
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
            return newPostData;
        } else {
            return new Uint8Array(postData);
        }
    }

    function rebuildGvarTable(gvarData, numNewGlyphs) {
        if (!gvarData) return null;
        const view = new DataView(gvarData.buffer, gvarData.byteOffset, gvarData.byteLength);
        const glyphCount = view.getUint16(12);
        const flags = view.getUint16(14);
        const sharedTuplesOffset = view.getUint32(8);
        const glyphVariationDataArrayOffset = view.getUint32(16);

        const isLongOffsets = (flags & 0x0001) !== 0;
        const offsetSize = isLongOffsets ? 4 : 2;

        const offsets = [];
        const offsetArrayStart = 20;
        for (let i = 0; i <= glyphCount; i++) {
            if (isLongOffsets) {
                offsets.push(view.getUint32(offsetArrayStart + i * 4));
            } else {
                offsets.push(view.getUint16(offsetArrayStart + i * 2));
            }
        }

        const lastOffset = offsets[offsets.length - 1];
        for (let i = 0; i < numNewGlyphs; i++) {
            offsets.push(lastOffset);
        }

        const newGlyphCount = glyphCount + numNewGlyphs;
        const addedBytes = numNewGlyphs * offsetSize;
        const newSharedTuplesOffset = sharedTuplesOffset > 0 ? (sharedTuplesOffset + addedBytes) : 0;
        const newGlyphVariationDataArrayOffset = glyphVariationDataArrayOffset + addedBytes;

        const newGvarData = new Uint8Array(gvarData.length + addedBytes);
        const newView = new DataView(newGvarData.buffer, newGvarData.byteOffset, newGvarData.length);

        newGvarData.set(gvarData.subarray(0, 20), 0);

        if (sharedTuplesOffset > 0) {
            newView.setUint32(8, newSharedTuplesOffset);
        }
        newView.setUint16(12, newGlyphCount);
        newView.setUint32(16, newGlyphVariationDataArrayOffset);

        let writePos = 20;
        offsets.forEach(offset => {
            if (isLongOffsets) {
                newView.setUint32(writePos, offset);
                writePos += 4;
            } else {
                newView.setUint16(writePos, offset);
                writePos += 2;
            }
        });

        const restStart = 20 + (glyphCount + 1) * offsetSize;
        newGvarData.set(gvarData.subarray(restStart, gvarData.length), writePos);

        return newGvarData;
    }

    function assembleTTF(arrayBuffer, originalTables, getFinalTableData) {
        // Strip Apple AAT layout tables and Variable Font metrics tables to prevent out-of-bounds metrics crashes.
        const stripTags = ['feat', 'morx', 'mort', 'HVAR', 'MVAR', 'VVAR'];
        const filteredOriginalTables = originalTables.filter(t => !stripTags.includes(t.tag));
        const tags = [];
        let hasGsub = false;
        let hasGpos = false;
        for (let i = 0; i < filteredOriginalTables.length; i++) {
            const tag = filteredOriginalTables[i].tag;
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
        const gposEntry = getFinalTableData('GPOS');
        if (gposEntry && !hasGpos) {
            tags.push('GPOS');
        }
        tags.sort();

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

        newView.setUint32(0, SFNT_SIGNATURE_TTF);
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
            WriterUtils.writeTag(newView, dirOffset, r.tag);
            const checksum = WriterUtils.calcChecksum(r.data);
            newView.setUint32(dirOffset + 4, checksum);
            newView.setUint32(dirOffset + 8, r.offset);
            newView.setUint32(dirOffset + 12, r.length);
            newBytes.set(r.data, r.offset);
        }

        const fileChecksum = WriterUtils.calcChecksum(newBytes);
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

    function patchTTFBinary(arrayBuffer, font, gsubData, gposData, gapSize = 300, visualGapSize = 100, options = {}, glyphMap = {}) {
        const parsed = WriterUtils.parseSfntDirectory(arrayBuffer);
        if (!parsed || parsed.signature !== SFNT_SIGNATURE_TTF) {
            return null; // Fallback to existing path
        }
        const { numTables, tables: originalTables, tableMap } = parsed;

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

        const maxpView = new DataView(maxpData.buffer, maxpData.byteOffset, maxpData.byteLength);
        const numGlyphs = maxpView.getUint16(4);

        const shiftsList = Monospace.getShiftsList(visualGapSize);
        const digits = DIGIT_NAMES;

        let numShiftGlyphs = 0;
        if (options.terminal) {
            digits.forEach(digitName => {
                if (glyphMap[digitName] !== undefined) {
                    numShiftGlyphs += shiftsList.length;
                }
            });
        }

        // 1. Rebuild maxp
        const { newNumGlyphs, newMaxpData } = rebuildMaxpTable(maxpData, numGlyphs, numShiftGlyphs);

        // 2. Rebuild hmtx & hhea
        const underscoreIndex = font.charToGlyphIndex('_');
        const { newHmtxData, newHheaData } = rebuildHmtxTable(
            hheaData, hmtxData, numGlyphs, newNumGlyphs, gapSize, options, glyphMap, shiftsList, digits, font, underscoreIndex
        );

        // 3. Rebuild glyf & loca
        const headView = new DataView(headData.buffer, headData.byteOffset, headData.byteLength);
        const indexToLocFormat = headView.getInt16(50);
        const { newGlyfData, newLocaData } = rebuildGlyfAndLoca(
            font, glyfData, locaData, indexToLocFormat, underscoreIndex, numGlyphs, newNumGlyphs, numShiftGlyphs, visualGapSize, options, glyphMap, newHmtxData, shiftsList, digits
        );
        if (!newLocaData) return null; // Invalid loca format fallback

        // 4. Rebuild post & head
        const newPostData = rebuildPostTable(postData, numShiftGlyphs, options, glyphMap, shiftsList, digits);
        // Technical Rationale: If the post table is corrupted/truncated, rebuildPostTable returns null.
        // We must fall back to the serial compiler by returning null from patchTTFBinary.
        if (!newPostData) return null;

        const newHeadData = new Uint8Array(headData);
        const newHeadView = new DataView(newHeadData.buffer, newHeadData.byteOffset, newHeadData.byteLength);
        newHeadView.setUint32(8, 0); // Clear checkSumAdjustment

        // 5. Assemble
        const gvarData = getTable('gvar');
        const newGvarData = gvarData ? rebuildGvarTable(gvarData, 4 + numShiftGlyphs) : null;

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
                case 'gvar': return newGvarData;
                case 'name':
                    if (options.newNameTableData) {
                        return options.newNameTableData;
                    }
                    // falls through
                default: {
                    const entry = tableMap[tag];
                    return new Uint8Array(arrayBuffer, entry.offset, entry.length);
                }
            }
        };

        return assembleTTF(arrayBuffer, originalTables, getFinalTableData);
    }

    function measureAndLog(name, startMark, endMark) {
        try {
            performance.measure(name, startMark, endMark);
            const entries = performance.getEntriesByName(name);
            if (entries.length > 0) {
                const duration = entries[entries.length - 1].duration;
                console.log(`[Perf] ${name}: ${duration.toFixed(2)}ms`);
            }
        } catch (e) {
            // ignore
        }
    }

    function getLookupBlobsForTable(arrayBuffer, tag) {
        const tableData = getTableData(arrayBuffer, tag);
        const lookupBlobs = getLookupBlobs(tableData);
        return { tableData, lookupBlobs };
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

    function calculateGroupingMetrics(font) {
        const zeroWidth = getZeroGlyphWidth(font);
        const visualGapSize = Math.round(zeroWidth / 3);
        const gapSize = Monospace.isFontMonospaced(font) ? 0 : Math.round(zeroWidth / 4);
        return { zeroWidth, visualGapSize, gapSize };
    }

    function patchFontFallback(font, gsubData, gposData) {
        performance.mark('patchFont:fallbackSerial:start');
        let fontBuffer = serializeBaseFont(font);

        fontBuffer = injectTable(fontBuffer, 'GSUB', gsubData);
        if (gposData) {
            fontBuffer = injectTable(fontBuffer, 'GPOS', gposData);
        }
        performance.mark('patchFont:fallbackSerial:end');
        measureAndLog('patchFont:fallbackSerial', 'patchFont:fallbackSerial:start', 'patchFont:fallbackSerial:end');

        return fontBuffer;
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
     * @param {Object} options - Patching options.
     * @returns {ArrayBuffer} - The patched font buffer.
     */
    function patchFont(arrayBuffer, options = {}) {
        if (!opentype) throw new Error("opentype.js is required");

        if (options.terminal) {
            options = { ...options, monospace: true };
        }

        const view = new DataView(arrayBuffer);
        if (view.byteLength >= 4) {
            if (view.getUint32(0) === WOFF2_SIGNATURE) {
                throw new Error("WOFF2 support requires async processing. Use patchFontAsync instead.");
            }
        }

        performance.mark('patchFont:parse:start');
        const font = opentype.parse(arrayBuffer);
        performance.mark('patchFont:parse:end');
        measureAndLog('patchFont:parse', 'patchFont:parse:start', 'patchFont:parse:end');

        // Check if it is an icon font
        const familyName = getFontName(font.names, 'fontFamily');
        const postScriptName = getFontName(font.names, 'postScriptName');
        const fullName = getFontName(font.names, 'fullName');
        if (isIconFont(familyName) || isIconFont(postScriptName) || isIconFont(fullName)) {
            console.log(`ThousandType: Skipping patching for icon font: ${familyName || postScriptName}`);
            return arrayBuffer;
        }

        // Check if the font contains any digit glyphs
        let hasDigits = false;
        for (let idx = 0; idx <= 9; idx++) {
            if (font.charToGlyphIndex(String(idx)) !== 0) {
                hasDigits = true;
                break;
            }
        }
        if (!hasDigits) {
            console.log("ThousandType: Skipping font patching because it contains no digit glyphs.");
            return arrayBuffer;
        }

        const { tableData: gsubBuffer, lookupBlobs: originalGSUBLookupBlobs } = getLookupBlobsForTable(arrayBuffer, 'GSUB');
        const { tableData: gposBytes, lookupBlobs: originalGPOSLookupBlobs } = getLookupBlobsForTable(arrayBuffer, 'GPOS');

        let origLookupListBytes = null;
        if (gsubBuffer) {
            const view = new DataView(gsubBuffer.buffer, gsubBuffer.byteOffset, gsubBuffer.byteLength);
            const lookupListOffset = view.getUint16(8);
            origLookupListBytes = gsubBuffer.subarray(lookupListOffset);
        }
        options.origLookupListBytes = origLookupListBytes;

        let origLookupListBytesGPOS = null;
        if (gposBytes) {
            const view = new DataView(gposBytes.buffer, gposBytes.byteOffset, gposBytes.byteLength);
            const lookupListOffset = view.getUint16(8);
            origLookupListBytesGPOS = gposBytes.subarray(lookupListOffset);
        }
        options.origLookupListBytesGPOS = origLookupListBytesGPOS;

        const glyphMap = buildGlyphMap(font);
        const { visualGapSize, gapSize } = calculateGroupingMetrics(font);

        ensureDigitGlyphNames(font, glyphMap);
        ensureCffGlyphNames(font);
        addNewGlyphs(font, gapSize, visualGapSize, options, glyphMap);

        if (options.renameSuffix) {
            renameFontNames(font.names, options.renameSuffix);
            if (font.tables && font.tables.name) {
                font.tables.name = font.names;
            }
            const tempBaseFontBuffer = serializeBaseFont(font);
            options.newNameTableData = getTableData(tempBaseFontBuffer, 'name');
        }

        performance.mark('patchFont:tables:start');
        const gsubData = buildDigitGroupingGSUBTable(font, glyphMap, originalGSUBLookupBlobs, options);

        let finalGposBytes = gposBytes;
        if (Monospace.isFontMonospaced(font) && !options.terminal) {
            finalGposBytes = Monospace.buildDigitGroupingGPOSTable(font, glyphMap, originalGPOSLookupBlobs, visualGapSize, options);
        }
        performance.mark('patchFont:tables:end');
        measureAndLog('patchFont:tables', 'patchFont:tables:start', 'patchFont:tables:end');

        // Try binary patching first (only for TrueType)
        console.log('Attempting patchTTFBinary...');
        performance.mark('patchFont:binaryPatch:start');
        const binaryPatched = patchTTFBinary(arrayBuffer, font, gsubData, finalGposBytes, gapSize, visualGapSize, options, glyphMap);
        performance.mark('patchFont:binaryPatch:end');

        if (binaryPatched) {
            console.log('patchTTFBinary SUCCESS');
            measureAndLog('patchFont:binaryPatch', 'patchFont:binaryPatch:start', 'patchFont:binaryPatch:end');
            return binaryPatched;
        }
        console.log('patchTTFBinary FAILED (returned null)');

        return patchFontFallback(font, gsubData, finalGposBytes);
    }

    function injectTable(buffer, tag, tableData) {
        const parsed = WriterUtils.parseSfntDirectory(buffer);
        if (!parsed) {
             return buffer;
        }
        const { numTables, tables: entries } = parsed;
        const checksum = WriterUtils.calcChecksum(tableData);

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

        newView.setUint32(0, parsed.signature);
        newView.setUint16(4, newNumTables);
        const entrySelector = Math.floor(Math.log2(newNumTables));
        const searchRange = Math.pow(2, entrySelector) * 16;
        const rangeShift = newNumTables * 16 - searchRange;
        newView.setUint16(6, searchRange);
        newView.setUint16(8, entrySelector);
        newView.setUint16(10, rangeShift);

        entries.forEach((e, i) => {
            const dirOffset = 12 + i * 16;
            WriterUtils.writeTag(newView, dirOffset, e.tag);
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

    function getTableData(buffer, tag) {
        const parsed = WriterUtils.parseSfntDirectory(buffer);
        if (!parsed) return null;
        const entry = parsed.tableMap[tag];
        if (!entry) return null;
        return new Uint8Array(buffer, entry.offset, entry.length);
    }

    function getLookupBlobs(tableBuffer) {
        const originalLookupBlobs = [];
        if (tableBuffer) {
            try {
                const view = new DataView(tableBuffer.buffer, tableBuffer.byteOffset, tableBuffer.byteLength);
                const version = view.getUint32(0);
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
                const otherOffsets = [scriptListOffset, featureListOffset, tableBuffer.byteLength];
                if (version === 0x00010001) {
                    otherOffsets.push(view.getUint32(10));
                }

                const allOffsets = offsetInfo.map(info => info.offset).concat(otherOffsets);
                for (let i = 0; i < lookupCount; i++) {
                    const currentOffset = offsetInfo[i].offset;
                    const following = allOffsets.filter(o => o > currentOffset).sort((a, b) => a - b);
                    const end = following.length > 0 ? following[0] : tableBuffer.byteLength;
                    originalLookupBlobs[i] = tableBuffer.subarray(currentOffset, end);
                }
            } catch (e) {
                console.warn("Failed to parse table for opaque lookup preservation", e);
            }
        }
        return originalLookupBlobs;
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
        let isWoff2 = (signatureVal === WOFF2_SIGNATURE);

        if (isWoff2) {
            if (!wawoff2) {
                if (typeof globalThis !== 'undefined' && globalThis.wawoff2) {
                    wawoff2 = globalThis.wawoff2;
                } else {
                    try {
                        wawoff2 = await import('wawoff2');
                    } catch (e) {
                        throw new Error("wawoff2 is required to patch WOFF2 fonts");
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
            // OpenType GSUB Lookup Type 8 requires backtrack coverages to be written in reverse (backtracking) order,
            // starting from the glyph immediately to the left of the input sequence.
            // We reverse the array here so callers can specify the backtrack pattern in natural left-to-right reading order.
            const backtrackCoverages = [...rule.backtrack].reverse().map(names => {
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
        const writeSubtables = WriterUtils.writeOffsetList(writer, start, lookup.subtables, GSUB_WRITERS[lookup.lookupType]);
        writeSubtables();
    }

    function writeGSUBLookupType1(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(subtable.substFormat);
        const writeCoverageTable = WriterUtils.writeSingleOffset(writer, start, (w) => WriterUtils.writeCoverage(w, subtable.coverage));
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

        const writeCoverageTable = WriterUtils.writeSingleOffset(writer, start, (w) => WriterUtils.writeCoverage(w, subtable.coverage));
        const writeSequences = WriterUtils.writeOffsetList(writer, start, subtable.sequences, (w, seq) => {
            w.addUShort(seq.length);
            seq.forEach(id => w.addUShort(id));
        });

        writeCoverageTable();
        writeSequences();
    }

    function writeGSUBLookupType4(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);

        const writeCoverageTable = WriterUtils.writeSingleOffset(writer, start, (w) => WriterUtils.writeCoverage(w, subtable.coverage));
        const writeLigatureSets = WriterUtils.writeOffsetList(writer, start, subtable.ligatureSets, writeGSUBDoubleOffsetLigatureSet);

        writeLigatureSets();
        writeCoverageTable();
    }

    function writeGSUBDoubleOffsetLigatureSet(writer, ligSet) {
        const setStart = writer.getPointer();
        const writeLigs = WriterUtils.writeOffsetList(writer, setStart, ligSet, (w, lig) => {
            w.addUShort(lig.ligGlyph);
            w.addUShort(lig.components.length + 1);
            lig.components.forEach(id => w.addUShort(id));
        });
        writeLigs();
    }

    function writeGSUBLookupType8(writer, subtable) {
        const start = writer.getPointer();
        writer.addUShort(1);

        const writeCoverageTable = WriterUtils.writeSingleOffset(writer, start, (w) => WriterUtils.writeCoverage(w, subtable.coverage));
        const writeBacktrack = WriterUtils.writeOffsetList(writer, start, subtable.backtrackCoverages, WriterUtils.writeCoverage);
        const writeLookahead = WriterUtils.writeOffsetList(writer, start, subtable.lookaheadCoverages, WriterUtils.writeCoverage);

        writer.addUShort(subtable.substitutes.length);
        subtable.substitutes.forEach(id => writer.addUShort(id));

        writeCoverageTable();
        writeBacktrack();
        writeLookahead();
    }

    function writeGSUBTable(scripts, features, lookups, origLookupListBytes) {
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
                writeGSUBLookupTable(w, lookup);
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
            writeLookups = WriterUtils.writeSingleOffset(writer, 0, (w) => WriterUtils.writeLookupList(w, lookups, writeGSUBLookupTable));
        }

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
        writeGPOS: Monospace.writeGPOS,
        isFontMonospaced: Monospace.isFontMonospaced
    };

}));
