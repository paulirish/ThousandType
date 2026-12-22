const { test, expect, hasFixture } = require('./helpers.js');

test('Roboto Black font loads and GROUPS digits', async ({ page }) => {
  test.skip(!hasFixture('tests/fonts/srcfonts/Roboto-Black.ttf'), 'optional fixture not installed');
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  const fontPath = encodeURIComponent('tests/fonts/srcfonts/Roboto-Black.ttf');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=1`);
  
  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');
  
  const canvasLog = page.locator('#canvas-log');
  // This should contain the PASSED message (grouping works)
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});

test('Roboto Regular font loads and GROUPS digits', async ({ page }) => {
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  const fontPath = encodeURIComponent('tests/fonts/Roboto-Regular.ttf');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=1`);

  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');

  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});

test('Roboto Variable subset font loads and GROUPS digits with visible underscores', async ({ page }) => {
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  const fontPath = encodeURIComponent('tests/fonts/roboto-subset.woff2');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=1&weight=bold`);
  
  // Select "calt"
  await page.selectOption('#choice', 'calt');
  
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: Underscores present.');
});
