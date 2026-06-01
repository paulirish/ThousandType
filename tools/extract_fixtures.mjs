import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { capturedAssertions } from './mock_assert.mjs';
import { unhexCalls } from './temp_testutil.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const workspaceRoot = path.resolve(__dirname, '..');

// Global state to track test context
let currentDescribe = '';
let currentIt = '';
let currentTable = '';
let lastMakeInput = null;
let lastParseLookupArgs = null;
let lastMakeLookupArgs = null;

const allFixtures = [];

// Define globals for the spec files
global.describe = function(name, fn) {
    const prevDescribe = currentDescribe;
    currentDescribe = currentDescribe ? `${currentDescribe} > ${name}` : name;
    fn();
    currentDescribe = prevDescribe;
};

global.it = function(name, fn) {
    currentIt = name;
    capturedAssertions.length = 0;
    unhexCalls.length = 0;
    lastMakeInput = null;
    lastParseLookupArgs = null;
    lastMakeLookupArgs = null;

    try {
        fn();
    } catch (e) {
        console.warn(`Spec failed: ${currentDescribe} > ${name}`, e.message);
        return;
    }

    // Process captured assertions
    capturedAssertions.forEach(assertion => {
        const isArray = (v) => Array.isArray(v) || v instanceof Uint8Array || (v && typeof v === 'object' && 'length' in v && typeof v[0] === 'number');
        
        if (assertion.type === 'deepEqual') {
            const { actual, expected } = assertion;
            
            // Let's see if this is a writing assertion or parsing assertion
            const expectedIsArray = isArray(expected);
            const actualIsArray = isArray(actual);
            
            if (expectedIsArray && actualIsArray) {
                // Writing test
                // Let's convert actual/expected to standard array of numbers if they are TypedArrays
                const expectedArr = Array.from(expected);
                const actualArr = Array.from(actual);
                
                let input = lastMakeInput;
                let subtableOnly = false;
                
                if (lastMakeLookupArgs) {
                    input = lastMakeLookupArgs.data;
                    subtableOnly = true;
                }
                
                allFixtures.push({
                    table: currentTable,
                    testName: `${currentDescribe} > ${name}`,
                    type: 'write',
                    subtableOnly,
                    lookupType: lastMakeLookupArgs ? lastMakeLookupArgs.lookupType : undefined,
                    input: input,
                    expectedHex: bytesToHex(expectedArr)
                });
            } else if (!expectedIsArray && !actualIsArray) {
                // Parsing test
                let hexStr = '';
                let subtableOnly = false;
                let lookupType = undefined;
                
                if (lastParseLookupArgs) {
                    hexStr = lastParseLookupArgs.subTableData.replace(/\s+/g, '');
                    subtableOnly = true;
                    lookupType = lastParseLookupArgs.lookupType;
                } else {
                    // Full table parse
                    // Find the last unhex call
                    const lastUnhex = unhexCalls[unhexCalls.length - 1];
                    if (lastUnhex) {
                        hexStr = lastUnhex.input.replace(/\s+/g, '');
                    }
                }
                
                allFixtures.push({
                    table: currentTable,
                    testName: `${currentDescribe} > ${name}`,
                    type: 'parse',
                    subtableOnly,
                    lookupType,
                    inputHex: hexStr,
                    expected: expected
                });
            }
        }
    });
};

global.beforeEach = function(fn) { /* no-op */ };
global.before = function(fn) { fn(); };

