const fs = require('fs');
const path = require('path');
const { test: base, expect } = require('@playwright/test');

const DEFAULT_OPEN_FONTS = [
  { name: 'sample (Default)', path: 'test_fonts/sample.otf' },
  { name: 'Roboto Regular', path: 'test_fonts/Roboto-Regular.ttf' },
  { name: 'Roboto Regular (WOFF2)', path: 'test_fonts/Roboto-Regular.woff2' },
  { name: 'Roboto Variable Subset (WOFF2)', path: 'test_fonts/roboto-subset.woff2' },
  { name: 'Changa Regular', path: 'test_fonts/Changa-Regular.ttf' },
  { name: 'Fira Sans Medium (WOFF)', path: 'test_fonts/FiraSansMedium.woff' },
  { name: 'sub5', path: 'test_fonts/sub5.ttf' }
];

function hasFixture(relPath) {
  return fs.existsSync(path.resolve(__dirname, '../..', relPath));
}

const test = base.extend({
  page: async ({ page }, use) => {
    page.on('console', msg => {
      console.log(`BROWSER ${msg.type().toUpperCase()}: ${msg.text()}`);
      if (msg.type() === 'error') {
        throw new Error(`Console error in page: ${msg.text()}`);
      }
    });
    page.on('pageerror', err => {
      throw new Error(`Uncaught page error: ${err.stack || err.message}`);
    });
    if (!hasFixture('test_fonts/fonts.json')) {
      await page.route('**/test_fonts/fonts.json', route =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(DEFAULT_OPEN_FONTS)
        })
      );
    }
    await use(page);
  }
});

module.exports = { test, expect, DEFAULT_OPEN_FONTS, hasFixture };
