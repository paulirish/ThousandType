'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DEFAULT_EXTENSION_DIR = path.resolve(__dirname, '../extension');
const DEFAULT_OUT_FILE = path.resolve(__dirname, '../dist/thousandtype-extension.zip');

function addResourcePaths(targetSet, value) {
  if (!value) return;
  if (typeof value === 'string') {
    targetSet.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) addResourcePaths(targetSet, item);
  } else if (typeof value === 'object') {
    for (const item of Object.values(value)) addResourcePaths(targetSet, item);
  }
}

function collectManifestFiles(manifest) {
  const files = new Set(['manifest.json']);
  addResourcePaths(files, manifest.background?.service_worker);
  addResourcePaths(files, manifest.icons);
  addResourcePaths(files, manifest.action?.default_icon);
  addResourcePaths(files, manifest.action?.default_popup);
  addResourcePaths(files, manifest.options_page);
  addResourcePaths(files, manifest.options_ui?.page);

  for (const cs of manifest.content_scripts || []) {
    addResourcePaths(files, cs.js);
    addResourcePaths(files, cs.css);
  }
  for (const war of manifest.web_accessible_resources || []) {
    addResourcePaths(files, war.resources);
  }

  return Array.from(files).sort();
}

function packExtension(options = {}) {
  const extensionDir = path.resolve(options.extensionDir || DEFAULT_EXTENSION_DIR);
  const outFile = path.resolve(options.outFile || DEFAULT_OUT_FILE);
  const expectedVersion = options.expectedVersion || null;

  const manifestPath = path.join(extensionDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  if (!manifest.version || typeof manifest.version !== 'string') {
    throw new Error(`Invalid or missing "version" in ${manifestPath}`);
  }
  if (expectedVersion && manifest.version !== expectedVersion) {
    throw new Error(
      `Extension manifest version (${manifest.version}) does not match expected version (${expectedVersion})`,
    );
  }

  const files = collectManifestFiles(manifest);
  for (const relPath of files) {
    const absPath = path.resolve(extensionDir, relPath);
    if (!absPath.startsWith(extensionDir + path.sep)) {
      throw new Error(`Manifest file escapes extension directory: ${relPath}`);
    }
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Extension asset missing or empty: ${relPath} (run "pnpm run build" first)`);
    }
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thousandtype-pack-'));
  const tmpZip = path.join(tmpDir, path.basename(outFile));

  try {
    execFileSync('zip', ['-q', '-X', tmpZip, ...files], { cwd: extensionDir });
    fs.copyFileSync(tmpZip, outFile);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const bytes = fs.statSync(outFile).size;
  return { outFile, version: manifest.version, files, bytes };
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.outFile = argv[++i];
    } else if (arg === '--extension-dir' && argv[i + 1]) {
      opts.extensionDir = argv[++i];
    } else if (arg === '--expected-version' && argv[i + 1]) {
      opts.expectedVersion = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

if (require.main === module) {
  const result = packExtension(parseArgs(process.argv.slice(2)));
  console.log(
    `Packed v${result.version} (${result.files.length} files, ${(result.bytes / 1024).toFixed(1)} KB) -> ${result.outFile}`,
  );
}

module.exports = { collectManifestFiles, packExtension };
