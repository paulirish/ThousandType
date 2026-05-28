# Analysis Report: GPOS vs. GSUB for Font-Based Digit Grouping

This report documents the investigation into font-based digit grouping (thousand separators), comparing the GPOS-based patching approach implemented in `DigitGrouper` against the GSUB-based approach used in the original python tool `sh1boot/digitgrouper` (which produces `RobotoDG Medium.ttf`).

---

## 1. Executive Summary

1. **GPOS Approach (`digitgrouper.js` / default `digitgrouper.py`)**:
   - Patches fonts by adding GPOS lookups (Type 8 Chaining Contextual Positioning + Type 1 Single Adjustment) under the `calt` or `kern` features.
   - **Critical Limitation (Browsers)**: It **fails to apply spacing at natural text boundaries** (end of text node, or before spaces) because forward-chaining GPOS lookahead requires a trailing non-digit anchor. Browser layout engines segment runs at spaces, hiding the anchor.
   - **Critical Limitation (Terminals)**: Most terminal emulators render text strictly cell-by-cell on a rigid grid and **ignore GPOS relative offsets**.

2. **GSUB Approach (`digitgrouper.py --terminal` / `RobotoDG`)**:
   - Implements grouping using a **2-pass GSUB mechanism** with custom spacer glyphs:
     - **Pass 1 (Forward Chaining)**: Inserts zero-width spacer glyphs after every digit.
     - **Pass 2 (Reverse Chaining, Right-to-Left)**: Uses GSUB Reverse Chaining (Type 8) to replace zero-width spacers with wide spacing glyphs at grouping intervals.
     - **Terminal Mode**: Substitutes digit glyphs with **pre-shifted alternate glyphs** (where the ink is translated inside the glyph box, but the box width remains unchanged).
   - **Why it works**: Reverse chaining processes right-to-left, naturally starting from the end of the digit run without requiring a right-context anchor. Pre-shifted glyphs render correctly on a terminal's rigid grid.

---

## 2. Detailed Test Results (Browser DOM Widths)

We verified different configurations using Playwright (Chromium/HarfBuzz) with different test strings. The table shows the DOM width differences (active grouping vs. disabled) in pixels:

| Font Mode | Feature | `"123456789"` (No Space) | `"123456789 "` (Space) | `"123456789A"` (Letter) | `"123456789."` (Dot) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`original-patched`** (GPOS `calt`) | `calt` | 0.00px (Failed) | 0.00px (Failed) | **+15.63px (Passed)** | **+15.63px (Passed)** |
| **`fixed-calt`** (GPOS `calt`) | `calt` | 0.00px (Failed) | 0.00px (Failed) | **+15.63px (Passed)** | **+15.63px (Passed)** |
| **`fixed-kern`** (GPOS `kern`) | `kern` | -0.59px (Failed) | -0.59px (Failed) | **+15.03px (Passed)** | **+15.03px (Passed)** |
| **`dg-roboto`** (GSUB `calt`, Reference) | `calt` | **+14.06px (Passed)** | **+14.06px (Passed)** | **+14.06px (Passed)** | **+14.06px (Passed)** |

---

## 3. Technical Deep Dive: GPOS Limitations

### 1. The GPOS Lookup Structure
The patched GPOS lookup uses **Format 2 (Class-based) Chaining Contextual Positioning** in `calt`/`kern`.
For grouping at `n=3` (e.g., after the 6th digit in a 9-digit number), it uses this rule:
```xml
<ChainPosClassRule index="0">
  <!-- Lookahead: 3 digits followed by a non-digit -->
  <LookAhead index="0" value="1" /> <!-- Digit -->
  <LookAhead index="1" value="1" /> <!-- Digit -->
  <LookAhead index="2" value="1" /> <!-- Digit -->
  <LookAhead index="3" value="0" /> <!-- Class 0 (Non-Digit) -->
  <PosLookupRecord index="0">
    <SequenceIndex value="0" />
    <LookupListIndex value="1" /> <!-- Applies +500 xAdvance shift -->
  </PosLookupRecord>
</ChainPosClassRule>
```

### 2. The Boundary Matching Problem
To align groups to the right (so `12345` becomes `12 345`), the rule must evaluate from the right end of the sequence. Since GPOS is evaluated left-to-right:
- The rule must look ahead for the exact remaining digit count (`[1, 1, 1]`) AND ensure the sequence is terminated by a non-digit (`[0]`). Without this Class 0 anchor, the rule would match everywhere, spacing every digit (`1 2 3 4 5 6 7 8 9`).
- **End of text node**: When processing `123456789` at `6`, the shaper looks ahead and sees `7, 8, 9`. But there is no 4th glyph (the run ends). The lookahead check fails because the Class 0 anchor cannot be matched at "end of run".
- **Spaces**: Browser layout engines segment runs at spaces. The digit run is shaped as `123456789` alone, so the space glyph is invisible to the shaper, causing the same boundary failure.
- **Punctuation/Letters**: Characters like `.` or `A` are shaped in the same run and resolve to Class 0, satisfying the lookahead and allowing grouping to succeed.

