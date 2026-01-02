# DigitGrouper.js (Phase 1: Prototype Engine)

DigitGrouper.js is a library for dynamically augmenting fonts with digit grouping (thousand separators) using OpenType GPOS rules, preserving text content integrity.

## Features

*   **Standalone Library**: Works in Node.js and Browser.
*   **Font Parsing**: Uses `opentype.js`.
*   **GPOS Injection**: Adds Chaining Contextual Positioning (Type 8) to group digits.
*   **Visual Grouping**: Creates gaps between digit groups (e.g., `1 000 000`) without modifying characters.

## Usage

```javascript
const { patchFont } = require('./digitgrouper.js');
const fs = require('fs');

const buffer = fs.readFileSync('font.ttf').buffer;
const patchedBuffer = patchFont(buffer);
fs.writeFileSync('font_patched.ttf', Buffer.from(patchedBuffer));
```

## Testing

Open `test-harness.html` in a browser to see the side-by-side comparison.
Note: You may need to serve the directory using a local server due to CORS restrictions on file:// protocol for fonts.

```bash
npx http-server .
```

## Implementation Details

The library manually constructs the binary GPOS table because `opentype.js`'s default writer does not support complex GPOS lookups (specifically Type 8). It then injects this table into the font file structure.
