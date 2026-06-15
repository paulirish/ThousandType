const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

async function main() {
  const args = process.argv.slice(2);
  let ref = 'current'; // Default to building the current working tree as-is
  let outdir = path.resolve(__dirname, '../third_party/opentype.js/dist');

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--ref' && args[i + 1]) {
      ref = args[i + 1];
      i++;
    } else if (args[i] === '--outdir' && args[i + 1]) {
      outdir = path.resolve(args[i + 1]);
      i++;
    }
  }

  const submodulePath = path.resolve(__dirname, '../submodules/opentype.js');

  if (!fs.existsSync(submodulePath)) {
    console.error(`Submodule path not found: ${submodulePath}`);
    process.exit(1);
  }

  // Get current state of the submodule
  let currentRef = null;
  try {
    const branchName = execSync('git -C "' + submodulePath + '" symbolic-ref --short -q HEAD', { encoding: 'utf8' }).trim();
    currentRef = branchName || execSync('git -C "' + submodulePath + '" rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch (err) {
    currentRef = execSync('git -C "' + submodulePath + '" rev-parse HEAD', { encoding: 'utf8' }).trim();
  }

  const shouldCheckout = ref !== 'current' && ref !== currentRef;
  let didStash = false;

  try {
    if (shouldCheckout) {
      // Check if there are uncommitted changes in the submodule
      const status = execSync('git -C "' + submodulePath + '" status --porcelain', { encoding: 'utf8' }).trim();
      if (status.length > 0) {
        console.log('[build-opentype] Uncommitted changes detected in submodule. Stashing temporarily...');
        execSync(`git -C "${submodulePath}" stash -u -q`);
        didStash = true;
      }

      console.log(`[build-opentype] Temporarily checking out submodule at ref: "${ref}"...`);
      execSync(`git -C "${submodulePath}" checkout -q "${ref}"`);
    } else {
      console.log(`[build-opentype] Building current submodule state (on branch/ref "${currentRef}")...`);
    }

    console.log(`[build-opentype] Compiling opentype.js...`);
    execSync(`pnpm --dir "${submodulePath}" build`, { stdio: 'inherit' });

    console.log(`[build-opentype] Copying built bundles to: ${outdir}`);
    fs.mkdirSync(outdir, { recursive: true });
    
    fs.copyFileSync(
      path.join(submodulePath, 'dist/opentype.js'),
      path.join(outdir, 'opentype.js')
    );
    fs.copyFileSync(
      path.join(submodulePath, 'dist/opentype.mjs'),
      path.join(outdir, 'opentype.module.js')
    );

    console.log('[build-opentype] Build and copy successful!');
  } finally {
    // Restore original state if we changed it
    if (shouldCheckout) {
      console.log(`[build-opentype] Restoring submodule to original ref: "${currentRef}"...`);
      try {
        execSync(`git -C "${submodulePath}" checkout -q "${currentRef}"`);
      } catch (err) {
        console.error(`Warning: Failed to restore submodule to original ref: ${err.message}`);
      }
    }

    if (didStash) {
      console.log('[build-opentype] Restoring stashed changes in submodule...');
      try {
        execSync(`git -C "${submodulePath}" stash pop -q`);
      } catch (err) {
        console.error(`Warning: Failed to restore stashed changes: ${err.message}`);
      }
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
