const fs = require('fs');
const path = require('path');

function makeKernGrouper() {
    const srcPath = path.join(__dirname, '..', 'digitgrouper.js');
    const destPath = path.join(__dirname, 'digitgrouper_kern.js');
    
    let content = fs.readFileSync(srcPath, 'utf8');
    
    // Replace featureTag = 'calt' with 'kern'
    // Line 173: const featureTag = 'calt';
    const modifiedContent = content.replace("const featureTag = 'calt';", "const featureTag = 'kern';");
    
    fs.writeFileSync(destPath, modifiedContent, 'utf8');
    console.log('Created scratch/digitgrouper_kern.js with kern feature tag.');
}

makeKernGrouper();
