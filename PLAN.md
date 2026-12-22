# ThousandType Project Plan

This document tracks planned improvements, roadmap phases, and known bugs.

## Phase 1: Core Engine & Test Harness (Completed)
- [x] Implement GSUB/GPOS compiling in pure JS (`digitgrouper.js`).
- [x] Implement browser-based test harness for dynamic patching and E2E verification.
- [x] Resolve CFF font serialization performance bottle-necks via `_rawCharstring` caching (down from ~9s to ~80ms).
- [x] Fix script-specific `calt` GSUB resolution bug across multiple language scripts.
- [x] Add E2E fast-fail Playwright tests on browser console errors.
- [x] **TrueType Binary Patching (Metrics & Performance Fix)**:
  - Avoid full CFF serialization (`font.toArrayBuffer()`) inside `opentype.js` which discards TTF hinting tables (`fpgm`, `prep`, `cvt `, `gasp`), causing the vertical height discrepancy bug.
  - Build a lightweight TTF binary patcher in JS to manually append new empty separator glyphs (`thsp.capture3`, `thsp.sep3`) to `glyf`/`loca` tables, update `hmtx`/`maxp`/`post`, and inject the compiled GSUB table directly into the original TTF buffer.
  - This preserves the original TTF format, keeps 100% of hinting intact, and reduces patch execution time to <50ms.
- [x] **GSUB Writer Refactoring (Code Quality)**:
  - Refactor the binary writers in `digitgrouper.js` (like `writeGSUBLookupType2`, `writeGSUBLookupType4`, etc.) to use a shared `writeOffsetList` and `writeSingleOffset` helper.
  - This removes duplicate offset-writing logic and makes the compiler declarative and less prone to offset bugs.
- [x] **Test Suite Consolidation (Code Quality)**:
  - Consolidate all non-E2E tests (`test_tdd.js`, `tests/run_tests.js`, `tests/metrics.test.js`, `tests/patch-failures.test.js`) into `tests/unit/` using the native Node.js test runner (`node --test`).
  - Consolidate Playwright E2E tests under `tests/e2e/`, moving specs (`font-features.spec.js`, `new-york.spec.js`, `sf-pro.spec.js`) and sharing standard page console/error handlers to avoid duplicated setup.
  - Simplify package.json scripts to have clean `pnpm test` and `pnpm test:e2e` separation.

## Phase 2: Roboto Family Patching & Spacing Diagnostics (Completed)
- [x] **Fix Roboto Fonts Grouping/Size Bug**:
  - Investigate why Roboto family fonts (`Roboto-Black.ttf` through `Roboto-ThinItalic.ttf`) fail binary patching and shrink (falling back to CFF path).
  - Write unit tests in `tests/unit/roboto.test.js` to reproduce.
  - Implement a fix in `digitgrouper.js` to support these fonts in `patchTTFBinary`.
- [x] **Improve Test Harness for Spacing/Kerning Checks**:
  - Refactor `test-harness.html` bulk test mode to stack Original and Patched text vertically (aligned character-by-character) instead of side-by-side.
- [x] **Improve Test Harness Layout & Bulk Test Grid**:
  - Move DOM verification panel to top-left, Canvas 2D panel to top-right.
  - Make Interactive Test Area a single column spanning full width below them.
  - Refactor Bulk results container to display in two parallel columns.
  - Pre-populate all font names in the bulk results grid first so progress is visible.
- [x] **Fix Bulk Test Width Diff Bug**:
  - Resolve issue where width diff was always showing as 0px in the new two-column grid layout due to CSS grid item stretching.
- [x] **Parallelize Bulk Test via Web Workers**:
  - Run font patching in a Web Worker pool of up to 8 workers and load/measure in parallel, reducing full bulk test execution time from >60s (timing out) to ~10-30s.
- [x] **Code Simplification of `digitgrouper.js`**:
  - [x] Run Code Simplifier subagents to identify reuse, quality, and efficiency improvements.
  - [x] Review the synthesized proposal.
