const fs = require('fs');
const { chromium } = require('@playwright/test');

const useSystemChrome = !fs.existsSync(chromium.executablePath()) && fs.existsSync('/usr/bin/google-chrome');

module.exports = {
  testDir: './tests/e2e',
  workers: 1,
  webServer: {
    command: 'python3 -m http.server 3001',
    port: 3001,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    headless: true,
    browserName: 'chromium',
    ...(useSystemChrome ? { channel: 'chrome' } : {}),
  },
};
