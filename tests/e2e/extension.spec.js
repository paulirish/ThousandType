const { test, expect } = require('@playwright/test');
const path = require('path');
const { chromium } = require('@playwright/test');
const { hasFixture, DEFAULT_OPEN_FONTS } = require('./helpers.js');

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
    if (!hasFixture('tests/fonts/fonts.json')) {
      await context.route('**/tests/fonts/fonts.json', route =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(DEFAULT_OPEN_FONTS)
        })
      );
    }
    context.on('serviceworker', worker => {
      worker.on('console', msg => console.log('SW BROWSER:', msg.text()));
    });
    page = context.pages()[0] || await context.newPage();
    
    // Log console messages from page
    page.on('console', msg => console.log('BROWSER:', msg.text()));
    page.on('pageerror', err => console.error('BROWSER ERROR:', err));
  });

  test.afterEach(async () => {
    if (page) {
      try {
        const logs = await page.evaluate(async () => {
          if (typeof window.__getThousandTypeSWLogs === 'function') {
            return await window.__getThousandTypeSWLogs();
          }
          return null;
        });
        if (logs) {
          console.log("=== SERVICE WORKER LOGS FROM STORAGE ===");
          logs.forEach(log => console.log(`[SW-STORE] [${log.type}]`, log.text));
          console.log("=========================================");
        }
      } catch (e) {
        console.warn("Could not retrieve SW logs in afterEach (likely page closed or context error):", e.message);
      }
    }
    if (context) {
      await context.close();
    }
  });

  test('should patch programmatic FontFace loads', async () => {
    const fontPath = encodeURIComponent('tests/fonts/Roboto-Regular.ttf');
    // Load with patch=0 so the page itself DOES NOT patch it.
    // The extension must intercept and patch it.
    await page.goto(`http://localhost:3001/tests/harness/test-harness.html?font=${fontPath}&patch=0`);
    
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
    
    // Wait for the overrides style tag to be injected
    await page.waitForSelector('style#thousandtype-overrides', { state: 'attached', timeout: 10000 });
    // Wait for all fonts to be loaded
    await page.evaluate(() => document.fonts.ready);
    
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

  test('should patch CSS @font-face rules with WOFF2 source', async () => {
    // Load the custom WOFF2 CSS test page
    await page.goto('http://localhost:3001/tests/e2e/extension-woff2-test.html');
    
    // Wait for the overrides style tag to be injected
    await page.waitForSelector('style#thousandtype-overrides', { state: 'attached', timeout: 30000 });
    // Wait for all fonts to be loaded
    await page.evaluate(() => document.fonts.ready);
    
    // Check fonts status
    const fontStatus = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).map(f => ({
        family: f.family,
        status: f.status,
        src: f.src
      }));
    });
    console.log('Fonts status on page:', fontStatus);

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

  test('should inject global CSS rule to force calt and dgsp features', async () => {
    // Load the CSS test page
    await page.goto('http://localhost:3001/tests/e2e/extension-css-test.html');
    
    // Wait for the overrides style tag to be injected
    const overridesStyle = await page.waitForSelector('style#thousandtype-overrides', { state: 'attached', timeout: 10000 });
    
    // Read the text content of the style tag
    const styleContent = await overridesStyle.textContent();
    console.log('Overrides style content:', styleContent);
    
    // Assert it contains the global CSS rule
    expect(styleContent).toContain('*, pre, code, tt { font-feature-settings: "calt" 1; }');
  });
});
