const { test, expect } = require('./helpers.js');

test('Roboto Black font loads and GROUPS digits', async ({ page }) => {
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  const fontPath = encodeURIComponent('test_fonts/srcfonts/Roboto-Black.ttf');
  await page.goto(`http://localhost:3001/test-harness.html?font=${fontPath}&patch=1`);
  
  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');
  
  const canvasLog = page.locator('#canvas-log');
  // This should contain the PASSED message (grouping works)
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});
