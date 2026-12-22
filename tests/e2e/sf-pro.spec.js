const { test, expect, hasFixture } = require('./helpers.js');

test('SF Pro Ultralight font loads and GROUPS digits', async ({ page }) => {
  test.skip(!hasFixture('tests/fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-display_ultralight.ttf'), 'optional proprietary fixture not installed');
  const fontPath = encodeURIComponent('tests/fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-display_ultralight.ttf');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=1`);
  
  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');
  
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED');
  console.log('SF PRO CANVAS LOG:\n', await canvasLog.textContent());
  // This should contain the PASSED message (grouping works)
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});
