# Exploration: Dynamic Font Patching for In-Font Syntax Highlighting

This document explores the technical design and architectural considerations for adding dynamic in-font syntax highlighting capabilities to the **ThousandType** project. It outlines a strategy to achieve this with minimal complexity overhead and maximum isolation from the core digit-grouping engine.

It builds on the concepts discussed in the article [Font with Built-in Syntax Highlighting](./font_syntax_highlighting_blogpost.md).

---

## 1. High-Level Architecture & Clean Separation

To prevent the core code in [digitgrouper.js](file:///Users/paulirish/code/ThousandType/digitgrouper.js) from becoming overwhelmed with complex syntax parsing logic, the feature must be designed as a **plug-and-play module**.

### Proposed Hook in `digitgrouper.js`
The core engine would only need a clean hook to invoke the compiler if syntax highlighting options are provided:

```javascript
// Example hook integration inside digitgrouper.js
const { patchSyntaxHighlighting } = require('./syntaxcompiler.js');

function patchFont(buffer, options = {}) {
  // 1. Core digit grouping logic
  let patchedBuffer = ...;

  // 2. Isolated hook for syntax highlighting
  if (options.syntaxHighlighting) {
    patchedBuffer = patchSyntaxHighlighting(patchedBuffer, options.syntaxHighlighting);
  }

  return patchedBuffer;
}
```

This isolates 100% of the syntax parsing, color table generation, and layout compilation inside a separate module: `syntaxcompiler.js`.

---

## 2. The "Empty Glyph + COLR" Optimization

A major technical challenge when patching fonts is vector outline duplication. Copying vector outlines of TrueType (`glyf`/`loca`) or PostScript (`CFF`) glyphs requires parsing and recreating outline coordinates, which introduces high complexity.

We can bypass outline cloning entirely by leveraging a detail in the OpenType **`COLR` (Color)** table format:

1. **Add Empty Glyphs:** For each colored character variation we need (e.g., `a.keyword`, `a.string`, `a.comment`), we append an **empty glyph** (zero contours/zero bytes) to the font's glyph index list.
2. **Preserve Widths:** We set the advance width of these new empty glyphs in the `hmtx` (Horizontal Metrics) table to match the original character (e.g., `a`).
3. **Map Layers via `COLR`:** In the `COLR` table, we map the ID of the new empty glyph to point to a layer containing:
   * The **original monochrome glyph ID** (which contains the vector contours).
   * The **target color index** from the `CPAL` (Color Palette) table.

### Result
The font renderer draws the original contours using the color defined in the palette. This completely avoids the need to parse, edit, or serialize vector contour tables (`glyf`, `loca`, or `CFF`).

---

## 3. CPAL & COLR Binary Table Construction

To implement color styling, the `syntaxcompiler.js` module would need to build and append two new tables:

### `CPAL` (Color Palette Table)
Defines a set of RGBA colors. We would need a configurable palette (e.g., matching common themes like VS Code's Dark+, Solarized, or custom user overrides).

### `COLR` (Color Table)
Maps a colored glyph ID to one or more layers.
```json
{
  "BaseGlyphID": 501, // e.g., the empty glyph "a.keyword"
  "Layers": [
    {
      "GlyphID": 68, // Points back to original "a" contours
      "PaletteIndex": 2 // Points to the color defined in CPAL
    }
  ]
}
```

---

## 4. The GSUB Compiler (State-Machine Translation)

The core of the syntax highlighter lies in compiling string pattern rules (e.g., Javascript keywords, CSS selectors, or HTML tags) into binary OpenType **GSUB (Glyph Substitution)** lookup tables.

To translate grammars into font tables, `syntaxcompiler.js` must implement a compiler that outputs:
1. **Chaining Contextual Substitutions (Format 3):** To perform lookups that inspect backtrack, input, and lookahead glyph classes.
2. **Chaining Substitutions:**
   * **Keywords:** Match sequences of character glyphs (e.g. `c` `o` `n` `s` `o` `l` `e` followed by `.`) and substitute them with colored counterparts (e.g. `c.keyword` `o.keyword` ...).
   * **Functions:** Detect a word character sequence followed immediately by an opening parenthesis `(`, mapping the word to function-colored alternates.
   * **Comments & Strings:** Implement a finite state machine where:
     * Enriched lookup switches the parser state to "comment mode" upon hitting `/*` or `//`.
     * Characters continue replacing themselves with gray alternates until the stop sequence (`*/` or newline) is matched.

---

## 5. Identified Technical Limitations & Trade-Offs

### Line-by-Line Boundary Constraint
OpenType layout engines process text **line-by-line**. State is not retained across line breaks.
* **Impact:** Multi-line comment blocks (`/* \n ... \n */`) and multi-line template literals will not render highlighted beyond the first line. 
* **Use-Case Scopes:** This limitation suggests that while full IDE-grade syntax highlighting is out of reach, in-font highlighting is exceptionally useful for:
  * Single-line text boxes (e.g., database query inputs, formula bars in spreadsheets).
  * Isolated code block snippets on blogs.
  * Interactive CLI / Terminal views.

### Font File Bloat
Duplicating the alphabet/symbols 4–8 times (for different colors) means adding hundreds of empty glyph IDs and thousands of GSUB lookup rules.
* **Impact:** Patched fonts will increase in size (e.g., a 40KB font could grow to 300KB+).
* **Mitigation:** The Chrome Extension cache layer ([cache.js](file:///Users/paulirish/code/ThousandType/extension/src/cache.js)) is crucial to ensure fonts are only patched once, preventing page load delays.

### CSS Selector Scoping / False Highlights
If a font is patched globally on a page, normal text containing words like "for", "if", or "case" will trigger highlight lookups.
* **Mitigation:** The extension must limit font-family overrides exclusively to `<code>`, `<pre>`, `<textarea>`, or elements matching configured class names (e.g., `.syntax-highlighted`).

---

## 6. Recommended Phase 1 Implementation Plan

If this work is resumed, the following steps are recommended:

1. **Standalone Prototype (`tools/sandbox-color.js`):** Write a standalone CLI script that parses a basic font and attempts to append `CPAL` and `COLR` tables, outputting a font where a single character is hardcoded to render colored.
2. **Implement CPAL/COLR Writers:** Implement the binary serializer helper functions for the color tables in a separate class (`WriterUtils.writeCOLR`, `WriterUtils.writeCPAL`).
3. **Write GSUB Contextual Compiler:** Implement Format 3 Chaining Contextual Substitution writers to handle sequence-based replacement.
4. **Develop JS Language Grammar Rules:** Build a parser that converts a basic list of JS keywords and comments into rule inputs for the compiler.
5. **Connect to Extension:** Expose the feature as a toggleable option in the extension background script.