- [x] **Implement Test Coverage Upgrades**:
  - [x] Add `tests/unit/cff-patcher.test.js` (Verify structural changes in CFF/OTF fonts)
  - [x] Add `tests/unit/error-handling.test.js` (Sync WOFF2 throw, invalid tag lengths, no-digit fonts)
  - [x] Add `tests/unit/custom-options.test.js` (Verify disabling space/underscore grouping)
  - [x] Add `tests/unit/gsub-fallback.test.js` (Verify GSUB merge failure fallback path)
  - [x] Update `test-harness.html` to support options via query parameters
  - [x] Add `tests/e2e/custom-features.spec.js` (Verify custom options in E2E harness)
- [x] **Implement Grizz Refactor Plan**:
  - [x] Eliminate prototype pollution of `opentype.Font.prototype.toTables`
  - [x] Optimize `BinaryWriter` allocations with pre-allocated TypedArray buffer
  - [x] Modernize to ES Modules (drop UMD wrapper)
  - [x] Refactor `patchFont` and `buildDigitGroupingGSUBTable` for better maintainability.
- [x] **Implement Monospace Detection**:
  - [x] Add `isFontMonospaced` programmatic check (checking "iIlW" glyph widths) and integrate with layout engine fallback gap sizing

## Phase 3: Core Engine Robustness & Monospace (Completed)
- [x] **Monospace / Terminal Grouping Support (Pinching)**:
  - [x] Implement dynamic monospace detection by checking `iIlW` glyph widths.
  - [x] Implement GPOS single positioning (xPlacement shifts) for browser-based monospace fonts to pinch digits without duplicating glyphs.
  - [x] Implement GSUB-based terminal mode: duplicate glyphs, apply horizontal translation transform matrices to digit outline contours, and swap them via contextual lookups to preserve character cell constraints in terminal emulators.
- [x] **Fix monospace underscore separator width**:
  - Ensure `thsp.sep3_underscore` has zero advance width in patched monospace fonts (CFF and TTF).
- [x] **Fix monospace underscore separator overlap (scale outline)**:
  - Scale underscore outline horizontally to fit in the pinched gap (CFF path and TTF composite path).
- [x] **Refactor: Split Monospace Logic into separate file (`monospace.js`)**:
  - Extract GPOS compiler and monospace layout helpers to `monospace.js`.
- [x] **Port date avoidance (ignore 8-digit patterns matching `YYYYMMDD`)**
- [x] **Expand Test Coverage**:
  - Add test cases for clashing feature options (e.g. both space and underscore on `calt`), WOFF2 decompression failure fallback, and GSUB v1.1 table merging.

## Phase 4: Chrome Extension Integration (Completed)
- [x] **Bundling**: Convert `digitgrouper.js` and `monospace.js` into a web-safe bundle compatible with Chrome Extensions (using esbuild).
- [x] **Content Script Injection (Page-level interception)**:
  - [x] Inject a content script at `document_start`.
  - [x] Monkeypatch `window.FontFace` API to intercept programmatic font loading, fetch and patch them via background script messaging.
  - [x] Scan `document.styleSheets` for `@font-face` rules, fetch original fonts via background script, patch them, and rewrite CSS rules using Blob URLs.
  - [x] Implement `MutationObserver` on `<head>` to detect newly injected stylesheets.
  - [x] Monkeypatch `CSSStyleSheet.prototype.insertRule`/`replace`/`replaceSync` to capture dynamically added rules.
- [x] **Background Script**:
  - [x] Handle messages from content script to fetch original fonts (CORS bypass).
  - [x] Patch fonts using the bundled `DigitGrouper` and return them as data/blob URLs or ArrayBuffers.
- [x] **Caching**: Implement URL-based caching using `IndexedDB` in the extension's background script to store patched font buffers, avoiding re-patching on every page load.

## Phase 5: Refinements & Bug Fixes
- [x] **Harden extension boundaries and test portability**:
  - [x] Prevent page-forged messages from using the extension as an arbitrary cross-origin fetch proxy.
  - [x] Preserve `ArrayBufferView` byte ranges when patching programmatic fonts.
  - [x] Scope cached fonts by normalized patch options and patcher version.
  - [x] Mark compatibility tests that require unavailable proprietary font fixtures as supplemental skips.
