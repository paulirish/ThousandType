const { test: base, expect } = require('@playwright/test');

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
    await use(page);
  }
});

module.exports = { test, expect };
