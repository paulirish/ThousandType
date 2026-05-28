const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const PORT = 8088;

const server = http.createServer((req, res) => {
    let urlPath = req.url.split('?')[0];
    let filePath = '.' + urlPath;
    
    if (urlPath === '/') filePath = './test-harness.html';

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
        let content = fs.readFileSync('./test-harness.html', 'utf8');
        
        // Modify test text to '123456789x'
        content = content.replace(
            "const text = '123456789';",
            "const text = '123456789x';"
        );
        content = content.replace(
            "const testText = '123456789 ';",
            "const testText = '123456789x';"
        );
        
        // Update canvas analysis to expect 10 clusters
        content = content.replace(
            "clusters.length < 9",
            "clusters.length < 10"
        );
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

async function runBrowserTest() {
    server.listen(PORT, async () => {
        console.log(`Local server running at http://localhost:${PORT}`);
        const browser = await chromium.launch({ headless: true });
        const page = await browser.newPage();
        
        const consoleMessages = [];
        page.on('console', msg => {
            consoleMessages.push({ type: msg.type(), text: msg.text() });
            if (msg.text().includes('Loaded') || msg.text().includes('Detected')) {
                 console.log(`[Browser Console] ${msg.text()}`);
            }
        });

        try {
            await page.goto(`http://localhost:${PORT}/test-harness.html?font=patched-sample`);
            await page.waitForFunction(() => document.fonts.status === 'loaded');
            await page.waitForSelector('#choice');

            console.log('Selecting "calt" feature...');
            await page.selectOption('#choice', 'calt');
            await page.waitForTimeout(2000);

            console.log('Checking results with calt active:');
            const canvasLogText = await page.locator('#canvas-log').innerText();
            console.log('--- Canvas Log Text ---');
            console.log(canvasLogText);
            console.log('-----------------------');
            
            const domVerifyText = await page.locator('#dom-verification').innerText();
            console.log('--- DOM Verification Text ---');
            console.log(domVerifyText);
            console.log('----------------------------');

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
