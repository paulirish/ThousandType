#!/usr/bin/env node
'use strict';

// Patch font files on disk so long numbers render grouped (1_000_000).
// Primary use: install the output as your terminal/editor font.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const USAGE = `Usage: thousandtype <font...> [options]

Patch TTF/OTF/WOFF/WOFF2 fonts so long numbers render with digit grouping.
Text is never changed; only the font's rendering is.

Options:
  -o, --out-dir <dir>   Where to write patched fonts (default: next to input)
  -s, --suffix <name>   Family-name suffix so the patched font installs
                        alongside the original (default: "TT")
      --no-rename       Keep the original family name
      --terminal        Force terminal mode (pre-shifted digits, no GPOS)
      --no-terminal     Force GPOS mode for monospace fonts
  -h, --help            Show this help

Monospace fonts default to terminal mode: digit cells keep their exact width,
so it works in terminals that ignore GPOS positioning. Your terminal must apply
the font's contextual alternates ("ligatures"), e.g. kitty, WezTerm, Ghostty,
iTerm2 with ligatures enabled, or VS Code with fontLigatures enabled.

Example:
  thousandtype ~/Library/Fonts/JetBrainsMono-Regular.ttf -o ./patched
  # then install ./patched/JetBrainsMono-Regular-TT.ttf and pick
  # "JetBrains Mono TT" in your terminal's font settings.
`;

const EXT_BY_SIGNATURE = new Map([
    [0x00010000, '.ttf'],
    [0x74727565, '.ttf'], // 'true'
    [0x4F54544F, '.otf'], // 'OTTO'
    [0x774F4646, '.woff'] // 'wOFF'
]);

function quietly(fn) {
    const { log, info } = console;
    console.log = console.info = () => {};
    const restore = () => { console.log = log; console.info = info; };
    try {
        const result = fn();
        if (result && typeof result.then === 'function') {
            return result.finally(restore);
        }
        restore();
        return result;
    } catch (err) {
        restore();
        throw err;
    }
}

function toArrayBuffer(buf) {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

async function patchOne(inputPath, opts, DigitGrouper, opentype) {
    const input = toArrayBuffer(fs.readFileSync(inputPath));

    let terminal = opts.terminal;
    let workingBuffer = input;
    const isWoff2 = new DataView(input).getUint32(0) === 0x774F4632;
    if (isWoff2) {
        const wawoff2 = require('wawoff2');
        workingBuffer = toArrayBuffer(Buffer.from(await wawoff2.decompress(new Uint8Array(input))));
    }

    if (terminal === undefined) {
        const font = opentype.parse(workingBuffer);
        terminal = DigitGrouper.isFontMonospaced(font);
    }

    const options = { terminal };
    if (opts.suffix) options.renameSuffix = opts.suffix;

    // patchFont returns its input buffer untouched when it skips (icon font / no digits).
    const toPatch = workingBuffer.slice(0);
    const output = await quietly(() => DigitGrouper.patchFontAsync(toPatch, options));
    if (output === toPatch) {
        return { inputPath, skipped: true };
    }

    const ext = EXT_BY_SIGNATURE.get(new DataView(output).getUint32(0)) || path.extname(inputPath);
    const stem = path.basename(inputPath, path.extname(inputPath));
    const fileSuffix = opts.suffix ? `-${opts.suffix.replace(/\s+/g, '')}` : '';
    const outDir = opts.outDir || path.dirname(inputPath);
    fs.mkdirSync(outDir, { recursive: true });
    let outPath = path.join(outDir, stem + fileSuffix + ext);
    if (path.resolve(outPath) === path.resolve(inputPath)) {
        outPath = path.join(outDir, `${stem}-patched${ext}`);
    }
    fs.writeFileSync(outPath, Buffer.from(output));
    return { inputPath, outPath, terminal };
}

async function main(argv) {
    let parsed;
    try {
        parsed = parseArgs({
            args: argv,
            allowPositionals: true,
            allowNegative: true,
            options: {
                'out-dir': { type: 'string', short: 'o' },
                suffix: { type: 'string', short: 's', default: 'TT' },
                rename: { type: 'boolean', default: true },
                terminal: { type: 'boolean' },
                help: { type: 'boolean', short: 'h' }
            }
        });
    } catch (err) {
        process.stderr.write(`${err.message}\n\n${USAGE}`);
        return 2;
    }

    const { values, positionals } = parsed;
    if (values.help) {
        process.stdout.write(USAGE);
        return 0;
    }
    if (positionals.length === 0) {
        process.stderr.write(USAGE);
        return 2;
    }

    const DigitGrouper = require('../src/digitgrouper.js');
    const opentype = require('opentype.js');
    const opts = {
        outDir: values['out-dir'],
        suffix: values.rename ? values.suffix : '',
        terminal: values.terminal
    };

    let failures = 0;
    for (const inputPath of positionals) {
        try {
            const res = await patchOne(inputPath, opts, DigitGrouper, opentype);
            if (res.skipped) {
                process.stdout.write(`skip  ${inputPath} (icon font, no digits, or already patched)\n`);
            } else {
                const mode = res.terminal ? 'terminal mode' : 'standard mode';
                process.stdout.write(`ok    ${inputPath} -> ${res.outPath} (${mode})\n`);
            }
        } catch (err) {
            failures++;
            process.stderr.write(`fail  ${inputPath}: ${err.message}\n`);
        }
    }
    return failures ? 1 : 0;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; });
