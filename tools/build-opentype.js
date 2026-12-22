const { execSync } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

const UPSTREAM_REPO = 'https://github.com/opentypejs/opentype.js.git';
const UPSTREAM_COMMIT = '5d65b6dcfab5115f90d375f8ba6b7942fdaa0138';

async function main() {
  const args = process.argv.slice(2);
  let ref = 'patched';
  let outdir = path.resolve(__dirname, '../third_party/opentype.js/dist');
  let srcDir = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--ref' && args[i + 1]) {
      ref = args[i + 1];
      i++;
    } else if (args[i] === '--outdir' && args[i + 1]) {
      outdir = path.resolve(args[i + 1]);
      i++;
    } else if (args[i] === '--src' && args[i + 1]) {
      srcDir = path.resolve(args[i + 1]);
      i++;
    }
  }

  const patchPath = path.resolve(__dirname, '../third_party/opentype.js/patches.patch');
  const tempRoot = srcDir ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'opentype-build-'));
  const workDir = srcDir || path.join(tempRoot, 'opentype.js');

  try {
    if (!srcDir) {
      console.log(`[build-opentype] Cloning upstream opentype.js (${UPSTREAM_COMMIT.slice(0, 7)})...`);
      execSync(`git clone --quiet "${UPSTREAM_REPO}" "${workDir}"`, { stdio: 'inherit' });
      execSync(`git -C "${workDir}" checkout --quiet "${UPSTREAM_COMMIT}"`, { stdio: 'inherit' });
      if (ref !== 'master') {
        console.log('[build-opentype] Applying third_party/opentype.js/patches.patch...');
        execSync(`git -C "${workDir}" am --quiet "${patchPath}"`, { stdio: 'inherit' });
      }
      execSync(`pnpm --dir "${workDir}" install --frozen-lockfile`, { stdio: 'inherit' });
    }

    console.log('[build-opentype] Compiling opentype.js...');
    execSync(`pnpm --dir "${workDir}" build`, { stdio: 'inherit' });

    console.log(`[build-opentype] Copying built bundles to: ${outdir}`);
    fs.mkdirSync(outdir, { recursive: true });
    fs.copyFileSync(path.join(workDir, 'dist/opentype.js'), path.join(outdir, 'opentype.js'));
    fs.copyFileSync(path.join(workDir, 'dist/opentype.mjs'), path.join(outdir, 'opentype.module.js'));

    console.log('[build-opentype] Build and copy successful!');
  } finally {
    if (tempRoot) {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
