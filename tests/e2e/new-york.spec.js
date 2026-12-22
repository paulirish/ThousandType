const { test, expect, hasFixture } = require('./helpers.js');

test('New York font loads and works with patch', async ({ page }) => {
  test.skip(!hasFixture('tests/fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf'), 'optional proprietary fixture not installed');
  // We need to encode the font path
  const fontPath = encodeURIComponent('tests/fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=1`);
  
  // Wait for some time to see if it crashes or loads
  await page.waitForTimeout(2000);
  
  // Check if we got the success message in console or if the page crashed
  // The test-harness.html console.logs: "Successfully parsed patched font with opentype.js!"
  // or "Failed to parse patched font with opentype.js:"
  // And it should load the FontFace.
  
  // We can also check if the canvas test passed if it loaded
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
});

test('New York font loads and works WITHOUT patch', async ({ page }) => {
  test.skip(!hasFixture('tests/fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf'), 'optional proprietary fixture not installed');
  const fontPath = encodeURIComponent('tests/fonts/srcfonts/New York/NewYorkExtraLarge-Regular.otf');
  await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=0`);
  
  await page.waitForTimeout(2000);
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).not.toBeEmpty();
});
