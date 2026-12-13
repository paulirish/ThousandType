'use strict';

const OTLayout = require('./ot-layout.js');

const GLYPH_CAPTURE = 'thsp.capture3';
const GLYPH_SEP = 'thsp.sep3';
const GLYPH_SEP_UNDERSCORE = 'thsp.sep3_underscore';
const GLYPH_IGNORE_CAPTURE = 'thsp.ignore_capture';
const FEATURE_CALT = 'calt';
const FEATURE_DGSP = 'dgsp';
const DIGIT_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const DIGIT_REGEX = /^(zero|one|two|three|four|five|six|seven|eight|nine)(\.1)?(\.tnum)?(\.sc)?(\.soft)?$/i;

function getDigitGlyphs(glyphMap) {
    return Object.keys(glyphMap).filter(name => DIGIT_REGEX.test(name));
}

function getTerminalShifts(visualGapSize) {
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

function buildPatternCascade(pattern, D_any, C, I) {
    const interleave = (items, sep) => items.flatMap((item, idx) => (idx > 0 ? [sep, item] : [item]));
    const makeRule = (backtrack, lookahead, sub) => ({
        backtrack,
        lookahead,
        coverage: [GLYPH_CAPTURE],
        substitutions: { [GLYPH_CAPTURE]: sub }
    });

    const rules = [
        // Boundary guards: preserve captures when pattern is embedded in a longer digit run
        makeRule(interleave([D_any, ...pattern], C), [], GLYPH_CAPTURE),
        makeRule(interleave(pattern, C), [D_any], GLYPH_CAPTURE),
        // Rightmost capture initiates right-to-left cascade
        makeRule(interleave(pattern, C), [], GLYPH_IGNORE_CAPTURE)
    ];

    for (let i = pattern.length - 2; i >= 0; i--) {
        const backtrack = interleave(pattern.slice(0, i + 1), C);
        const lookahead = pattern.slice(i + 1).flatMap(d => [d, I]);
        rules.push(makeRule(backtrack, lookahead, GLYPH_IGNORE_CAPTURE));
    }

    return rules;
}

function buildDateAvoidanceLookup(digitGlyphs, glyphMap) {
    const parsedDigits = digitGlyphs.map(name => ({
        name,
        baseLower: name.split('.')[0].toLowerCase()
    }));

    const digitsFor = (values) => {
        const valStrings = values.map(v => DIGIT_NAMES[v]);
        return parsedDigits.filter(d => valStrings.includes(d.baseLower)).map(d => d.name);
    };

    const D_Y1 = digitsFor([1, 2]);
    const D_M1 = digitsFor([0, 1]);
    const D_D1 = digitsFor([0, 1, 2, 3]);
    const D_any = digitGlyphs;
    const C = [GLYPH_CAPTURE];
    const I = [GLYPH_IGNORE_CAPTURE];

    const yyyymmddPattern = [D_Y1, D_any, D_any, D_any, D_M1, D_any, D_D1, D_any];
    const fourDigitPattern = [D_any, D_any, D_any, D_any];

    const rules = [
        ...buildPatternCascade(yyyymmddPattern, D_any, C, I),
        ...buildPatternCascade(fourDigitPattern, D_any, C, I)
    ];

    return OTLayout.compileLookupAST(8, rules, glyphMap);
}

function buildTerminalPinchingGSUBLookups(glyphMap, digitGlyphs) {
    const sepNames = [GLYPH_SEP, GLYPH_SEP_UNDERSCORE];

    const memoSubstitutions = {};
    const getShiftSubstitutions = (shiftSuffix) => {
        if (memoSubstitutions[shiftSuffix]) return memoSubstitutions[shiftSuffix];
        const substitutions = {};
        digitGlyphs.forEach(digitName => {
            const baseDigit = digitName.split('.')[0];
            const shifted = `${digitName}.${shiftSuffix}`;
            const baseShifted = `${baseDigit}.${shiftSuffix}`;
            if (glyphMap[shifted] !== undefined) {
                substitutions[digitName] = shifted;
            } else if (glyphMap[baseShifted] !== undefined) {
                substitutions[digitName] = baseShifted;
            }
        });
        memoSubstitutions[shiftSuffix] = substitutions;
        return substitutions;
    };

    const memoMappedDigits = {};
    const getMappedDigits = (suffix) => {
        if (memoMappedDigits[suffix]) return memoMappedDigits[suffix];
        const mapped = digitGlyphs
            .map(d => {
                const base = d.split('.')[0];
                return glyphMap[`${d}.${suffix}`] !== undefined ? `${d}.${suffix}` : `${base}.${suffix}`;
            })
            .filter(name => glyphMap[name] !== undefined);
        memoMappedDigits[suffix] = mapped;
        return mapped;
    };

    const rule = (backtrack, lookahead, shiftSuffix) => ({
        backtrack,
        coverage: digitGlyphs,
        lookahead,
        substitutions: getShiftSubstitutions(shiftSuffix)
    });

    return [
        OTLayout.compileLookupAST(8, rule([sepNames, digitGlyphs, digitGlyphs], [], 'rt_1_3'), glyphMap),
        OTLayout.compileLookupAST(8, [
            rule([sepNames, digitGlyphs], [getMappedDigits('rt_1_3')], 'rt_2_3'),
            rule([sepNames, digitGlyphs], [], 'rt_1_2')
        ], glyphMap),
        OTLayout.compileLookupAST(8, rule([sepNames], [], 'rt_1_1'), glyphMap),
        OTLayout.compileLookupAST(8, rule([], [sepNames], 'lf_1_1'), glyphMap),
        OTLayout.compileLookupAST(8, [
            rule([digitGlyphs, digitGlyphs], [getMappedDigits('lf_1_1'), sepNames], 'lf_3_4'),
            rule([], [getMappedDigits('lf_1_1'), sepNames], 'lf_1_2')
        ], glyphMap),
        OTLayout.compileLookupAST(8, [
            rule([digitGlyphs], [getMappedDigits('lf_3_4'), getMappedDigits('lf_1_1'), sepNames], 'lf_1_2'),
            rule([], [getMappedDigits('lf_1_2'), getMappedDigits('lf_1_1'), sepNames], 'lf_1_4')
        ], glyphMap),
        OTLayout.compileLookupAST(8, rule([], [
            getMappedDigits('lf_1_2'),
            getMappedDigits('lf_3_4'),
            getMappedDigits('lf_1_1'),
            sepNames
        ], 'lf_1_4'), glyphMap)
    ];
}

function buildGSUBSpec(glyphMap, options = {}) {
    const digitGlyphs = getDigitGlyphs(glyphMap);
    const digitGlyphIds = digitGlyphs.map(name => glyphMap[name]).filter(id => id !== undefined && id !== -1);
    if (digitGlyphIds.length === 0) {
        throw new Error('No digit glyphs found in font');
    }

    const featuresConfig = Object.assign({ space: FEATURE_DGSP, underscore: FEATURE_CALT }, options.features);

    const captureSubstitutions = {};
    const ignoreSubstitutions = {};
    digitGlyphs.forEach(name => {
        captureSubstitutions[name] = [name, GLYPH_CAPTURE];
        ignoreSubstitutions[name] = [name, GLYPH_IGNORE_CAPTURE];
    });

    const makeSepLookup = (targetSep) => OTLayout.compileLookupAST(8, {
        backtrack: [],
        lookahead: [digitGlyphs, [GLYPH_CAPTURE], digitGlyphs, [GLYPH_CAPTURE], digitGlyphs],
        coverage: [GLYPH_CAPTURE],
        substitutions: { [GLYPH_CAPTURE]: targetSep }
    }, glyphMap);

    const newLookups = [
        OTLayout.compileLookupAST(2, { substitutions: captureSubstitutions }, glyphMap), // 0: L1
        buildDateAvoidanceLookup(digitGlyphs, glyphMap),                                // 1: L_avoid
        makeSepLookup(GLYPH_SEP),                                                       // 2: L2 (space)
        makeSepLookup(GLYPH_SEP_UNDERSCORE),                                            // 3: L2_under
        OTLayout.compileLookupAST(4, { substitutions: captureSubstitutions }, glyphMap), // 4: L3
        OTLayout.compileLookupAST(4, { substitutions: ignoreSubstitutions }, glyphMap)   // 5: L3_ignore
    ];

    const pinchIndices = [];
    if (options.terminal) {
        const pinchLookups = buildTerminalPinchingGSUBLookups(glyphMap, digitGlyphs);
        pinchLookups.forEach(l => {
            pinchIndices.push(newLookups.length);
            newLookups.push(l);
        });
    }

    const featureAssignments = [];
    if (featuresConfig.space) {
        featureAssignments.push([featuresConfig.space, [0, 1, 2, 4, 5, ...pinchIndices]]);
    }
    if (featuresConfig.underscore) {
        featureAssignments.push([featuresConfig.underscore, [0, 1, 3, 4, 5, ...pinchIndices]]);
    }

    return { newLookups, featureAssignments };
}

function buildGPOSSpec(glyphMap, gapSize, options = {}) {
    const digitGlyphs = getDigitGlyphs(glyphMap);
    const digitGlyphIds = digitGlyphs.map(name => glyphMap[name]).filter(id => id !== undefined && id !== -1);
    if (digitGlyphIds.length === 0) return null;

    const sepIds = [];
    if (glyphMap[GLYPH_SEP] !== undefined) sepIds.push(glyphMap[GLYPH_SEP]);
    if (glyphMap[GLYPH_SEP_UNDERSCORE] !== undefined) sepIds.push(glyphMap[GLYPH_SEP_UNDERSCORE]);
    if (sepIds.length === 0) return null;

    const featuresConfig = Object.assign({ space: FEATURE_DGSP, underscore: FEATURE_CALT }, options.features);

    const newLookups = [
        {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: { format: 1, glyphs: digitGlyphIds },
                valueFormat: 1,
                valueRecord: { xPlacement: gapSize }
            }]
        },
        {
            lookupType: 1,
            lookupFlag: 0,
            subtables: [{
                posFormat: 1,
                coverage: { format: 1, glyphs: digitGlyphIds },
                valueFormat: 1,
                valueRecord: { xPlacement: Math.round(gapSize / 2) }
            }]
        },
        {
            lookupType: 8,
            lookupFlag: 0,
            subtables: [{
                backtrackCoverages: [{ format: 1, glyphs: sepIds }],
                inputCoverages: [
                    { format: 1, glyphs: digitGlyphIds },
                    { format: 1, glyphs: digitGlyphIds }
                ],
                lookaheadCoverages: [],
                posLookupRecords: [
                    { sequenceIndex: 0, lookupListIndex: 0 },
                    { sequenceIndex: 1, lookupListIndex: 1 }
                ]
            }]
        }
    ];

    // Note: posLookupRecords above use relative indices 0 and 1; caller shifts by baseIdx when merging.
    const featureAssignments = [];
    if (featuresConfig.space) featureAssignments.push([featuresConfig.space, [2]]);
    if (featuresConfig.underscore) featureAssignments.push([featuresConfig.underscore, [2]]);

    return { newLookups, featureAssignments };
}

module.exports = {
    GLYPH_CAPTURE,
    GLYPH_SEP,
    GLYPH_SEP_UNDERSCORE,
    GLYPH_IGNORE_CAPTURE,
    FEATURE_CALT,
    FEATURE_DGSP,
    DIGIT_NAMES,
    DIGIT_REGEX,
    getDigitGlyphs,
    getTerminalShifts,
    buildGSUBSpec,
    buildGPOSSpec
};
