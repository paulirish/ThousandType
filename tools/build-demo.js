// Assemble the static demo site (GitHub Pages) into _site/.
// Run after `node tools/build.js` so dist/digitgrouper.js exists.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '_site');

const copies = [
  ['demo/index.html', 'index.html'],
  ['demo/demo.css', 'demo.css'],
  ['demo/demo.js', 'demo.js'],
  ['demo/fonts/JetBrainsMono-Regular.ttf', 'fonts/JetBrainsMono-Regular.ttf'],
  ['demo/fonts/JetBrainsMono-OFL.txt', 'fonts/JetBrainsMono-OFL.txt'],
  ['test_fonts/Roboto-Regular.ttf', 'fonts/Roboto-Regular.ttf'],
  ['dist/digitgrouper.js', 'vendor/digitgrouper.js'],
  ['third_party/opentype.js/dist/opentype.js', 'vendor/opentype.js'],
  ['node_modules/wawoff2/build/decompress_binding.js', 'vendor/wawoff2-decompress.js'],
  ['LICENSE', 'LICENSE'],
];

fs.rmSync(OUT, { recursive: true, force: true });
for (const [from, to] of copies) {
  const src = path.join(ROOT, from);
  if (!fs.existsSync(src)) {
    console.error(`Missing ${from}. Did you run \`pnpm install\` and \`pnpm run build\`?`);
    process.exit(1);
  }
  const dest = path.join(OUT, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

console.log(`Demo site written to ${path.relative(process.cwd(), OUT) || OUT}/`);
