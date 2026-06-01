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

## Phase 2: Roboto Family Patching & Spacing Diagnostics (Current)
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
- [ ] **Implement Test Coverage Upgrades**:
  - [x] Add `tests/unit/cff-patcher.test.js` (Verify structural changes in CFF/OTF fonts)
  - [x] Add `tests/unit/error-handling.test.js` (Sync WOFF2 throw, invalid tag lengths, no-digit fonts)
  - [x] Add `tests/unit/custom-options.test.js` (Verify disabling space/underscore grouping)
  - [x] Add `tests/unit/gsub-fallback.test.js` (Verify GSUB merge failure fallback path)
  - [x] Update `test-harness.html` to support options via query parameters
  - [x] Add `tests/e2e/custom-features.spec.js` (Verify custom options in E2E harness)
- [ ] **Implement Grizz Refactor Plan**:
  - [ ] Eliminate prototype pollution of `opentype.Font.prototype.toTables`
  - [ ] Optimize `BinaryWriter` allocations with pre-allocated TypedArray buffer
  - [ ] Modernize to ES Modules (drop UMD wrapper)
- [x] **Implement Monospace Detection**:
  - [x] Add `isFontMonospaced` programmatic check (checking "iIlW" glyph widths) and integrate with layout engine fallback gap sizing

## Phase 3: Core Engine Robustness & Monospace (Roadmap)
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
- [ ] **Advanced Capture Rules**:

  - SKIP THIS. ~Port hex number capture (`0x` prefix) with grouping by 4 (e.g. `0x1234_5678`).~
  - SKIP THIS ~Port decimal point capture with grouping by 5 (e.g. `3.14159_26535`) and handle range collision avoidance (`1..10`).~
  - [x] **Port date avoidance (ignore 8-digit patterns matching `YYYYMMDD`)**
- [ ] **Expand Test Coverage**:
  - Add test cases for clashing feature options (e.g. both space and underscore on `calt`), WOFF2 decompression failure fallback, and GSUB v1.1 table merging.

## Phase 4: Chrome Extension Integration (Roadmap)
- [ ] **Bundling**: Convert `digitgrouper.js` into a web-safe bundle compatible with Chrome Extensions (using esbuild/rollup).
- [ ] **Request Interception & Dynamic Injection**:
  - Implement `chrome.declarativeNetRequest` background script to intercept and redirect font requests.
  - Fetch intercepted font buffer.
  - Run `DigitGrouper.patchFontAsync()` in a Web Worker (for non-blocking UI).
  - Inject the patched font via CSS `@font-face` blob overrides.
- [ ] **Generic Monospace Overriding**:
  - Port CORS-safe stylesheet scanner to walk `document.styleSheets` and replace generic `monospace` keywords with the patched monospace font (e.g. `"Roboto Mono"`).
  - Implement a `MutationObserver` on `<head>` to immediately scan and rewrite dynamically injected `<style>` or `<link>` elements.
- [ ] **Caching**: Implement `IndexedDB` cache to store patched font buffers to avoid re-patching on page reload.

