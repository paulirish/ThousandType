import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';

import { unhex, unhexArray } from './temp_testutil.mjs';
import gsub from '../submodules/opentype.js/src/tables/gsub.mjs';
import gpos from '../submodules/opentype.js/src/tables/gpos.mjs';
import gdef from '../submodules/opentype.js/src/tables/gdef.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, '..');

function hex(bytes) {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function cleanUndefined(obj) {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }
    if (Array.isArray(obj)) {
        return obj.map(cleanUndefined);
    }
    const clean = {};
    for (const key of Object.keys(obj)) {
        if (obj[key] !== undefined) {
            clean[key] = cleanUndefined(obj[key]);
        }
    }
    return clean;
}

function parseLookup(tableModule, lookupType, subTableHex) {
    const headerHex = '00010000000A000C000E0000000000010004' + 
                      lookupType.toString(16).padStart(4, '0') + 
                      '000000010008';
    
    const fullHex = headerHex + subTableHex;
    const data = unhex(fullHex);
    const parsed = tableModule.parse(data);
    if (!parsed || !parsed.lookups || !parsed.lookups[0]) {
        console.log("Failed parsing table hex:", fullHex);
        console.log("Parsed result:", parsed);
    }
    return parsed.lookups[0].subtables[0];
}

function makeLookup(tableModule, lookupType, subtableData) {
    const fullTable = {
        version: 1,
        scripts: [],
        features: [],
        lookups: [{
            lookupType: lookupType,
            lookupFlag: 0,
            subtables: [subtableData]
        }]
    };
    const compiledBytes = tableModule.make(fullTable).encode();
    // The subtable starts at 0x1a offset in our standard lookup wrapper structure
    return compiledBytes.slice(0x1a);
}

async function run() {
    const fixturesPath = path.join(workspaceRoot, 'tests/fixtures/layout_test_fixtures.json');
    const fixtures = JSON.parse(fs.readFileSync(fixturesPath, 'utf8'));

    console.log(`Running ${fixtures.length} layout test fixtures against submodules/opentype.js...`);

    let passed = 0;
    let failed = 0;

    for (const fixture of fixtures) {
        const { table, testName, type, subtableOnly, lookupType } = fixture;
        const tableModule = table === 'gsub' ? gsub : (table === 'gpos' ? gpos : gdef);

        try {
            if (type === 'parse') {
                if (subtableOnly) {
                    const parsedSubtable = parseLookup(tableModule, lookupType, fixture.inputHex);
                    assert.deepEqual(cleanUndefined(parsedSubtable), fixture.expected);
                } else {
                    const parsedTable = tableModule.parse(unhex(fixture.inputHex));
                    assert.deepEqual(cleanUndefined(parsedTable), fixture.expected);
                }
            } else if (type === 'write') {
                if (subtableOnly) {
                    const compiledBytes = makeLookup(tableModule, lookupType, fixture.input);
                    const compiledHex = hex(compiledBytes);
                    assert.equal(compiledHex, fixture.expectedHex);
                } else {
                    const compiledBytes = tableModule.make(fixture.input).encode();
                    const compiledHex = hex(compiledBytes);
                    assert.equal(compiledHex, fixture.expectedHex);
                }
            }
            passed++;
        } catch (e) {
            console.error(`FAIL: "${testName}"`);
            console.error(`  Error: ${e.message}`);
            if (e.actual && e.expected) {
                console.error(`  Actual:   ${JSON.stringify(e.actual)}`);
                console.error(`  Expected: ${JSON.stringify(e.expected)}`);
            }
            failed++;
        }
    }

    console.log(`\nResults: ${passed} passed, ${failed} failed.`);
    if (failed > 0) {
        process.exit(1);
    }
}

run().catch(console.error);