function bytesToHex(bytes) {
    return bytes.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// Intercept parseLookup and makeLookup in the global scope
global.interceptParseLookup = function(lookupType, subTableData) {
    lastParseLookupArgs = { lookupType, subTableData };
};

global.interceptMakeLookup = function(lookupType, data) {
    lastMakeLookupArgs = { lookupType, data };
};

// Helper to rewrite spec files and load them
async function extractFromFile(specRelativePath, tableTag) {
    currentTable = tableTag;
    const fullPath = path.join(workspaceRoot, specRelativePath);
    console.log(`Processing ${fullPath}...`);
    let content = fs.readFileSync(fullPath, 'utf8');

    // Rewrite imports
    content = content.replace(/import\s+assert\s+from\s+['"]assert['"];/g, `import assert from './mock_assert.mjs';`);
    content = content.replace(/import\s+\{\s*unhex\s*,\s*unhexArray\s*\}\s+from\s+['"]\.\.\/testutil\.mjs['"];/g, `import { unhex, unhexArray } from './temp_testutil.mjs';`);
    content = content.replace(/import\s+\{\s*unhex\s*\}\s+from\s+['"]\.\.\/testutil\.mjs['"];/g, `import { unhex } from './temp_testutil.mjs';`);
    
    // Rewrite source table import to use workspace submodule path
    content = content.replace(/from\s+['"]\.\.\/\.\.\/src\/tables\/(gsub|gpos|gdef)\.mjs['"]/g, `from '../submodules/opentype.js/src/tables/$1.mjs'`);

    // Rewrite parseLookup and makeLookup definitions to register their arguments
    content = content.replace(/function\s+parseLookup\s*\(\s*lookupType\s*,\s*subTableData\s*\)\s*\{/g, 
        `function parseLookup(lookupType, subTableData) { global.interceptParseLookup(lookupType, subTableData);`);
        
    content = content.replace(/function\s+makeLookup\s*\(\s*lookupType\s*,\s*data\s*\)\s*\{/g, 
        `function makeLookup(lookupType, data) { global.interceptMakeLookup(lookupType, data);`);

    // Write to a temp file in scratch
    const tempFileName = `temp_${path.basename(specRelativePath)}`;
    const tempFilePath = path.join(__dirname, tempFileName);
    fs.writeFileSync(tempFilePath, content, 'utf8');

    try {
        // Dynamically import the temp file to run tests
        const moduleUrl = `file://${tempFilePath}`;
        const mod = await import(moduleUrl);
        
        // Wrap make on the table module if it has one to track make input
        if (mod.default && mod.default.make) {
            const realMake = mod.default.make;
            mod.default.make = function(table) {
                lastMakeInput = table;
                return realMake(table);
            };
        }
    } catch (e) {
        console.error(`Error loading/running ${tempFileName}:`, e);
    } finally {
        // Clean up temp file
        if (fs.existsSync(tempFilePath)) {
            fs.unlinkSync(tempFilePath);
        }
    }
}

async function main() {
    // 1. Wrap the real gsub/gpos/gdef make functions by hooking their imports.
    // Wait, since we are doing dynamic imports, we can import them first and hook them!
    const gsubPath = path.join(workspaceRoot, 'submodules/opentype.js/src/tables/gsub.mjs');
    if (fs.existsSync(gsubPath)) {
        const gsubMod = await import(`file://${gsubPath}`);
        if (gsubMod.default && gsubMod.default.make) {
            const realMake = gsubMod.default.make;
            gsubMod.default.make = function(table) {
                lastMakeInput = table;
                return realMake(table);
            };
        }
    }

    // Run extraction on the spec files
    await extractFromFile('submodules/opentype.js/test/tables/gsub.spec.mjs', 'gsub');
    await extractFromFile('submodules/opentype.js/test/tables/gpos.spec.mjs', 'gpos');
    await extractFromFile('submodules/opentype.js/test/tables/gdef.spec.mjs', 'gdef');

    // Save all extracted fixtures to tests/fixtures/layout_test_fixtures.json
    const fixturesDir = path.join(workspaceRoot, 'tests/fixtures');
    if (!fs.existsSync(fixturesDir)) {
        fs.mkdirSync(fixturesDir, { recursive: true });
    }

    const fixturesPath = path.join(fixturesDir, 'layout_test_fixtures.json');
    fs.writeFileSync(fixturesPath, JSON.stringify(allFixtures, null, 2), 'utf8');
    console.log(`Successfully extracted ${allFixtures.length} test fixtures to ${fixturesPath}`);
}

main().catch(console.error);
