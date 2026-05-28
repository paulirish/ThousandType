module.exports = {
  testDir: './tests',
  webServer: {
    command: 'npx http-server . -p 3001',
    port: 3001,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    headless: true,
    browserName: 'chromium',
  },
};
