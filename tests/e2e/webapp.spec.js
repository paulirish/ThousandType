const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const { test, expect } = require('./helpers.js');
const { createShaper } = require('../unit/helpers/shaper.js');

const SITE_URL = 'http://localhost:3001/site/';

async function readDownloadBuffer(download) {
  const filePath = await download.path();
  const buf = fs.readFileSync(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

test.describe('ThousandType static web app', () => {
  test('renders split hero editor, font toggle, extension preview, and Fira Code TT without loading WOFF2 WASM', async ({ page }) => {
    const requestedUrls = [];
    page.on('request', (req) => requestedUrls.push(req.url()));

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(SITE_URL);

    await expect(page.locator('#hero-demo')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('#hero-demo')).toHaveAttribute('data-grouped', 'true');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    // Hero shows one live editable textarea with raw ungrouped text + in-place font toggle
    const heroVal = await page.locator('#hero-editor').inputValue();
    expect(heroVal).toContain('1048576');
    expect(heroVal).not.toContain('1_048_576');
    const heroOnFeat = await page.locator('#hero-editor').evaluate((el) => getComputedStyle(el).fontFeatureSettings);
    expect(heroOnFeat).toContain('"calt"');
    expect(heroOnFeat).not.toContain('"calt" 0');

    await page.click('#hero-before-btn');
    await expect(page.locator('#hero-demo')).toHaveAttribute('data-grouped', 'false');
    await expect(page.locator('#hero-before-btn')).toHaveAttribute('aria-pressed', 'true');
    const heroOffFeat = await page.locator('#hero-editor').evaluate((el) => getComputedStyle(el).fontFeatureSettings);
    expect(heroOffFeat).toContain('"calt" 0');

    await page.click('#hero-after-btn');
    await expect(page.locator('#hero-demo')).toHaveAttribute('data-grouped', 'true');
    await expect(page.locator('#hero-after-btn')).toHaveAttribute('aria-pressed', 'true');

    // Clicking the hero copy proof button must not shift button width or wrap .hero-demo-bar
    const beforeCopyBox = await page.evaluate(() => ({
      btnW: Math.round(document.getElementById('hero-copy-proof-btn').getBoundingClientRect().width),
      barH: Math.round(document.querySelector('.hero-demo-bar').getBoundingClientRect().height),
    }));
    await page.click('#hero-copy-proof-btn');
    await expect(page.locator('#hero-copy-proof-btn')).toHaveAttribute('data-copied', 'true');
    const afterCopyBox = await page.evaluate(() => ({
      btnW: Math.round(document.getElementById('hero-copy-proof-btn').getBoundingClientRect().width),
      barH: Math.round(document.querySelector('.hero-demo-bar').getBoundingClientRect().height),
    }));
    expect(afterCopyBox.btnW).toBe(beforeCopyBox.btnW);
    expect(afterCopyBox.barH).toBe(beforeCopyBox.barH);

    // Hero actions link to both primary workflows
    await expect(page.locator('.hero-actions a[href="#extension"]')).toBeVisible();
    await expect(page.locator('.hero-actions a[href="#patch"]')).toBeVisible();

    // Extension section has Load unpacked steps + live Roboto Before/After preview
    await expect(page.locator('#extension')).toContainText('chrome://extensions');
    await expect(page.locator('#ext-preview')).toHaveAttribute('data-grouped', 'true');
    await page.click('#ext-before-btn');
    await expect(page.locator('#ext-preview')).toHaveAttribute('data-grouped', 'false');
    await page.click('#ext-after-btn');
    await expect(page.locator('#ext-preview')).toHaveAttribute('data-grouped', 'true');

    // Patcher defaults to Fira Code TT with single clean download CTA
    await expect(page.locator('#download-btn')).toHaveText('Download Fira Code TT.ttf');
    const editorVal = await page.locator('#editor').inputValue();
    expect(editorVal).toContain('48291040');
    expect(editorVal).not.toContain('48_291_040');

    // Before / After toggle flips font-feature-settings cleanly
    await page.click('#specimen-before-btn');
    await expect(page.locator('#specimen-before-btn')).toHaveAttribute('aria-pressed', 'true');
    const offFeatures = await page.locator('#editor').evaluate((el) => getComputedStyle(el).fontFeatureSettings);
    expect(offFeatures).toContain('"calt" 0');

    await page.click('#specimen-after-btn');
    await expect(page.locator('#specimen-after-btn')).toHaveAttribute('aria-pressed', 'true');
    const onFeatures = await page.locator('#editor').evaluate((el) => getComputedStyle(el).fontFeatureSettings);
    expect(onFeatures).toContain('"calt"');

    // WOFF2 WASM decompressor stays unloaded on normal TTF boot
    expect(requestedUrls.some((u) => u.includes('woff2.js'))).toBe(false);
  });

  test('switches between monospace apps and proportional presets without showing terminal config for proportional fonts', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(SITE_URL);
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    // Per-app install tabs work and collapse hidden panels to 0px
    await expect(page.locator('#snippet-vscode')).toContainText("'Fira Code TT'");
    await page.click('#tab-ghostty');
    await expect(page.locator('#tab-ghostty')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#snippet-ghostty')).toContainText('font-family = Fira Code TT');
    const hiddenPanelHeight = await page.locator('#panel-vscode').evaluate((el) => el.getBoundingClientRect().height);
    expect(hiddenPanelHeight).toBe(0);

    // Switch to proportional Roboto: hides terminal install box, shows proportional note & light specimen
    await page.selectOption('#font-select', 'roboto');
    await expect(page.locator('#download-btn')).toHaveText('Download Roboto TT.ttf');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');
    await expect(page.locator('#specimen-shell')).toHaveAttribute('data-kind', 'prop');
    await expect(page.locator('#install-mono')).toBeHidden();
    await expect(page.locator('#install-intro-mono')).toBeHidden();
    await expect(page.locator('#install-prop')).toBeVisible();
    await expect(page.locator('#install-intro-prop')).toBeVisible();
    await expect(page.locator('#install-prop')).toContainText('Roboto TT is a proportional font');

    // Switch back to monospace Inconsolata: restores terminal install box & updates snippet
    await page.selectOption('#font-select', 'inconsolata');
    await expect(page.locator('#download-btn')).toHaveText('Download Inconsolata TT.ttf');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');
    await expect(page.locator('#install-mono')).toBeVisible();
    await expect(page.locator('#install-intro-mono')).toBeVisible();
    await expect(page.locator('#install-prop')).toBeHidden();
    await expect(page.locator('#install-intro-prop')).toBeHidden();
    await expect(page.locator('#snippet-ghostty')).toContainText('font-family = Inconsolata TT');
  });

  test('downloads valid patched Fira Code TT.ttf verified in HarfBuzz (underscore-only, ligatures intact)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(SITE_URL);
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    const [ttfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#download-btn'),
    ]);
    expect(ttfDownload.suggestedFilename()).toBe('fira-code-tt.ttf');
    const ttfBuf = await readDownloadBuffer(ttfDownload);

    const parsed = opentype.parse(ttfBuf);
    expect(parsed.names.windows.preferredFamily.en).toBe('Fira Code TT');
    expect(parsed.names.windows.uniqueID.en).toContain(';TT');
    expect(parsed.tables.gsub.features.find((f) => f.tag === 'dgsp')).toBeUndefined();
    expect(parsed.tables.gsub.features.find((f) => f.tag === 'calt')).toBeDefined();

    const shaper = await createShaper(ttfBuf);
    expect(shaper.formatShaped('123456789 2026 20260531', ['+calt'])).toBe('123_456_789 2026 20260531');
    const ligNames = shaper.shape('a => b', ['+calt']).glyphs.map((g) => g.name);
    expect(ligNames.some((n) => n.includes('equal') && n.includes('seq'))).toBe(true);
  });

  test('uploads custom .otf and .woff2 fonts and rejects icon fonts cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(SITE_URL);
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    // Upload CFF .otf
    await page.setInputFiles('#font-file-input', path.resolve(__dirname, '../../tests/fonts/sample.otf'));
    await expect(page.locator('#download-btn')).toHaveText('Download Roboto TT.otf');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');
    await expect(page.locator('#font-select')).toHaveValue('__custom__');

    // Upload WOFF2 (lazy-loads decompress-only woff2.js)
    await page.setInputFiles('#font-file-input', path.resolve(__dirname, '../../tests/fonts/Roboto-Regular.woff2'));
    await expect(page.locator('#download-btn')).toHaveText('Download Roboto TT.ttf');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    // Upload non-preset custom font (Changa-Regular.ttf)
    await page.setInputFiles('#font-file-input', path.resolve(__dirname, '../../tests/fonts/Changa-Regular.ttf'));
    await expect(page.locator('#download-btn')).toHaveText('Download Changa TT.ttf');
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');
    await expect(page.locator('#font-select')).toHaveValue('__custom__');

    // Upload icon font -> shows alert, preserves previous non-preset custom font & select option
    await page.setInputFiles('#font-file-input', path.resolve(__dirname, '../../tests/fonts/googlematerialicons.woff2'));
    await expect(page.locator('#patcher-error')).toBeVisible();
    await expect(page.locator('#patcher-error-text')).toContainText('icon font');
    await expect(page.locator('#download-btn')).toBeEnabled();
    await expect(page.locator('#download-btn')).toHaveText('Download Changa TT.ttf');
    await expect(page.locator('#font-select')).toHaveValue('__custom__');

    await page.click('#dismiss-error-btn');
    await expect(page.locator('#patcher-error')).toBeHidden();
  });

  test('preset fetch failure invalidates in-flight worker build and restores UI state', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(SITE_URL);
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');

    // Simulate a failed fetch for Noto Serif without triggering Chromium's HTTP 500 console.error log
    await page.evaluate(() => {
      const origFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (String(input).includes('NotoSerif-Regular.ttf')) {
          return Promise.reject(new Error('Network offline'));
        }
        return origFetch(input, init);
      };
    });

    // Fire cached Roboto (starts worker patch, disables #download-btn, sets compiling),
    // then immediately select Noto Serif (rejects in fetch).
    await page.evaluate(() => {
      const sel = document.getElementById('font-select');
      sel.value = 'roboto';
      sel.dispatchEvent(new Event('change'));
      sel.value = 'noto-serif';
      sel.dispatchEvent(new Event('change'));
    });

    await expect(page.locator('#patcher-error')).toBeVisible();
    await expect(page.locator('#patcher-error-text')).toContainText('Network offline');
    await expect(page.locator('#download-btn')).toBeEnabled();
    await expect(page.locator('#studio-stage')).toHaveAttribute('data-build-state', 'ready');
    await expect(page.locator('#font-select')).toHaveValue('fira-code');

    // Confirm the superseded Roboto worker job does not clear the error or overwrite Fira Code TT
    await page.waitForTimeout(250);
    await expect(page.locator('#patcher-error')).toBeVisible();
    await expect(page.locator('#download-btn')).toHaveText('Download Fira Code TT.ttf');
  });
});
