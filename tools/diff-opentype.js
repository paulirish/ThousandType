const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

function stripCommentsAndFormatting(content) {
  // Strip single-line comments, especially those with paths
  return content
    .replace(/^\s*\/\/.*$/gm, '')
    // Strip carriage returns for consistency
    .replace(/\r\n/g, '\n')
    // Strip trailing whitespace
    .replace(/[ \t]+$/gm, '')
    // Strip multiple consecutive blank lines
    .replace(/\n{2,}/g, '\n\n');
}

async function main() {
  const cleanCommit = '5d65b6d';
  const files = [
    {
      name: 'opentype.js',
      localPath: path.resolve(__dirname, '../third_party/opentype.js/dist/opentype.js')
    },
    {
      name: 'opentype.module.js',
      localPath: path.resolve(__dirname, '../third_party/opentype.js/dist/opentype.module.js')
    }
  ];

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentype-diff-'));
  const submodulesPath = path.resolve(__dirname, '../submodules/opentype.js');

  if (!fs.existsSync(submodulesPath)) {
    console.error(`Submodule path not found: ${submodulesPath}`);
    console.error(`Please make sure you have the submodule cloned to generate the clean base.`);
    process.exit(1);
  }

  try {
    console.log(`Extracting clean sources from submodule at commit ${cleanCommit}...`);
    // Extract src directory from cleanCommit ref of submodule
    execSync(`git -C "${submodulesPath}" archive ${cleanCommit} src | tar -x -C "${tempDir}"`);

    console.log('Compiling clean upstream builds using local esbuild...');
    
    // Build UMD version
    const umdFooter = `(function (root, factory) { if (typeof define === 'function' && define.amd)define(factory); else if (typeof module === 'object' && module.exports)module.exports = factory(); else root.opentype = factory(); }(typeof self !== 'undefined' ? self : this, () => ({...opentype,'default':opentype})));`;
    execSync(`npx esbuild "${tempDir}/src/opentype.mjs" --bundle --target=es2018 --format=iife --global-name=opentype --define:DEBUG=false --footer:js="${umdFooter}" --outfile="${tempDir}/opentype.js"`, {
      stdio: 'ignore'
    });

    // Build ESM version
    execSync(`npx esbuild "${tempDir}/src/opentype.mjs" --bundle --target=es2018 --format=esm --define:DEBUG=false --outfile="${tempDir}/opentype.module.js"`, {
      stdio: 'ignore'
    });

    for (const file of files) {
      console.log(`\n=== Diff for ${file.name} (Clean ${cleanCommit} vs Patched) ===`);
      
      if (!fs.existsSync(file.localPath)) {
        console.error(`Local file not found: ${file.localPath}`);
        continue;
      }

      // Read, strip comments, and write to clean temp paths for diffing
      const cleanBaseContent = stripCommentsAndFormatting(fs.readFileSync(path.join(tempDir, file.name), 'utf8'));
      const localPatchedContent = stripCommentsAndFormatting(fs.readFileSync(file.localPath, 'utf8'));

      const tempCleanPath = path.join(tempDir, `clean-${file.name}`);
      const tempPatchedPath = path.join(tempDir, `patched-${file.name}`);

      fs.writeFileSync(tempCleanPath, cleanBaseContent, 'utf8');
      fs.writeFileSync(tempPatchedPath, localPatchedContent, 'utf8');

      // Use git diff --no-index to generate a nice diff
      try {
        const diffOutput = execSync(`git diff --no-index --color "${tempCleanPath}" "${tempPatchedPath}"`, {
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024 // 10MB buffer
        });
        console.log('No changes found.');
      } catch (error) {
        // git diff exits with 1 when there are differences, which execSync throws as an error.
        if (error.status === 1) {
          console.log(error.stdout);
        } else {
          console.error(`Error running git diff: ${error.message}`);
        }
      }
    }
  } finally {
    // Cleanup temp files and directory
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch (err) {
      // Ignore cleanup errors
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
