const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

function stripCommentsAndFormatting(content) {
  return content
    .replace(/^\s*\/\/.*$/gm, '') // Strip single-line comments
    .replace(/\r\n/g, '\n')       // Consistent newlines
    .replace(/[ \t]+$/gm, '')     // Strip trailing spaces
    .replace(/\n{2,}/g, '\n\n');   // Strip consecutive blank lines
}

async function main() {
  const cleanRef = 'master'; // Clean upstream branch
  const patchedRef = 'current'; // Compare against whatever is currently in the submodule (committed or uncommitted)

  const files = [
    {
      name: 'opentype.js'
    },
    {
      name: 'opentype.module.js'
    }
  ];

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentype-diff-'));
  const buildScriptPath = path.resolve(__dirname, 'build-opentype.js');

  const cleanOutDir = path.join(tempDir, 'clean');
  const patchedOutDir = path.join(tempDir, 'patched');

  try {
    console.log(`[diff-opentype] Compiling clean upstream (${cleanRef}) into temp directory...`);
    execSync(`node "${buildScriptPath}" --ref "${cleanRef}" --outdir "${cleanOutDir}"`, {
      stdio: 'ignore' // Suppress build output to keep diff output clean
    });

    console.log(`[diff-opentype] Compiling current patched state (${patchedRef}) into temp directory...`);
    execSync(`node "${buildScriptPath}" --ref "${patchedRef}" --outdir "${patchedOutDir}"`, {
      stdio: 'ignore'
    });

    for (const file of files) {
      const cleanFilePath = path.join(cleanOutDir, file.name);
      const patchedFilePath = path.join(patchedOutDir, file.name);

      console.log(`\n=== Diff for ${file.name} (Clean Upstream vs Patched) ===`);

      if (!fs.existsSync(cleanFilePath) || !fs.existsSync(patchedFilePath)) {
        console.error(`Error: Could not find compiled files for ${file.name}.`);
        continue;
      }

      // Read, strip comments, and write to temp paths for diffing
      const cleanBaseContent = stripCommentsAndFormatting(fs.readFileSync(cleanFilePath, 'utf8'));
      const localPatchedContent = stripCommentsAndFormatting(fs.readFileSync(patchedFilePath, 'utf8'));

      const tempCleanPath = path.join(tempDir, `diff-clean-${file.name}`);
      const tempPatchedPath = path.join(tempDir, `diff-patched-${file.name}`);

      fs.writeFileSync(tempCleanPath, cleanBaseContent, 'utf8');
      fs.writeFileSync(tempPatchedPath, localPatchedContent, 'utf8');

      // Use git diff --no-index to generate a nice diff
      try {
        execSync(`git diff --no-index --color "${tempCleanPath}" "${tempPatchedPath}"`, {
          stdio: 'inherit',
          maxBuffer: 10 * 1024 * 1024 // 10MB buffer
        });
        console.log('No changes found.');
      } catch (error) {
        // git diff exits with 1 when there are differences, which execSync throws as an error.
        if (error.status !== 1) {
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
