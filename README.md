# ThousandType (`DigitGrouper`)

ThousandType dynamically augments fonts with digit grouping (thousand separators) using OpenType GSUB and GPOS rules, preserving text content integrity.

## Features

*   **Standalone Library**: Works in Node.js (`src/digitgrouper.js`) and Browser/Worker (`dist/digitgrouper.js` via `pnpm run build`).
*   **Font Format Support**: Supports TTF, OTF, WOFF1, and WOFF2 (via async API).
*   **Font Parsing**: Uses `opentype.js`.
*   **GSUB & GPOS Injection**: Uses GSUB Chaining Contextual Substitution (Type 6) / Multiple Substitution (Type 2) for proportional fonts, and GPOS (Type 8) or shifted GSUB alternates for monospace fonts.
*   **GSUB Alternate Shifting**: Supports monospace layout preservation in terminal/editor environments.
*   **Visual Grouping**: Creates gaps between digit groups (e.g., `1 000 000`) without modifying characters.

## Usage

### TTF / OTF (Synchronous)

```javascript
const { patchFont } = require('./src/digitgrouper.js');
const fs = require('fs');

const buffer = fs.readFileSync('font.ttf').buffer;
const patchedBuffer = patchFont(buffer);
fs.writeFileSync('font_patched.ttf', Buffer.from(patchedBuffer));
```

### WOFF2 (Asynchronous, requires WebAssembly)

WOFF2 support requires `wawoff2` (which uses WebAssembly compiled from C++). Use `patchFontAsync` to handle WOFF2 fonts:

```javascript
const { patchFontAsync } = require('./src/digitgrouper.js');
const fs = require('fs');

async function main() {
    const buffer = fs.readFileSync('font.woff2').buffer;
    const patchedBuffer = await patchFontAsync(buffer);
    fs.writeFileSync('font_patched.woff2', Buffer.from(patchedBuffer));
}
main();
```

## Chrome Extension / CSP Considerations

Because WOFF2 decompression uses WebAssembly (`wawoff2`), environments with strict Content Security Policies (like Chrome Extension manifest V3) require the `wasm-unsafe-eval` CSP directive to load the WebAssembly binary:

```json
  "content_security_policy": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"
  }
```

In the Chrome Extension build script (`extension/build.js`), the Emscripten bindings are post-processed to work cleanly in Service Workers.

## Testing

Run unit tests:

```bash
pnpm test
```

Run Playwright E2E tests (including the Chrome Extension tests):

```bash
pnpm run test:playwright
```

For manual testing, build the browser bundle and serve the directory locally to open `test-harness.html`:

```bash
pnpm run build
python3 -m http.server 3001
```

## Implementation Details

Because `opentype.js` does not write contextual GSUB/GPOS lookups (GSUB Type 6 / GPOS Type 8), the core engine under `src/` constructs and merges them directly:

*   `src/sfnt.js` — SFNT binary container parsing, `BinaryWriter`, checksums, and `SFNT.rewrite()`.
*   `src/ot-layout.js` — Unified GSUB/GPOS binary compiler, opaque lookup merger, and feature registration.
*   `src/grouping-rules.js` — Declarative digit-grouping, date/4-digit avoidance cascades, monospace GPOS, and terminal pinching rules.
*   `src/digitgrouper.js` — Font-patching pipeline (`patchFont`, `patchFontAsync`, `isFontMonospaced`, `isIconFont`) with fast binary TTF patching.

### Monospace & Terminal Positioning Modes

Monospaced fonts require special handling to ensure digit separators do not disrupt the strict grid of character cells:

*   **Standard Monospace (GPOS Shifts)**: When `options.terminal` is false, digit grouping is achieved by injecting a zero-width separator glyph (e.g. `thsp.sep3_underscore` for underscores) and applying **GPOS (Glyph Positioning)** rules to shift the surrounding digits. This is highly efficient and fully supported by web browsers.
*   **Terminal Mode (GSUB Alternate Substitution)**: When `options.terminal` is true, we bypass GPOS. Many terminal emulators (like iTerm2, Alacritty) and text editors (like VS Code or Vim) ignore GPOS positioning shifts or suffer cursor alignment issues if they are applied. Instead, we use **GSUB (Glyph Substitution)** to swap standard digits with pre-shifted alternate glyphs (e.g., `zero.rt_1_1`). The zero-width separator is still drawn, but because cell advances are completely unchanged, the character grid and cursor coordinates remain perfectly aligned.

## Maintainer Notes: Vendored `opentype.js`

To achieve fast CFF serialization and subroutines support, this repository vendors a custom patched build of `opentype.js` in `third_party/opentype.js/`.

The source of truth for our patches is maintained in the Git submodule at `submodules/opentype.js` under the `patched` branch, while clean upstream is on the `master` branch.

### Viewing patches
You can print the exact diff of our custom patches compared to the clean upstream version at any time (even if you have uncommitted edits in the submodule):
```bash
pnpm run opentype:diff-upstream
```

### Making changes to the fork
1. Make any source-level edits inside the submodule directory `submodules/opentype.js/src/` (make sure you are on the `patched` branch!).
2. Compile and update the active vendored package files in `third_party/`:
   ```bash
   pnpm run opentype:build-patched
   ```
3. (Optional) If you want to temporarily disable our patches and restore `third_party/` to clean upstream for testing:
   ```bash
   pnpm run opentype:build-upstream
   ```
4. Commit your source edits in the submodule repository.
5. Commit the updated submodule reference and the updated built files in `third_party/opentype.js/dist/` in the main repository.


