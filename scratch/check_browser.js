const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const PORT = 8085;
const server = http.createServer((req, res) => {
    let filePath = '.' + req.url;
    if (filePath === './') filePath = './test-harness.html';
    filePath = filePath.split('?')[0];

    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.otf': 'font/otf',
        '.ttf': 'font/ttf'
    };
    const contentType = mimeTypes[extname] || 'application/octet-stream';
    fs.readFile(filePath, (error, content) => {
        if (error) {
            res.writeHead(404);
            res.end('Not found');
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content);
        }
    });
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

            console.log('Selecting "calt" feature in harness...');
            await page.selectOption('#choice', 'calt');
            
            // Wait for the UI to update and tests to run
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
