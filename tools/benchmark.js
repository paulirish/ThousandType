const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const DigitGrouper = require('../src/digitgrouper.js');

const FONTS = [
    { name: 'Roboto Black (TTF)', path: 'tests/fonts/srcfonts/Roboto-Black.ttf', async: false },
    { name: 'Droid Sans Mono (TTF Mono)', path: 'tests/fonts/srcfonts/DroidSansMono.ttf', async: false },
    { name: 'SF Mono Regular (CFF OTF)', path: 'tests/fonts/srcfonts/SF Mono/SF-Mono-Regular.otf', async: false },
    { name: 'Roboto Regular (WOFF2, No Recompress)', path: 'tests/fonts/Roboto-Regular.woff2', async: true, options: { recompress: false } },
    { name: 'Roboto Regular (WOFF2, Forced Recompress)', path: 'tests/fonts/Roboto-Regular.woff2', async: true, options: { recompress: true } }
];

const ITERATIONS = 10;

async function runBenchmark() {
    console.log(`=== Starting ThousandType Font Patching Benchmark (${ITERATIONS} iterations per font) ===\n`);
    
    const results = [];

    for (const fontConfig of FONTS) {
        const fullPath = path.resolve(__dirname, '..', fontConfig.path);
        if (!fs.existsSync(fullPath)) {
            console.warn(`[Warning] Font file not found, skipping: ${fontConfig.path}`);
            continue;
        }

        const buffer = fs.readFileSync(fullPath);
        const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
        const sizeKB = (arrayBuffer.byteLength / 1024).toFixed(1);

        console.log(`Benchmarking ${fontConfig.name} (${sizeKB} KB)...`);

        // Warmup run to trigger JIT optimization
        if (fontConfig.async) {
            await DigitGrouper.patchFontAsync(arrayBuffer.slice(0), fontConfig.options || {});
        } else {
            DigitGrouper.patchFont(arrayBuffer.slice(0), fontConfig.options || {});
        }
        
        // Clear performance measures from the warmup
        performance.clearMeasures();

        const runs = {
            decompress: [],
            parse: [],
            tables: [],
            binaryPatch: [],
            innerPatch: [],
            compress: [],
            fallbackSerial: [],
            total: []
        };

        for (let i = 0; i < ITERATIONS; i++) {
            performance.clearMeasures();
            
            const start = performance.now();
            if (fontConfig.async) {
                await DigitGrouper.patchFontAsync(arrayBuffer.slice(0), fontConfig.options || {});
            } else {
                DigitGrouper.patchFont(arrayBuffer.slice(0), fontConfig.options || {});
            }
            const end = performance.now();
            runs.total.push(end - start);

            // Retrieve measures populated by digitgrouper's internal performance logging
            const measures = performance.getEntriesByType('measure');
            measures.forEach(m => {
                if (m.name === 'patchFontAsync:decompress') runs.decompress.push(m.duration);
                if (m.name === 'patchFont:parse') runs.parse.push(m.duration);
                if (m.name === 'patchFont:tables') runs.tables.push(m.duration);
                if (m.name === 'patchFont:binaryPatch') runs.binaryPatch.push(m.duration);
                if (m.name === 'patchFontAsync:innerPatch') runs.innerPatch.push(m.duration);
                if (m.name === 'patchFontAsync:compress') runs.compress.push(m.duration);
                if (m.name === 'patchFont:fallbackSerial') runs.fallbackSerial.push(m.duration);
            });
        }

        const getStatString = (arr) => {
            if (arr.length === 0) return 'N/A';
            arr.sort((a, b) => a - b);
            const sum = arr.reduce((s, v) => s + v, 0);
            const avg = sum / arr.length;
            const median = arr[Math.floor(arr.length / 2)];
            return `${avg.toFixed(2)}ms (med: ${median.toFixed(2)}ms)`;
        };

        results.push({
            name: fontConfig.name,
            size: `${sizeKB}KB`,
            decompress: getStatString(runs.decompress),
            parse: getStatString(runs.parse),
            tables: getStatString(runs.tables),
            patchSerial: runs.binaryPatch.length > 0 ? getStatString(runs.binaryPatch) : getStatString(runs.fallbackSerial),
            patchType: runs.binaryPatch.length > 0 ? 'binary' : (runs.fallbackSerial.length > 0 ? 'serial' : 'N/A'),
            compress: getStatString(runs.compress),
            total: getStatString(runs.total)
        });
    }

    // Print beautiful markdown report
    console.log('\n### Benchmark Results Table\n');
    console.log('| Font Target | Size | Decompress (avg) | Parse (avg) | Tables (avg) | Patch/Serial (avg) | Compress (avg) | Total (avg) |');
    console.log('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    results.forEach(r => {
        console.log(`| ${r.name} | ${r.size} | ${r.decompress} | ${r.parse} | ${r.tables} | ${r.patchSerial} (${r.patchType}) | ${r.compress} | ${r.total} |`);
    });
    console.log('\nBenchmark completed successfully.');
}

runBenchmark().catch(err => {
    console.error('Benchmark failed:', err);
});
