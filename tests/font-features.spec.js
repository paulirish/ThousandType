const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  page.on('console', msg => {
    if (msg.type() === 'error') {
      throw new Error(`Console error in page: ${msg.text()}`);
    }
  });
  page.on('pageerror', err => {
    throw new Error(`Uncaught page error: ${err.stack || err.message}`);
  });
});

test('digit grouping infrastructure is present', async ({ page }) => {
  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#dom-verification');

  const verificationHeader = await page.locator('#dom-verification h3').innerText();
  expect(verificationHeader).toBe('DOM Measurement Verification (Non-Canvas)');
});

test('calt (Underscores) option works and detects underscores', async ({ page }) => {
  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#dom-verification');
  
  // Select "calt"
  await page.selectOption('#choice', 'calt');
  
  // Check the canvas log
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: Underscores present.');
});

test('dgsp (Spaces) option works and detects space grouping without underscores', async ({ page }) => {
  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#dom-verification');
  
  // Select "dgsp"
  await page.selectOption('#choice', 'dgsp');
  
  // Check the canvas log
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
});

test('Default (no explicit css) option groups by default using calt (underscores)', async ({ page }) => {
  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#dom-verification');
  
  // Select "default"
  await page.selectOption('#choice', 'default');
  
  // Check the canvas log (should be grouped with underscores)
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!');
  await expect(canvasLog).toContainText('Detected: Underscores present.');
});

test('None (explicitly disabled) option does not group', async ({ page }) => {
  await page.goto('http://localhost:3001/test-harness.html');
  await page.waitForSelector('#dom-verification');
  
  // Select "none"
  await page.selectOption('#choice', 'none');
  
  // Check the canvas log
  const canvasLog = page.locator('#canvas-log');
  await expect(canvasLog).toContainText('FAILED: Gaps are uniform. No grouping detected.');
});
