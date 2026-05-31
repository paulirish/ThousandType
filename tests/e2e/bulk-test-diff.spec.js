const { test, expect } = require('./helpers.js');

test('bulk test diffs are non-zero for patched fonts', async ({ page }) => {
  // Increase timeout for this test as bulk testing can take time
  test.setTimeout(60000);

  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#run-bulk-test');

  // Click the run bulk test button
  await page.click('#run-bulk-test');

  // Wait for the bulk results container to be visible
  await page.waitForSelector('#bulk-results-container', { state: 'visible' });

  // Wait for the first card to finish processing.
  // The first card is "sample (Default)".
  // We look for a card that doesn't have "(Pending)", "(fetching...)", or "(patching...)" in its title.
  const firstCardTitle = page.locator('.bulk-row:first-child .font-info');

  // Wait until it doesn't contain pending/fetching/patching
  await expect(firstCardTitle).not.toContainText('Pending');
  await expect(firstCardTitle).not.toContainText('fetching');
  await expect(firstCardTitle).not.toContainText('patching');

  // Now check the diff for the first card
  const firstCardDiff = page.locator('.bulk-row:first-child .width-diff');

  // It should NOT be "Diff: 0px" or "Diff: 0.0px"
  const diffText = await firstCardDiff.innerText();
  console.log('First card diff text:', diffText);

  // We expect it to have a positive width diff because we added spaces/underscores
  // and the test string is "123456789 " which should be grouped.
  // It should also have 0px height difference.
  expect(diffText).not.toContain('W: 0px');
  expect(diffText).not.toContain('W: 0.0px');
  expect(diffText).toContain('H: 0px');
  expect(diffText).not.toContain('N/A');
});
