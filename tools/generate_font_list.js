const fs = require('fs');
const path = require('path');

const srcfontsDir = path.join(__dirname, '../test_fonts/srcfonts');
const outputJsonPath = path.join(__dirname, '../test_fonts/fonts.json');

const supportedExtensions = ['.ttf', '.otf', '.woff', '.woff2'];
const unsupportedExtensions = ['.ttc', '.otc', '.dfont', '.eot', '.pfa', '.pfb'];

const unsupportedFonts = [];

function scanDir(dir, fileList = []) {
    if (!fs.existsSync(dir)) {
        return fileList;
    }
    const files = fs.readdirSync(dir);
    for (const file of files) {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
            scanDir(filePath, fileList);
        } else {
            const ext = path.extname(file).toLowerCase();
            if (supportedExtensions.includes(ext)) {
                // Get path relative to test_fonts/srcfonts
                const relativePath = path.relative(srcfontsDir, filePath);
                fileList.push({
                    name: path.basename(file, ext),
                    path: 'test_fonts/srcfonts/' + relativePath.replace(/\\/g, '/')
                });
            } else if (unsupportedExtensions.includes(ext)) {
                const relativePath = path.relative(srcfontsDir, filePath);
                unsupportedFonts.push('test_fonts/srcfonts/' + relativePath.replace(/\\/g, '/'));
            }
        }
    }
    return fileList;
}

console.log(`Scanning ${srcfontsDir}...`);
const fonts = scanDir(srcfontsDir);

// Add default sample.otf which is in root
fonts.unshift({
    name: 'sample (Default)',
    path: 'sample.otf'
});

fs.writeFileSync(outputJsonPath, JSON.stringify(fonts, null, 2));
console.log(`Wrote ${fonts.length} fonts to ${outputJsonPath}`);

// Write unsupported fonts to md
const unsupportedMdPath = path.join(__dirname, '../test_fonts/unsupported_fonts.md');
let mdContent = '# Unsupported Fonts\n\n';
mdContent += 'The following font files were found but are in formats not supported by opentype.js (e.g. TrueType Collections):\n\n';
if (unsupportedFonts.length === 0) {
    mdContent += '*None.*\n';
} else {
    unsupportedFonts.sort().forEach(f => {
        mdContent += `- ${f}\n`;
    });
}
fs.writeFileSync(unsupportedMdPath, mdContent);
console.log(`Wrote ${unsupportedFonts.length} unsupported fonts to ${unsupportedMdPath}`);

