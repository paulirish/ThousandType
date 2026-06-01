# Proposal: Test Suite Consolidation & Coverage Expansion

This document proposes a plan to restructure the test suite of the `ThousandType` repository to improve maintainability, developer experience, and test coverage.

---

## 1. Current State Assessment

The repository currently contains a mix of test runners, styles, and configurations:

### Unit & Integration Tests
- **`test_tdd.js` (Root)**: A custom runner using manual assertions and `process.exit(1)` on failure. It tests WOFF2 patching, robust GSUB merging, and custom options using `Roboto-Regular`.
- **`tests/run_tests.js`**: Another custom runner. It executes:
  1. Target GSUB compiler tests: compiles JSON-defined rules (`gsub_type*.json`) using `digitgrouper.writeGSUB` and asserts binary output.
  2. `opentype.js` baseline layout tests: parses and writes GSUB/GPOS tables using `tests/fixtures/layout_test_fixtures.json`.
- **`tests/metrics.test.js`**: A unit test using the native Node.js test runner (`node:test`). It is currently **skipped** (`test.skip`) and aims to verify vertical metrics and hinting table preservation on SF Pro.
- **`tests/patch-failures.test.js`**: A unit test using `node:test` that verifies patching does not crash on `sf-pro-text_semibold-italic.ttf`.

### End-to-End (E2E) Tests
- **Playwright Specs** (`tests/*.spec.js`):
  - `font-features.spec.js`: Verifies different CSS feature selections (`calt`, `dgsp`, `none`) on the test harness page.
  - `new-york.spec.js`: Verifies the New York font loads and works with/without patching.
  - `sf-pro.spec.js`: Verifies SF Pro Ultralight groups digits correctly. **(Currently failing)**.

### Issues with Current Setup
1. **Runner Clash**: The Playwright configuration uses `testDir: './tests'`. Because Playwright's default test file pattern matches `*.test.js`, running `npx playwright test` loads and executes `metrics.test.js` and `patch-failures.test.js`. Because these files use `node:test`, they run as a side-effect during Playwright execution, causing confusing mixed output.
2. **Duplicate/Inconsistent E2E Setup**: Each Playwright spec sets up its own `console` and `pageerror` event listeners. Some fail on console errors, while others just log them.
3. **Implicit Test Execution**: Running `npm test` runs `test_tdd.js` and `tests/run_tests.js`, but ignores `tests/patch-failures.test.js` and `tests/metrics.test.js` unless they are run via Playwright.

---

## 2. Proposed Restructuring Plan

We propose organizing all tests into two distinct directories:
1. `tests/unit/`: Pure Node.js unit and integration tests running on `node:test`.
2. `tests/e2e/`: Browser-based E2E tests running on Playwright.

### Directory Structure After Migration

```
tests/
├── e2e/
│   ├── helpers.js                # Shared Playwright fixtures/hooks
│   ├── font-features.spec.js
│   ├── new-york.spec.js
│   └── sf-pro.spec.js
├── unit/
│   ├── fixtures/
│   │   ├── gsub_type1.json
│   │   ├── gsub_type2.json
│   │   ├── gsub_type4.json
│   │   ├── gsub_type8.json
│   │   └── layout_test_fixtures.json
│   ├── gsub-compiler.test.js     # Ported from run_tests.js (GSUB compiler)
│   ├── layout-fixtures.test.js   # Ported from run_tests.js (opentype.js layout)
│   ├── patch-robustness.test.js  # Ported from test_tdd.js (merging & custom options)
│   ├── patch-failures.test.js    # Existing crash verification
│   ├── metrics.test.js           # Existing vertical metrics preservation
│   └── woff2.test.js             # Ported from test_tdd.js (WOFF2 support)
└── playwright.config.js          # Updated to target tests/e2e/
```

### Action Items

#### Step 1: Consolidate Unit/Integration Tests under `tests/unit/`
- All unit tests will use Node.js's native `node:test` and `node:assert`.
- **`tests/unit/gsub-compiler.test.js`**:
  Rewrite the GSUB compiler test loop from `tests/run_tests.js` into standard `test()` blocks.
- **`tests/unit/layout-fixtures.test.js`**:
  Rewrite the `layout_test_fixtures.json` loop from `tests/run_tests.js` into standard `test()` blocks.
- **`tests/unit/patch-robustness.test.js`**:
  Convert `testRobustMerging()` and `testCustomOptions()` from `test_tdd.js` into native tests.
- **`tests/unit/woff2.test.js`**:
  Convert `testWoff2()` from `test_tdd.js` into native tests.
- Move `gsub_type*.json` and `layout_test_fixtures.json` into `tests/unit/fixtures/` to keep them next to their unit tests.

#### Step 2: Consolidate E2E Tests under `tests/e2e/`
- Move existing `*.spec.js` files to `tests/e2e/`.
- Create **`tests/e2e/helpers.js`** to export a custom `test` wrapper with shared console/pageerror handlers:
  ```javascript
  const { test: base, expect } = require('@playwright/test');

  const test = base.extend({
    page: async ({ page }, use) => {
      page.on('console', msg => {
        if (msg.type() === 'error') {
          throw new Error(`Console error in page: ${msg.text()}`);
        }
      });
      page.on('pageerror', err => {
        throw new Error(`Uncaught page error: ${err.stack || err.message}`);
      });
      await use(page);
    }
  });

  module.exports = { test, expect };
  ```
  This ensures that any uncaught page errors or unexpected console errors fail the tests immediately, while deduplicating 10+ lines of setup from each spec file.

