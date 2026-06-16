const WriterUtils = require('../writer-utils.js');
const crypto = require('crypto');

function oldCalcChecksum(data) {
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

function benchmark(fn, data, iterations = 100) {
    const start = process.hrtime.bigint();
    let lastChecksum = 0;
    for (let i = 0; i < iterations; i++) {
        lastChecksum = fn(data);
    }
    const end = process.hrtime.bigint();
    return {
        durationMs: Number(end - start) / 1000000,
        checksum: lastChecksum
    };
}

const data1MB = crypto.randomBytes(1024 * 1024);
const dataUnaligned = crypto.randomBytes(1003);

console.log('--- Benchmarking 1MB Data (500 iterations) ---');
benchmark(oldCalcChecksum, data1MB, 50); // Warmup
benchmark(WriterUtils.calcChecksum, data1MB, 50); // Warmup

const old1MB = benchmark(oldCalcChecksum, data1MB, 500);
const new1MB = benchmark(WriterUtils.calcChecksum, data1MB, 500);

console.log(`Old Implementation: ${old1MB.durationMs.toFixed(2)}ms`);
console.log(`New Implementation: ${new1MB.durationMs.toFixed(2)}ms`);
console.log(`Improvement: ${((old1MB.durationMs - new1MB.durationMs) / old1MB.durationMs * 100).toFixed(2)}%`);

if (old1MB.checksum !== new1MB.checksum) {
    console.error(`ERROR: Checksum mismatch! Old: ${old1MB.checksum}, New: ${new1MB.checksum}`);
}

console.log('\n--- Benchmarking 1003 Bytes (10000 iterations) ---');
const oldUn = benchmark(oldCalcChecksum, dataUnaligned, 10000);
const newUn = benchmark(WriterUtils.calcChecksum, dataUnaligned, 10000);

console.log(`Old Implementation: ${oldUn.durationMs.toFixed(2)}ms`);
console.log(`New Implementation: ${newUn.durationMs.toFixed(2)}ms`);
console.log(`Improvement: ${((oldUn.durationMs - newUn.durationMs) / oldUn.durationMs * 100).toFixed(2)}%`);

if (oldUn.checksum !== newUn.checksum) {
    console.error(`ERROR: Checksum mismatch! Old: ${oldUn.checksum}, New: ${newUn.checksum}`);
}

// Correctness check for various lengths
console.log('\n--- Correctness check for various lengths ---');
for (let len = 0; len < 10; len++) {
    const data = crypto.randomBytes(len);
    const c1 = oldCalcChecksum(data);
    const c2 = WriterUtils.calcChecksum(data);
    if (c1 !== c2) {
        console.error(`Length ${len} mismatch: ${c1} vs ${c2}`);
    } else {
        console.log(`Length ${len}: OK (${c1})`);
    }
}