- [x] **Reject truncated or out-of-bounds SFNT table directories safely**:
  - Validate the complete table-record directory and every referenced table range before binary patching untrusted font data.
- [x] **Avoid grouping 4-digit years**:
  - Implement GSUB rules to detect and avoid grouping 4-digit numbers in the 1000-2999 range when they appear in isolation.
- [x] **Fix Roboto / default feature caching collision**:
  - Force `calt` and `dgsp` features globally in the injected overrides stylesheet to bypass browser font shaper caching issues.
  - Standardize renaming of internal font family (`<Family> TT`) and PostScript name (`<Family>-TT-<Style>`) to resolve layout engine font matching conflicts.
- [x] **Variable Font Support (`gvar` table patching & metrics stripping)**:
  - Resolve silent outline rendering failure on corporate pages (caused by browser out-of-bounds crashes when searching for variation data of newly added glyph indices).
  - Patch the `gvar` table to update `glyphCount`, append empty offsets, and align `sharedTuplesOffset` and `glyphVariationDataArrayOffset`.
  - Strip variable metrics tables (`HVAR`, `MVAR`, `VVAR`) to prevent layout-level metrics crashes.
- [x] **Fix 16.16 Fixed-Point Overflow in STAT Table Serialization**:
  - Fix `getFixed` parsing division in `opentype.js` (`/ 65536` instead of `/ 65535`) and `MAX_16_16` constant bounds (`0x7fffffff / 65536`).
  - Rebuild opentype.js and extension bundles to fix font patching on fonts with STAT tables (e.g. Google Sans).
- [x] **Fix `uint16` `LookupList` Offset Overflow in `mergeLookupList` (ChromaType GSUB/`calt` regression)**:
  - For fonts whose `GSUB` `LookupList` exceeds 64 KB (all 6 ChromaType presets are 67–117 KB), appending new lookup tables at the end wrapped their `Offset16` entries modulo `65536`. On `Source Code Pro`, `IBM Plex Mono`, and `Roboto Mono`, the wrapped offsets landed in valid-looking lookup records whose subtable arrays failed HarfBuzz validation and dropped the entire `GSUB` table.
  - Place new lookup tables immediately after the `LookupList` offset array and before the opaque original block whenever appending would overflow `uint16`, preserving logical lookup index order and throwing explicitly if neither layout fits in `uint16`.

## Phase 6: Test Suite Fortification & Simplification Prep
- [x] Fix double-reversed backtrack order in YYYYMMDD date avoidance (`makeAvoidRuleLTR` in `digitgrouper.js`), caught by HarfBuzz shaping tests.
- [x] Add real OpenType shaping tests via `harfbuzzjs` across proportional TTF/CFF/WOFF1/WOFF2/Variable, monospace GPOS, and terminal GSUB modes.
- [x] Add open-font & synthetic monospace test coverage while preserving all Mac/proprietary compatibility tests.
- [x] Close coverage gaps (`monospace.js`, `gvar` long offsets, GSUB v1.1, no-GSUB/no-GPOS TTFs, `writer-utils.js`, corrupt WOFF2, clashing features, and `extension/src/*`).
- [x] Consolidate unit tests & shared SFNT helpers and speed up runtime.
- [x] Fix Playwright E2E harness and specs on clean checkouts while preserving Mac/srcfonts E2E specs.

## Phase 7: Deep-Module Simplification
- [x] Extract `src/sfnt.js` (deep SFNT container, `BinaryWriter`, unified `rewrite()`, offset helpers) replacing 3 separate SFNT reassemblers.
- [x] Extract `src/ot-layout.js` (unified GSUB/GPOS binary compiler, opaque lookup merger, feature registration, and fallback).
- [x] Extract `src/grouping-rules.js` (pure declarative grouping, avoidance cascade generator, monospace GPOS, and terminal pinching rules).
- [x] Consolidate `src/digitgrouper.js` around `planPatch()` and fast direct `name`-table encoding (dropping 1.1s full-font re-serialization).
- [x] Drop UMD wrappers in `src/`, emit `dist/digitgrouper.js` via `esbuild` alongside `extension/dist/*`, and update `test-harness.html` & `patch-worker.js`.
- [x] Clean up `extension/src/*` (remove leftover WASM/data-URI debug probe, deduplicate base64 & `isIconFont`, reuse IndexedDB connection in `cache.js`).



