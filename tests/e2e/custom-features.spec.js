const { test, expect } = require('./helpers.js');

test.describe('Custom Features Options', () => {
  test('Disable space grouping (space:null) prevents space grouping', async ({ page }) => {
    // Load with space disabled
    await page.goto('http://localhost:3001/tests/harness/test-harness.html?features=space:null');
    await page.waitForSelector('#dom-verification');

    // Try selecting "dgsp"
    await page.selectOption('#choice', 'dgsp');

    // Canvas log should show uniform gaps (failed) because the feature was excluded during patching
    const canvasLog = page.locator('#canvas-log');
    await expect(canvasLog).toContainText('FAILED: Gaps are uniform. No grouping detected.');
  });

  test('Disable underscore grouping (underscore:null) prevents underscore grouping', async ({ page }) => {
    // Load with underscore disabled
    await page.goto('http://localhost:3001/tests/harness/test-harness.html?features=underscore:null');
    await page.waitForSelector('#dom-verification');

    // Try selecting "calt"
    await page.selectOption('#choice', 'calt');

    // Canvas log should show uniform gaps because the feature was excluded
    const canvasLog = page.locator('#canvas-log');
    await expect(canvasLog).toContainText('FAILED: Gaps are uniform. No grouping detected.');
  });

  test('Disable both groupings prevents default grouping', async ({ page }) => {
    // Load with both disabled
    await page.goto('http://localhost:3001/tests/harness/test-harness.html?features=space:null,underscore:null');
    await page.waitForSelector('#dom-verification');

    // Selecting default should also fail to group
    await page.selectOption('#choice', 'default');

    const canvasLog = page.locator('#canvas-log');
    await expect(canvasLog).toContainText('FAILED: Gaps are uniform. No grouping detected.');
  });
});
