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
  },
};
