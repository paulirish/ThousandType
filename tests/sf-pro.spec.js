const { test, expect } = require('@playwright/test');

test.beforeEach(({ page }) => {
  page.on('console', msg => {
    console.log(`[PAGE ${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', err => {
    console.error('[PAGE ERROR]', err.stack || err.message);
  });
});

test('SF Pro Ultralight font loads and GROUPS digits', async ({ page }) => {
  const fontPath = encodeURIComponent('test_fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-display_ultralight.ttf');
  await page.goto(`http://localhost:3001/test-harness.html?font=${fontPath}&patch=1`);
  
  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');
  
  const canvasLog = page.locator('#canvas-log');
  // This should contain the PASSED message (grouping works)
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});
