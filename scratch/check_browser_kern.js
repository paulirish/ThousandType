const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const PORT = 8086;
const server = http.createServer((req, res) => {
    let urlPath = req.url.split('?')[0];
    let filePath = '.' + urlPath;
    
    if (urlPath === '/digitgrouper.js') {
        filePath = './scratch/digitgrouper_kern.js';
    } else if (urlPath === '/') {
        filePath = './test-harness.html';
    }

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.otf': 'font/otf',
        '.ttf': 'font/ttf'
    };
    const contentType = mimeTypes[extname] || 'application/octet-stream';
    
    if (urlPath === '/' || urlPath === '/test-harness.html') {
        // Inject 'kern' option into the HTML
        let content = fs.readFileSync('./test-harness.html', 'utf8');
        content = content.replace(
            '<option value="dgun">dgun (Underscores)</option>',
            '<option value="dgun">dgun (Underscores)</option>\n      <option value="kern">kern (Kerning)</option>'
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

async function runBrowserTest() {
    server.listen(PORT, async () => {
        console.log(`Local server running at http://localhost:${PORT}`);
        const browser = await chromium.launch({ headless: true });
        const page = await browser.newPage();
        
        const consoleMessages = [];
        page.on('console', msg => {
            consoleMessages.push({ type: msg.type(), text: msg.text() });
            console.log(`[Browser Console ${msg.type()}] ${msg.text()}`);
        });

        try {
            await page.goto(`http://localhost:${PORT}/test-harness.html?font=patched-sample`);
            await page.waitForFunction(() => document.fonts.status === 'loaded');
            await page.waitForSelector('#choice');

            console.log('Selecting "kern" feature in harness...');
            await page.selectOption('#choice', 'kern');
            await page.waitForTimeout(2000);

            console.log('Checking results with kern active:');
            let canvasLogText = await page.locator('#canvas-log').innerText();
            console.log('--- Canvas Log Text (Kern) ---');
            console.log(canvasLogText);
            console.log('---------------------------------');
            
            let domVerifyText = await page.locator('#dom-verification').innerText();
            console.log('--- DOM Verification Text (Kern) ---');
            console.log(domVerifyText);
            console.log('--------------------------------------');

            const otsErrors = consoleMessages.filter(m => 
                m.text.toLowerCase().includes('ots') || 
                m.text.toLowerCase().includes('failed to decode downloaded font')
            );
            if (otsErrors.length > 0) {
                console.error('Font decoding errors/warnings detected!');
            } else {
                console.log('No font loading warnings/errors found in browser console.');
            }

        } catch (e) {
            console.error('Error during browser testing:', e);
        } finally {
            await browser.close();
            server.close();
            console.log('Server stopped.');
        }
    });
}

runBrowserTest();
