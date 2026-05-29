# Next Steps (Phase 2 & Beyond)

## Phase 2: Chrome Extension Integration

1.  **Browserify/Bundle**: Convert `digitgrouper.js` into a bundle compatible with Chrome Extensions (using webpack/rollup).
2.  **Request Interception**: Implement `chrome.declarativeNetRequest` to intercept font requests.
3.  **Font Injection**:
    *   Fetch intercepted font buffer.
    *   Pass to `DigitGrouper.patchFont()` (possibly in a Worker).
    *   Create Blob URL.
    *   Inject CSS `@font-face` override.
4.  **Optimization**:
    *   Implement WOFF2 decompression/compression (using `wawoff2` or similar WASM) because most web fonts are WOFF2.
    *   Cache patched fonts in `IndexedDB`.

## Improvements to Core Engine

1.  **Hex Support**: Add GPOS rules for Hexadecimal grouping (every 4 digits, after `0x`).
2.  **Decimal Support**: Refine rules for decimal parts (grouping left-to-right).
3.  **Underscore Visual**:
    *   Investigate using `GSUB` Contextual Alternates to replace digits with "underlined" variants if available, or
    *   Use complex GPOS to position a mark glyph (if present) into the gap.
4.  **Robustness**:
    *   Handle existing GPOS tables better (merge instead of assuming simple append/replace).
    *   **Consider Merge via Re-serialization**: Parse existing GPOS tables into objects, merge the new rules at the object level, and then re-serialize the entire GPOS table using an enhanced writer. This avoids the risks associated with binary appending (internal offset shifting) but requires a GPOS writer that supports ALL lookup types present in the source font (e.g., Pair Adjustment Type 2, Mark-to-Base Type 4).
    *   Support more `opentype.js` quirks or replace GPOS writer with a more robust binary structure builder.
5.  **Monospace / Terminal Grouping Support (Pinching)**:
    *   Implement horizontal "pinching" of digits for monospaced fonts to preserve the rigid grid (where advance width must remain constant).
    *   **GSUB Alternates Method**: Create left- and right-shifted alternate glyphs dynamically in JS by cloning and translating their path outlines (shifting `x` coordinates in `glyph.path.commands` while keeping `advanceWidth` unchanged).
    *   **GSUB Lookups**: Implement lookups to swap standard digits with these pre-shifted alternates at grouping intervals (similar to `digitgrouper.py --terminal` mode).
