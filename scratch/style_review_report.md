# DigitGrouper.js - Style Manifesto Review

This report analyzes `digitgrouper.js` against the guidelines defined in `scratch/style.md` (Manifesto of Engineering Taste).

---

## 1. Orchestration & Control Flow

### Violations:
*   **Rule of Outline Orchestration & Decompose Multi-Phase Methods**:
    The main entry point `patchFont` (lines 34–241) is a 200-line monolithic function. It mixes high-level coordination with low-level details, including:
    *   Binary signature checking (`wOF2` verification)
    *   CFF-specific glyph name fixing
    *   Instantiating `opentype.Glyph` objects and pushing them directly to arrays
    *   Setting up rule definitions (e.g. lookup backtrack/lookahead structures)
    *   Directly manipulating feature arrays (`features.find(...)`, `.push(...)`)
    *   Serializing base font and restoring tables on the opentype object
    *   Injected tables coordination

### Recommendation:
Decompose `patchFont` into step-specific helper functions so that `patchFont` itself reads like a clean outline of the patching pipeline.

**Proposed `patchFont` structure:**
```javascript
function patchFont(arrayBuffer) {
    validateEnvironment();
    checkWoff2Signature(arrayBuffer);

    const font = opentype.parse(arrayBuffer);
    const originalGposBytes = getTableData(arrayBuffer, 'GPOS');

    ensureCffGlyphNames(font);
    addNewGlyphs(font); // Adds capture & separator glyphs
    const digitGlyphIds = resolveDigitGlyphIds(font);

    const glyphMap = buildGlyphMap(font);
    const newGsubTableBytes = buildDigitGroupingGSUBTable(font, glyphMap, digitGlyphIds);

    let fontBuffer = serializeBaseFont(font);
    fontBuffer = injectTable(fontBuffer, 'GSUB', newGsubTableBytes);
    if (originalGposBytes) {
        fontBuffer = injectTable(fontBuffer, 'GPOS', originalGposBytes);
    }
    return fontBuffer;
}
```

---

## 2. Map-Based Dispatch

### Violations:
*   **Map-Based Dispatch over Switch/If-Else**:
    The code contains several lookup-type dependent `if-else` chains that should be dispatched via maps to improve readability and extensibility.
    
    *   **`writeLookupTable` (lines 569-571)**:
        ```javascript
        if (lookup.lookupType === 1) writeLookupType1(writer, st);
        else if (lookup.lookupType === 2) writeLookupType2(writer, st);
        else if (lookup.lookupType === 8) writeLookupType8(writer, st);
        ```
    *   **`writeGSUBLookupTable` (lines 1011-1015)**:
        ```javascript
        if (lookup.lookupType === 1) writeGSUBLookupType1(writer, st);
        else if (lookup.lookupType === 2) writeGSUBLookupType2(writer, st);
        else if (lookup.lookupType === 4) writeGSUBLookupType4(writer, st);
        else if (lookup.lookupType === 8) writeGSUBLookupType8(writer, st);
        ```
    *   **`buildGSUBLookup` (lines 804-977)**:
        Contains a massive `if-else` chain covering `lookupType === 1`, `2`, `4`, and `8`.

### Recommendation:
Refactor these lookup dispatchers into maps. For example, for GSUB writing:

```javascript
const GSUB_WRITERS = {
    1: writeGSUBLookupType1,
    2: writeGSUBLookupType2,
    4: writeGSUBLookupType4,
    8: writeGSUBLookupType8
};

// In writeGSUBLookupTable:
const writerFn = GSUB_WRITERS[lookup.lookupType];
if (!writerFn) {
    throw new Error("Unsupported GSUB lookup type " + lookup.lookupType);
}
writerFn(writer, st);
```

---

## 3. Omit "What" Comments, Keep "Why" Comments

### Violations:
There are numerous comments that simply restate what the code is doing or repeat variable/field names (often from the OpenType spec).

*   **Redundant "What" Comments**:
    *   `// thin space width` (line 68) - Redundant if we rename the width parameter or declare a constant.
    *   `// Initialize GSUB structures` (line 96)
    *   `// Build Lookup 1: Type 2...` (line 122)
    *   `// Build Lookup 2: Type 8...` (line 129)
    *   `// Build Lookup 3: Type 4...` (line 146)
    *   `// Add to 'calt' feature` (line 160)
    *   `// Write defaultLangSys table (if present) AFTER records` (line 490) -> can be kept if it explains why ordering is critical, but could be clearer: `// OpenType spec requires LangSys tables to be written after records...`
    *   `// Write other LangSys tables` (line 497)
    *   `writer.addUShort(1); // substFormat` (line 1022)
    *   `writer.addUShort(0); // Placeholder for coverageOffset` (line 1024)
    *   `// Write coverage table` (line 1027)
    *   `writer.addUShort(subtable.sequences.length); // sequenceCount` (line 1054)
    *   `// Write Coverage table` (line 1062)
    *   `// Write Sequence tables` (line 1067)

### Recommendation:
Strip out comments that merely annotate the OpenType spec fields being written. Well-named properties or helper functions should self-document the code. Keep only comments explaining structural invariants (e.g., why a certain table offset must be written relative to a specific start index).

---

## 4. Avoid Stringly-Typed Code

### Violations:
*   Magic strings are used repeatedly for special glyph names and table names.
    *   `'thsp.capture3'` and `'thsp.sep3'` are defined in multiple places (lines 59, 66, 74, 78, 125, 134, 139, 141).
    *   `'GPOS'` and `'GSUB'` are used as hardcoded strings.

### Recommendation:
Define these as module-level constants to prevent typos and ease future refactoring:
```javascript
const GLYPH_CAPTURE = 'thsp.capture3';
const GLYPH_SEPARATOR = 'thsp.sep3';
const TABLE_GSUB = 'GSUB';
const TABLE_GPOS = 'GPOS';
```

---

## 5. Areas with Good Compliance

*   **BAN TOCTOU**: Since the script operates purely on in-memory buffers (no direct file I/O operations), there are no TOCTOU violations.
*   **Rule of Linear Async**: `patchFontAsync` (lines 773-802) uses standard sequential `async/await` execution and handles the dynamic import of `wawoff2` cleanly without complicated promise chains.
