const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const PORT = 8087;

let fontToServe = 'recompiled_sample.otf';

const server = http.createServer((req, res) => {
    let urlPath = req.url.split('?')[0];
    
    if (urlPath === '/digitgrouper.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        res.end(`
            (function(root) {
                root.DigitGrouper = {
                    patchFont: function(buf) { 
                        console.log("Mock DigitGrouper.patchFont called - bypassing patching.");
                        return buf; 
                    },
                    patchFontAsync: async function(buf) { 
                        console.log("Mock DigitGrouper.patchFontAsync called - bypassing patching.");
                        return buf; 
                    }
                };
            })(typeof self !== 'undefined' ? self : this);
        `);
        return;
    }
    
    if (urlPath === '/sample.otf') {
        const filePath = path.join(__dirname, fontToServe);
        console.log(`[Server] Serving pre-patched font: ${filePath}`);
        fs.readFile(filePath, (error, content) => {
            if (error) {
                res.writeHead(404);
                res.end('Font not found');
            } else {
                res.writeHead(200, { 'Content-Type': 'font/otf' });
                res.end(content);
            }
        });
        return;
    }

    let filePath = '.' + urlPath;
    if (urlPath === '/') filePath = './test-harness.html';

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css'
    };
    const contentType = mimeTypes[extname] || 'application/octet-stream';
    
    if (urlPath === '/' || urlPath === '/test-harness.html') {
        let content = fs.readFileSync('./test-harness.html', 'utf8');
        
        // 1. Inject 'kern' option
        content = content.replace(
            '<option value="dgun">dgun (Underscores)</option>',
            '<option value="dgun">dgun (Underscores)</option>\n      <option value="kern">kern (Kerning)</option>'
        );
        
        // 2. Modify test text to '123456789x' (10 chars, ending with letter 'x')
        content = content.replace(
            "const text = '123456789';",
            "const text = '123456789x';"
        );
        content = content.replace(
            "const testText = '123456789 ';",
            "const testText = '123456789x';"
        );
        
        // 3. Update canvas analysis to expect 10 clusters (since we added 'x')
        // Line 279: if (clusters.length > 0 && clusters.length < 9)
        content = content.replace(
            "clusters.length < 9",
            "clusters.length < 10"
        );
        // Line 301: if (clusters.length === 9)
        content = content.replace(
            "clusters.length === 9",
            "clusters.length === 10"
        );
        
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(content);
    } else {
        fs.readFile(filePath, (error, content) => {
            if (error) {
                res.writeHead(404);
                res.end('Not found');
            } else {
                res.writeHead(200, { 'Content-Type': contentType });
                res.end(content);
            }
        });
    }
});

async function runTest(fontFile, featureName) {
    fontToServe = fontFile;
    console.log(`\n==================================================`);
    console.log(`TESTING FONT: ${fontFile} WITH FEATURE: ${featureName}`);
    console.log(`==================================================`);
    
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    
    const consoleMessages = [];
    page.on('console', msg => {
        consoleMessages.push({ type: msg.type(), text: msg.text() });
        if (msg.text().includes('bypassing') || msg.text().includes('Loaded') || msg.text().includes('Detected')) {
             console.log(`[Browser Console] ${msg.text()}`);
        }
    });

    try {
        await page.goto(`http://localhost:${PORT}/test-harness.html?font=patched-sample`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await page.waitForSelector('#choice');

        console.log(`Selecting "${featureName}" feature...`);
        await page.selectOption('#choice', featureName);
        await page.waitForTimeout(2000);

        const canvasLogText = await page.locator('#canvas-log').innerText();
        console.log('--- Canvas Log ---');
        console.log(canvasLogText);
        console.log('------------------');
        
        const domVerifyText = await page.locator('#dom-verification').innerText();
        console.log('--- DOM Verification ---');
        console.log(domVerifyText);
        console.log('------------------------');

        const otsErrors = consoleMessages.filter(m => 
            m.text.toLowerCase().includes('ots') || 
            m.text.toLowerCase().includes('failed to decode downloaded font')
        );
        if (otsErrors.length > 0) {
            console.error('OTS errors detected for this font!');
        } else {
            console.log('No OTS errors detected.');
        }

    } catch (e) {
        console.error('Error during test:', e);
    } finally {
        await browser.close();
    }
}

async function main() {
    server.listen(PORT, async () => {
        console.log(`Local server running at http://localhost:${PORT}`);
        
        // Test 1: Calt-based pre-patched font, with 'calt' active
        await runTest('recompiled_sample.otf', 'calt');
        
        // Test 2: Kern-based pre-patched font, with 'kern' active
        await runTest('recompiled_sample_kern.otf', 'kern');
        
        server.close();
        console.log('Server stopped.');
    });
}

main();
