# ThousandType

**Long numbers, readable.** ThousandType patches fonts so digits render in groups of three,
`1099511627776` → `1_099_511_627_776`, while the text itself stays exactly the same.

![Before and after: the same numbers rendered with and without ThousandType, in a proportional font and in a terminal](docs/images/before-after.png)

**[Try the live demo →](https://paulirish.github.io/thousandtype/)**

## Why

Counting digits in `4831838208` is tedious, whether it's a file size in your terminal, a row
count in a dashboard or a balance on a web page. Inserting separators into the text works
but breaks things: copy-paste, search, parsing, code.

ThousandType moves grouping into the font. It adds OpenType layout rules that draw a small
separator between digit groups at render time. The characters never change, so:

- copy and paste gives you `4831838208`
- <kbd>Ctrl</kbd>+<kbd>F</kbd> for `4831838208` still matches
- screen readers, parsers and your shell see the original digits

People who stare at long numbers usually do it in two places, the browser and the terminal,
so ThousandType covers both.

| Where | How | Effort |
| --- | --- | --- |
| **Browser** | Chrome extension patches web fonts as pages load | Install once |
| **Terminal & editor** | CLI patches your coding font; you install the result | One command per font |
| **Anywhere else** | JS library: `patchFont(buffer)` | A few lines |

## Dynamic grouping & CSS control

Grouping happens **live inside the font shaper**—not as a one-time text transform—so numbers
re-group automatically as you type or as streaming data updates (`1234` → `12_345` →
`123_456` → `1_234_567`), while the underlying characters never change:

![Typing numbers in a terminal: 1–4 digits stay ungrouped, and from the 5th digit onward the number re-groups dynamically from the right on every keystroke](docs/images/typing-demo.gif)

### What gets grouped

- Numbers with **5 or more digits** are grouped in threes from the right: `12345` → `12_345`.
- **Four-digit numbers** stay whole: `2025`, `1969`, `4096`.
- **`YYYYMMDD` date stamps** stay whole: `20251216`.
- Decimals work: `1250000.75` → `1_250_000.75`.
- Icon fonts and fonts without digits are left untouched.

### Toggling styles dynamically in CSS

Because both separator styles are standard OpenType features, you can switch between them—or
turn grouping off for specific elements—live in CSS without re-patching the font:

| Style | Feature | On by default? | Looks like |
| --- | --- | --- | --- |
| Underscore | `calt` | Yes, in browsers, most terminals and editors | `1_000_000` |
| Thin gap | `dgsp` | No, enable with `font-feature-settings` | `1 000 000` |

```css
/* Default: underscores (calt is on automatically) */
.numbers { font-feature-settings: "calt" 1; }

/* Switch to thin gaps dynamically (e.g. per-column, on :hover, or in DevTools) */
.numbers-gap { font-feature-settings: "calt" 0, "dgsp" 1; }

/* Disable grouping for a specific element (e.g. raw IDs or serial numbers) */
.raw-id { font-feature-settings: "calt" 0, "dgsp" 0; }
```

## Browser extension

The extension intercepts web fonts (`@font-face` and `FontFace`), patches them in a
background worker, caches the result and swaps them in. Your system fonts aren't touched.

A Chrome Web Store listing is coming. Until then, load it unpacked:

```bash
git clone https://github.com/paulirish/ThousandType && cd ThousandType
pnpm install
pnpm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and
select the `extension/` folder.

## Terminal & editor

Terminals render with the fonts installed on your machine, so you patch the font file once and
install the result:

```bash
git clone https://github.com/paulirish/ThousandType && cd ThousandType
pnpm install

node bin/thousandtype.js ~/Downloads/JetBrainsMono-*.ttf -o patched/
# ok  JetBrainsMono-Regular.ttf -> patched/JetBrainsMono-Regular-TT.ttf (terminal mode)
# ...
```

1. Install the fonts in `patched/`. They get a `TT` suffix (for example "JetBrains Mono TT"),
   so they install alongside the originals.
2. Select the new family in your terminal or editor settings.
3. Make sure the app applies the font's contextual alternates. Most apps call this
   "ligatures":
   - **VS Code:** `"editor.fontLigatures": true` for the editor; enable ligatures for the
     integrated terminal as well.
   - **iTerm2:** Settings → Profiles → Text → *Use ligatures*.
   - **kitty, WezTerm, Ghostty:** on by default.
   - Terminals that don't shape text at all, like Alacritty, won't show the grouping.

Don't want to install anything? The [web studio](https://paulirish.github.io/thousandtype/#patch)
patches fonts locally in your browser and lets you download the result.

### CLI options

```
thousandtype <font...> [options]

  -o, --out-dir <dir>   Where to write patched fonts (default: next to input)
  -s, --suffix <name>   Family-name suffix (default: "TT")
      --no-rename       Keep the original family name
      --terminal        Force terminal mode
      --no-terminal     Force standard (GPOS) mode for monospace fonts
```

Input can be TTF, OTF, WOFF or WOFF2. WOFF2 input is written out as an installable TTF.

**Terminal mode** is on automatically for monospace fonts. Many terminals ignore GPOS
positioning, or misplace the cursor when it's used. Terminal mode instead swaps digits for
pre-shifted copies of themselves, so every glyph keeps its exact cell width and columns stay
aligned.

## Library

Not on npm yet. For now, use it from a clone.

```js
const fs = require('node:fs');
const { patchFont, patchFontAsync } = require('./src/digitgrouper.js');

// TTF / OTF / WOFF: synchronous
const ttf = fs.readFileSync('Font.ttf');
const patched = patchFont(ttf.buffer.slice(ttf.byteOffset, ttf.byteOffset + ttf.byteLength));
fs.writeFileSync('Font-patched.ttf', Buffer.from(patched));

// WOFF2: async, uses the `wawoff2` WebAssembly decoder.
// Returns an uncompressed TTF unless you pass `recompress: true`.
async function patchWoff2() {
  const woff2 = fs.readFileSync('Font.woff2');
  const input = woff2.buffer.slice(woff2.byteOffset, woff2.byteOffset + woff2.byteLength);
  const out = await patchFontAsync(input, { recompress: true });
  fs.writeFileSync('Font-patched.woff2', Buffer.from(out));
}
```

In the browser, `pnpm run build` produces `dist/digitgrouper.js`, an IIFE that exposes
`window.DigitGrouper`. It expects `opentype.js` (and optionally `wawoff2`) to be loaded as
globals first. See [`test-harness.html`](test-harness.html) for an IIFE example, or
[`web/worker.js`](web/worker.js) for an ESM Web Worker setup.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `terminal` | `false` | Use pre-shifted digit glyphs instead of GPOS for monospace fonts. |
| `renameSuffix` | none | Append to the family/full/PostScript names, e.g. `'TT'`. |
| `features` | `{ space: 'dgsp', underscore: 'calt' }` | OpenType feature tag for each separator style. Set one to `null` to drop that style. |
| `recompress` | `false` | `patchFontAsync` only: re-encode WOFF2 output as WOFF2. |

Also exported: `isFontMonospaced(opentypeFont)` and `isIconFont(name)`.

### CSP note

WOFF2 decoding uses WebAssembly, so strict Content Security Policies (including Chrome
extension MV3 pages) need `'wasm-unsafe-eval'` in `script-src`. `tools/build.js`
post-processes the Emscripten bindings so they also run inside service workers.

## How it works

`opentype.js` can parse fonts but can't write contextual lookups (GSUB type 6, GPOS type 8),
so ThousandType compiles those itself and splices them into the font binary:

1. **Capture.** Every digit is expanded to `digit + marker`.
2. **Avoid.** A contextual cascade neutralizes markers in 4-digit runs and `YYYYMMDD`
   patterns.
3. **Separate.** Chaining-context rules turn the markers at every third position, counted
   from the right, into separator glyphs.
4. **Clean up.** Leftover markers collapse back into their digits.

For TrueType fonts, new glyphs and tables are patched straight into the original binary.
Hinting, metrics and everything else stay byte-for-byte intact, and a typical font takes under
50 ms. CFF fonts fall back to re-serialization through the vendored `opentype.js`.

| Module | Responsibility |
| --- | --- |
| [`src/digitgrouper.js`](src/digitgrouper.js) | Patching pipeline: `patchFont`, `patchFontAsync`, binary TTF patcher |
| [`src/grouping-rules.js`](src/grouping-rules.js) | Declarative grouping, date/year avoidance, monospace GPOS and terminal rules |
| [`src/ot-layout.js`](src/ot-layout.js) | GSUB/GPOS binary compiler, lookup merger, feature registration |
| [`src/sfnt.js`](src/sfnt.js) | SFNT container parsing, `BinaryWriter`, checksums, table rewriting |

**Monospace fonts** get one of two strategies:

- **Standard (GPOS):** a zero-width separator plus GPOS shifts on the neighboring digits.
  Browsers handle this well.
- **Terminal (GSUB):** digits are replaced by pre-shifted alternates (`zero.rt_1_1`, …), so
  advance widths never change and the cell grid and cursor stay aligned.

## Development

```bash
pnpm install
pnpm run build            # builds dist/, extension/dist/, and the web studio in site/
pnpm run pack:extension   # packages extension runtime files into dist/thousandtype-extension.zip
pnpm test                 # unit tests (node:test)
pnpm run test:playwright  # builds, then runs E2E tests (studio, harness, and extension)
```

### Releasing the extension

Pushing a version tag (`vX.Y.Z` matching `extension/manifest.json`) triggers
[`.github/workflows/release-extension.yml`](.github/workflows/release-extension.yml):

1. Builds and validates `extension/`, runs unit tests, and attaches `thousandtype-extension.zip` to a GitHub Release.
2. Optionally uploads and publishes to the Chrome Web Store API v2 via Google Cloud Workload Identity Federation (OIDC, no long-lived refresh tokens) once these GitHub repository variables are configured:
   - `CWS_WIF_PROVIDER`
   - `CWS_SERVICE_ACCOUNT`
   - `CWS_PUBLISHER_ID`
   - `CWS_EXTENSION_ID`

`test-harness.html` is a manual testing page with a bulk mode. Run `pnpm run build`, serve
the repo root (`python3 -m http.server 3001`) and open it.

Some E2E specs exercise proprietary fonts (SF Pro, New York) or a large local corpus. They
skip automatically when those files aren't present in `test_fonts/srcfonts/`.

This project follows red-green TDD. Every bug fix starts with a failing test. See
[AGENTS.md](AGENTS.md) and [PLAN.md](PLAN.md).

## Maintainer Notes: Vendored `opentype.js`

To achieve fast CFF serialization and subroutines support, this repository vendors a custom patched build of `opentype.js` in `third_party/opentype.js/`.

The source of truth for our patches is stored in `third_party/opentype.js/patches.patch` on top of the clean upstream `opentypejs/opentype.js` commit pinned by `submodules/opentype.js` (`master`). Local edits are built from a `patched` branch inside `submodules/opentype.js`; keep the submodule pointer itself pinned to upstream `master` so fresh clones stay fetchable.

### Viewing patches
Inspect `third_party/opentype.js/patches.patch` for the source diff, or print the compiled output diff against clean upstream:
```bash
pnpm run opentype:diff-upstream
```

### Making changes to the fork
1. In `submodules/opentype.js/`, switch to the `patched` branch (on a fresh clone, create it from the pinned upstream commit and replay the saved commits):
   ```bash
   git -C submodules/opentype.js checkout -b patched
   git -C submodules/opentype.js am ../../third_party/opentype.js/patches.patch
   ```
2. Make source edits inside `submodules/opentype.js/` and commit them on `patched`.
3. Export the updated patch file (excluding local pnpm metadata):
   ```bash
   git -C submodules/opentype.js format-patch --stdout --no-numbered --no-signature master..patched -- . ':!pnpm-lock.yaml' ':!pnpm-workspace.yaml' > third_party/opentype.js/patches.patch
   ```
4. Compile and update vendored files in `third_party/`:
   ```bash
   pnpm run opentype:build-patched
   ```
5. Rebuild the browser and extension bundles:
   ```bash
   pnpm run build
   ```
6. (Optional) Temporarily restore `third_party/` to clean upstream for testing:
   ```bash
   pnpm run opentype:build-upstream
   ```
7. Commit `third_party/opentype.js/patches.patch` and the updated files in `third_party/opentype.js/dist/` in the main repo (leave the `submodules/opentype.js` pointer on upstream `master`).

## 🧬 Lineage & credits

Font-based digit grouping has a great lineage:

1. **The original breakthrough — [Tristan Hume](https://thume.ca/) ([Numderline](https://github.com/trishume/numderline), 2019).**
   Staring at nanosecond latencies all day at Jane Street, Tristan wondered if font shaping
   could group numbers everywhere without touching the underlying text. In
   [*Commas in big numbers everywhere: An OpenType adventure*](https://blog.janestreet.com/commas-in-big-numbers-everywhere/),
   he showed that OpenType's Reverse Chaining Contextual Single Substitution (`reversesub`,
   built for Arabic calligraphy) can count digits backwards from the right and visually group
   thousands—and proved it with Numderline.
2. **The second wave — [sh1boot](https://github.com/sh1boot/digitgrouper) (2020–2024).**
   Wanting thin gaps instead of underlines, sh1boot first hacked on a fork of Numderline (and
   explored ideas in [Iosevka #453](https://github.com/be5invis/Iosevka/issues/453)). After
   running into FontForge feature-file crashes and complexity, he started fresh with a second
   version—[**digitgrouper**](https://github.com/sh1boot/digitgrouper)—using FontForge's
   built-in rule generation, GPOS positioning, and a `--terminal` mode with pre-shifted
   glyphs, documented in [*Font-based digit grouping*](https://www.xn--tkuka-m3a3v.dev/thousand-separators-in-font/).
3. **Browser & JS — ThousandType.**
   Brings `digitgrouper`'s OpenType design to pure JavaScript + WebAssembly so fonts can be
   patched on the fly in a Chrome extension (no Python or FontForge needed) as well as via a
   Node CLI for terminal and editor fonts.

**Companion project:** Also check out [ChromaType](https://paulirish.github.io/chromatype/) ([GitHub](https://github.com/paulirish/chromatype)), which uses OpenType `COLR`/`CPAL` + `GSUB` rules to bake zero-JS syntax highlighting for 7 languages directly into monospace fonts.

| Project / Tool | Role |
| --- | --- |
| [trishume/numderline](https://github.com/trishume/numderline) | Original OpenType `reversesub` digit-grouping proof of concept |
| [sh1boot/digitgrouper](https://github.com/sh1boot/digitgrouper) | V2 FontForge patcher, GPOS/GSUB design, `--terminal` mode |
| [opentype.js](https://github.com/opentypejs/opentype.js) | Font parsing & CFF serialization (MIT) |
| [wawoff2](https://github.com/fontello/wawoff2) | WebAssembly WOFF2 decompression/compression |
| [test_fonts/LICENSES.md](test_fonts/LICENSES.md) | Open licenses for all committed test & demo fonts |

## 🏛️ License

[Apache-2.0](LICENSE)
