const { test, expect } = require('./helpers.js');

test('bulk test processes all 257 fonts successfully under 45 seconds', async ({ page }) => {
  // We set a reasonable timeout (e.g. 45s), but we expect it to finish much faster (e.g. ~10-15s)
  test.setTimeout(45000);

  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#run-bulk-test');

  const start = Date.now();
  await page.click('#run-bulk-test');

  await page.waitForSelector('#bulk-results-container', { state: 'visible' });

  // Let's count how many font cards were created
  const cards = page.locator('.bulk-row');
  await expect(cards).toHaveCount(257);

  // We wait until none of the cards have "(Pending)", "(fetching...)", or "(patching...)"
  // We can locate any card that still contains these strings.
  // When no cards match this, all of them are complete!
  const unfinishedCards = page.locator('.bulk-row:has-text("Pending"), .bulk-row:has-text("fetching"), .bulk-row:has-text("patching")');
  
  // Wait until the count of unfinished cards is 0
  await expect(unfinishedCards).toHaveCount(0, { timeout: 40000 });

  const elapsed = Date.now() - start;
  console.log(`Full bulk test of 257 fonts completed in ${(elapsed / 1000).toFixed(1)}s`);

  // Assert that there are no red "failed" texts in card titles
  const failedCards = page.locator('.bulk-row:has-text("failed"), .bulk-row:has-text("error")');
  const failedCount = await failedCards.count();
  if (failedCount > 0) {
    const text = await failedCards.first().innerText();
    console.warn(`Found failed cards. First failed card text:`, text);
  }
  expect(failedCount).toBe(0);
});