## Phase 8: Open-Source Release Prep
- [x] Relicense as Apache-2.0 (`LICENSE`, `package.json`).
- [x] Remove non-redistributable Google Sans test font; replace its STAT 0x7fffffff regression test with a synthetic STAT table injected into the OFL Roboto subset.
- [x] **Scrub `test_fonts/googlesans.woff2` from git history** before the repo goes public (`git filter-repo --path test_fonts/googlesans.woff2 --invert-paths`).
- [x] Identify and document provenance of all committed fonts (`test_fonts/LICENSES.md`): `sub5.ttf` is byte-identical to opentype.js's OFL test font; `sample.otf` is an early (2011) Apache-2.0 Roboto CFF build.
- [x] Rewrite README around a single audience (people who read long numbers in the browser *and* terminal), fix WOFF2 example (`recompress`), document options.
- [x] Add `thousandtype` CLI (`bin/thousandtype.js`) for patching terminal/editor fonts; monospace fonts default to terminal mode.
- [x] Add GitHub Actions CI (unit, Playwright E2E, demo build) and a GitHub Pages deploy workflow.
- [x] Add static demo site (`demo/`, `pnpm run build:demo` → `_site/`) with in-browser "patch your own font".
- [ ] Verify the terminal compatibility list in README (iTerm2 w/ ligatures, kitty, WezTerm, Ghostty, VS Code) on real installs.
- [ ] npm packaging: replace `link:` dependency on vendored opentype.js, add `exports`/`files`/types, publish.
- [ ] Chrome Web Store listing (icons, privacy policy, permission justifications, per-site toggle).

## Phase 9: Client-Side Web Studio & Extension Release Pipeline
- [x] Fix `renameFontNames` to also suffix `nameID 3` (`uniqueID`) with `;TT` so patched fonts install side-by-side without OS duplicate-font warnings.
- [x] Replace initial `demo/` prototype with a linearized editorial client-side web studio (`web/` → `site/` via `pnpm run build`) with split live `<textarea>` hero, 6 OFL monospace + 2 proportional presets, drag-and-drop custom `.ttf`/`.otf`/`.woff`/`.woff2` patching in a Web Worker, lazy-loaded decompress-only `wawoff2` (`site/woff2.js`), per-app terminal/editor setup tabs, and live Chrome Extension `Roboto` preview.
- [x] Update GitHub Pages (`.github/workflows/pages.yml`) and CI (`.github/workflows/ci.yml`) workflows to build `site/` and verify extension packaging.
- [x] Add extension packager (`tools/pack-extension.js`), zero-dep CWS API v2 publisher (`tools/publish-cws.js`), unit tests, and tag-triggered release + OIDC CWS publishing workflow (`.github/workflows/release-extension.yml`).
- [x] Add Playwright E2E coverage (`tests/e2e/webapp.spec.js`) verifying hero comparison, HarfBuzz shaping of downloaded `.ttf`, proportional UI adaptation, custom uploads, icon-font rejection, and fetch-failure race recovery.
- [x] Make `patchFont` idempotent so already-patched fonts (including `post` v3.0 fonts without glyph names) are returned untouched instead of double-patched by the extension or CLI.
- [x] Fix desktop row-wrap layout shift on `#hero-copy-proof-btn` (grid-stacked idle/copied labels) and add full open-source Lineage band (Tristan Hume, sh1boot's two repos + post, Paul's two repos).
- [x] Add paired 1200×630 Open Graph / Twitter social preview card (`web/og-image.png`) and matched sibling cross-link callout to ChromaType (and mirror on ChromaType pointing to `paulirish.github.io/ThousandType/`).

### Known bugs
- [ ] **8-digit round numbers treated as dates**: the `YYYYMMDD` avoidance pattern (`[12]ddd[01]d[0-3]d`) also matches numbers like `10000000` / `12500000`, which are then left ungrouped. Needs month 01–12 / day 01–31 validation in `buildDateAvoidanceLookup`. Reproduced by a skipped test in `tests/unit/shaping.test.js`.