---

## 4. Technical Deep Dive: GSUB Reverse-Chaining Solution

`RobotoDG` implements a multi-pass approach using **GSUB Reverse-Chaining Contextual Single Substitution (Type 8)**:

```
Pass 1: Mark (Left-to-Right)
  1234567  -->  1 [c3] 2 [c3] 3 [c3] 4 [c3] 5 [c3] 6 [c3] 7 [c3]

Pass 2: Reflow (Right-to-Left Reverse-Chaining)
  Matches: input([c3]) | lookahead(digit [c3] digit [c3] digit)
  First match from right (index 5):
    1 [c3] 2 [c3] 3 [sep3] 4 [c3] 5 [c3] 6 [c3] 7 [c3]
  Second match from right (index 2):
    1 [sep3] 2 [c3] 3 [sep3] 4 [c3] 5 [c3] 6 [c3] 7 [c3]

Pass 3: Cleanup (Deletes remaining [c3] markers)
  1 [sep3] 2 3 [sep3] 4 5 6 7
```

### Why GSUB Reverse-Chaining works:
1. **No Tail-Anchor Needed**: The marking phase simply marks digits left-to-right. It doesn't need to look ahead for a boundary.
2. **Dynamic / Arbitrary Lengths**: The reverse-chaining rule only checks the 3 digits to its right. Because it runs right-to-left, each substituted `sep3` acts as a barrier, preventing the next two markers to its left from matching. This scales dynamically to any length without pre-computed rules for `n=3, 6, 9...`.
3. **Boundary Robustness**: Since the lookahead checks are *inside* the number run, it never needs a trailing non-digit anchor. Grouping succeeds at line breaks, spaces, or run ends.

---

## 5. JavaScript Ecosystem Support for GSUB Writing

To implement the robust 2-pass GSUB approach in a JavaScript-based patcher, we investigated library support for compiling GSUB tables:

1. **`opentype.js` (Current Library)**:
   - **Parsing**: Supports parsing GSUB tables, but has gaps (e.g. throwing errors on Lookup Type 8/Reverse Chaining).
   - **Writing**: GSUB writing support is extremely limited. There is some basic writing code in the codebase, but it does not support contextual substitutions (Type 5, 6) or reverse chaining (Type 8).
   - **GitHub Pull Requests**: We scanned open PRs on `opentypejs/opentype.js`. While there are PRs for "More GSUB editing" (#210), "(limited) GSUB writing" (#204), and "GSUB writing support for lookup type 5" (#566), **none of them address Reverse Chaining (Type 8) compilation**, which is critical for digit grouping.

2. **`fontkit`**:
   - Primarily designed for font parsing, layout, and subsetting (for PDF generation). It lacks public APIs for compiling new GPOS/GSUB layout tables from scratch.

3. **`lib-font` (by Pomax)**:
   - Designed as a wrapper for parsing fonts and querying metrics in the browser or Node.js. It does not have APIs for editing, generating, or exporting fonts. It is a read-only parser/metrics library and has no GSUB writing support.

4. **Other Libraries**:
   - There are no other mature, active JavaScript libraries that provide compilers for OpenType layout tables (GPOS/GSUB). The python library `fontTools` (which `digitgrouper.py` uses) remains the industry standard.

---

## 6. Comparison of Approaches & Trade-offs

| Criteria | GPOS-Only (JS `digitgrouper.js`) | GSUB Multi-Pass (Python `digitgrouper.py`) |
| :--- | :--- | :--- |
| **Browser Compatibility** | Fails at spaces / end-of-text. | Passes everywhere. |
| **Terminal Compatibility**| Fails (GPOS ignored by terminals). | Passes (via GSUB pre-shifted alternates). |
| **Font File Size** | Negligible increase (< 1KB). | Moderate to High (adds duplicate glyphs, +10KB to +100KB+). |
| **Implementation Complexity**| Low (simple GPOS tables). | Very High (requires outline shifting and complex GSUB). |
| **JS Feasibility** | High (already implemented). | **Very Low** (requires writing custom compilers for GSUB types 1, 2, 4, 8). |

---

## 7. Conclusions

*   **GSUB is the superior runtime approach**: It is the only way to achieve robust grouping in browsers and compatibility with terminal emulators.
*   **JS Feasibility is the blocker**: Implementing the GSUB 2-pass approach dynamically in a browser-side JS patcher is impractical due to the lack of library support for GSUB compilation.
*   **Recommendation**:
    *   For **local/terminal usage**, use the Python-based patcher (`digitgrouper.py`) with FontForge.
    *   For **web-only usage**, GPOS remains the only lightweight option, but requires accepting the limitation that numbers must be formatted with trailing non-digit characters to group properly.
