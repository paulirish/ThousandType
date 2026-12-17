const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const opentype = require('opentype.js');
const { readFontBuffer, makeMonospaceTTF } = require('./helpers/font-fixtures.js');

const ROOT = path.resolve(__dirname, '../..');
const CLI = path.join(ROOT, 'bin/thousandtype.js');

function run(args) {
    return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
}

function tmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'thousandtype-cli-'));
}

test('CLI: --help prints usage and exits 0', () => {
    const res = run(['--help']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Usage: thousandtype/);
});

test('CLI: no inputs exits non-zero with usage', () => {
    const res = run([]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Usage: thousandtype/);
});

test('CLI: patches a proportional TTF, renames family with TT suffix, writes next to --out-dir', () => {
    const out = tmpDir();
    const res = run([path.join(ROOT, 'test_fonts/Roboto-Regular.ttf'), '--out-dir', out]);
    assert.equal(res.status, 0, res.stderr);

    const outFile = path.join(out, 'Roboto-Regular-TT.ttf');
    assert.ok(fs.existsSync(outFile), `expected ${outFile}; stdout: ${res.stdout}`);
    const font = opentype.parse(readFontBuffer(outFile));
    assert.ok(font.glyphNames.names.includes('thsp.sep3'), 'patched font has separator glyph');
    assert.match(font.names.windows.fontFamily.en, / TT$/);
    assert.doesNotMatch(res.stdout, /\[Perf\]|patchTTFBinary/, 'library debug logging is silenced');
});

test('CLI: monospace fonts default to terminal mode; --no-terminal opts out', () => {
    const dir = tmpDir();
    const monoPath = path.join(dir, 'Mono.ttf');
    fs.writeFileSync(monoPath, Buffer.from(makeMonospaceTTF(readFontBuffer('test_fonts/Roboto-Regular.ttf'), 600)));

    const auto = run([monoPath, '--out-dir', path.join(dir, 'auto')]);
    assert.equal(auto.status, 0, auto.stderr);
    assert.match(auto.stdout, /terminal mode/i);
    const autoFont = opentype.parse(readFontBuffer(path.join(dir, 'auto', 'Mono-TT.ttf')));
    assert.ok(autoFont.glyphNames.names.some(n => /^zero\.rt_/.test(n)), 'terminal mode adds pre-shifted digit glyphs');

    const gpos = run([monoPath, '--no-terminal', '--out-dir', path.join(dir, 'gpos')]);
    assert.equal(gpos.status, 0, gpos.stderr);
    const gposFont = opentype.parse(readFontBuffer(path.join(dir, 'gpos', 'Mono-TT.ttf')));
    assert.ok(!gposFont.glyphNames.names.some(n => /^zero\.rt_/.test(n)), 'GPOS mode has no shifted digit glyphs');
});

test('CLI: --suffix and --no-rename control the family name', () => {
    const dir = tmpDir();
    const input = path.join(ROOT, 'test_fonts/Roboto-Regular.ttf');

    const custom = run([input, '--suffix', 'Grouped', '--out-dir', dir]);
    assert.equal(custom.status, 0, custom.stderr);
    const customFont = opentype.parse(readFontBuffer(path.join(dir, 'Roboto-Regular-Grouped.ttf')));
    assert.match(customFont.names.windows.fontFamily.en, / Grouped$/);

    const plain = run([input, '--no-rename', '--out-dir', path.join(dir, 'plain')]);
    assert.equal(plain.status, 0, plain.stderr);
    const plainFont = opentype.parse(readFontBuffer(path.join(dir, 'plain', 'Roboto-Regular.ttf')));
    assert.equal(plainFont.names.windows.fontFamily.en, 'Roboto');
});

test('CLI: --no-rename without --out-dir does not overwrite the input file', () => {
    const dir = tmpDir();
    const input = path.join(dir, 'Roboto-Regular.ttf');
    fs.copyFileSync(path.join(ROOT, 'test_fonts/Roboto-Regular.ttf'), input);
    const origBytes = fs.readFileSync(input);

    const res = run([input, '--no-rename']);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(fs.readFileSync(input), origBytes, 'input font must remain untouched');
    const outFile = path.join(dir, 'Roboto-Regular-patched.ttf');
    assert.ok(fs.existsSync(outFile), `expected distinct output ${outFile}`);
    const outFont = opentype.parse(readFontBuffer(outFile));
    assert.equal(outFont.names.windows.fontFamily.en, 'Roboto');
});

test('CLI: WOFF2 input is written as an installable TTF', () => {
    const dir = tmpDir();
    const res = run([path.join(ROOT, 'test_fonts/Roboto-Regular.woff2'), '--out-dir', dir]);
    assert.equal(res.status, 0, res.stderr);
    const outFile = path.join(dir, 'Roboto-Regular-TT.ttf');
    assert.ok(fs.existsSync(outFile));
    assert.equal(new DataView(readFontBuffer(outFile)).getUint32(0), 0x00010000);
});

test('CLI: unreadable input reports an error and exits non-zero', () => {
    const res = run([path.join(tmpDir(), 'missing.ttf')]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /missing\.ttf/);
});