#### Step 3: Update Configurations and Scripts
- Update `playwright.config.js` to change `testDir` to `./tests/e2e`. This prevents Playwright from running native unit tests.
- Simplify `package.json` scripts:
  ```json
  "scripts": {
    "test": "node --test tests/unit/**/*.test.js",
    "test:e2e": "playwright test"
  }
  ```

---

## 3. Coverage Gaps & Suggested New Test Cases

We identified several areas in `digitgrouper.js` that lack test coverage or have edge cases. We propose adding the following tests under `tests/unit/`:

### A. Font Options & Custom Feature Mapping
1. **Disable Space or Underscore Grouping**:
   Test behavior when options explicitly disable one grouping type:
   ```javascript
   DigitGrouper.patchFont(buf, { features: { space: null, underscore: 'calt' } });
   ```
   Verify that:
   - `dgsp` feature is NOT created in the GSUB table.
   - `calt` is created and links only to underscore lookups.
2. **Invalid Feature Tags**:
   Verify that passing an invalid feature tag (e.g., length != 4, non-string) throws a clean error:
   ```javascript
   assert.throws(() => {
       DigitGrouper.patchFont(buf, { features: { space: 'invalidTag' } });
   }, /Invalid OpenType feature tag/);
   ```
3. **Clashing Feature Mapping (Same Feature Tag)**:
   Test mapping both space and underscore to the same tag:
   ```javascript
   DigitGrouper.patchFont(buf, { features: { space: 'calt', underscore: 'calt' } });
   ```
   *Analysis*: If both map to `calt`, the duplicate lookups are filtered out by `digitgrouper.js` (using `.includes()`), resulting in a lookup list of `[l1Index, l2Index, l3Index, l2UnderIndex]`. When executed, `l3Index` (which cleans up `GLYPH_CAPTURE`) will run before `l2UnderIndex` (underscore grouping). This means underscore grouping will never match because its target capture glyph has already been removed.
   *Proposed Test*: Assert that when mapped to the same feature, only the first grouping type works, or add warnings/errors for this conflict.

### B. WOFF2 Edge Cases
1. **Missing `wawoff2` Library**:
   In environments without `wawoff2`, `patchFontAsync` should throw a descriptive error when processing WOFF2.
   *Proposed Test*: Mock `import('wawoff2')` to fail and assert that `patchFontAsync` throws `"wawoff2 is required to patch WOFF2 fonts"`.
2. **Corrupt WOFF2 Buffers**:
   Assert that passing a corrupt/truncated WOFF2 buffer throws a decompression error rather than crashing silently.

### C. GSUB Merging & Fallbacks
1. **No GSUB Table**:
   Verify that patching a font with no GSUB table creates a valid GSUB table containing our digit grouping features.
2. **Existing GSUB but no Target Features**:
   Verify that patching a font with an existing GSUB table but no `calt` or `dgsp` features correctly appends our features and lookups without altering existing ones.
3. **Opaque Lookup Preservation (GSUB v1.1)**:
   Test patching a font that uses GSUB version 1.1 (contains `FeatureVariations` offset). Ensure the parser correctly parses the offsets and does not corrupt the existing features.
4. **GSUB Merge Failure Fallback**:
   `digitgrouper.js` falls back to creating a minimal GSUB table if merging fails:
   ```javascript
   try {
       return writeGSUBTable(...);
   } catch (e) {
       console.warn("Failed to merge existing GSUB. Overwriting with minimal GSUB.", e);
       ...
   }
   ```
   *Proposed Test*: Create a test fixture with a corrupted/malformed GSUB table that causes `writeGSUBTable` to throw. Verify that the fallback triggers successfully and output font is still valid (though existing GSUB rules are lost, the patched features should exist).

---

## 4. Playwright Failures: SF Pro Ultralight

The test `tests/sf-pro.spec.js` currently fails in Chromium because canvas pixel analysis fails to detect digit grouping.
- **Symptom**: Gaps between digits are uniform (`[6, 5, 4, 8, 4, 2, 3, 4]`).
- **Possible Causes**:
  1. The browser is not loading/applying the `dgsp` feature correctly for SF Pro Display Ultralight.
  2. The font has a different glyph mapping that bypasses our GSUB rules (e.g. it doesn't use standard names like `zero`...`nine` or doesn't map them correctly).
  3. The canvas width measurement is skewed by the thinness/slant of the ultralight font, causing pixel analysis to fail.
- **Recommendation**:
  Keep this test in `tests/e2e/sf-pro.spec.js` but investigate whether the failure is a bug in the patcher's GSUB compilation for TrueType/SF Pro or a test harness limitation. We should add additional assertion metrics (such as DOM width verification) which might be more reliable than canvas pixel projections for ultralight/italic fonts.
