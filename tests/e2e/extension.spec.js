const { test, expect } = require('@playwright/test');
const path = require('path');
const { chromium } = require('@playwright/test');

const pathToExtension = path.resolve(__dirname, '../../extension');

test.describe('ThousandType Chrome Extension', () => {
  let context;
  let page;

  test.beforeEach(async () => {
    context = await chromium.launchPersistentContext('', {
      headless: false, // Chrome extensions are only loaded in headful mode
      args: [
        `--disable-extensions-except=${pathToExtension}`,
        `--load-extension=${pathToExtension}`,
        '--no-sandbox',
        '--disable-setuid-sandbox'
      ]
    });
    page = context.pages()[0] || await context.newPage();
    
    // Log console messages from page
    page.on('console', msg => console.log('BROWSER:', msg.text()));
    page.on('pageerror', err => console.error('BROWSER ERROR:', err));
  });

  test.afterEach(async () => {
    if (context) {
      await context.close();
    }
  });

  test('should patch programmatic FontFace loads', async () => {
    const fontPath = encodeURIComponent('test_fonts/srcfonts/Roboto-Black.ttf');
    // Load with patch=0 so the page itself DOES NOT patch it.
    // The extension must intercept and patch it.
    await page.goto(`http://localhost:3001/test-harness.html?font=${fontPath}&patch=0`);
    
    // Select "dgsp" feature
    await page.selectOption('#choice', 'dgsp');
    
    const canvasLog = page.locator('#canvas-log');
    
    // The extension should have intercepted and patched the font.
    // Let's verify that grouping is PASSED.
    await expect(canvasLog).toContainText('PASSED: Larger gaps detected at grouping positions!', { timeout: 15000 });
    await expect(canvasLog).toContainText('Detected: No underscores (likely space grouping).');
  });

  test('should patch CSS @font-face rules', async () => {
    // Load the custom CSS test page
    await page.goto('http://localhost:3001/tests/e2e/extension-css-test.html');
    
    // Wait for the font to load and render
    await page.waitForTimeout(2000); // Give it some time to fetch, patch, and reload
    
    // Check measurements
    const measurements = await page.evaluate(() => {
      if (typeof window.getMeasurements === 'function') {
        return window.getMeasurements();
      }
      return null;
    });
    
    console.log('Measurements on page:', measurements);
    
    expect(measurements).not.toBeNull();
    // In a patched font, grouped width should be wider than normal width due to space separator glyphs inserted!
    expect(measurements.diff).toBeGreaterThan(5); // At 32px, two space separators will add ~10-20px
  });
});
