# GPOS vs GSUB: Digit Grouping in Fonts

An analysis of layout engine compatibility and rule-matching mechanisms for font-based digit grouping.

---

## 1. GPOS (Glyph Positioning) vs GSUB (Glyph Substitution)

### GPOS Approach (e.g., `digitgrouper.js` / default `digitgrouper.py`)
* **Mechanism**: Uses OpenType `GPOS` Type 8 (Chaining Contextual Positioning). It matches sequences of digit glyphs and applies a relative horizontal shift (adjusting `xAdvance` or `xPlacement` values) on specific digits to inject a visual gap.
* **Glyphs**: Reuses existing digit glyphs. No new glyphs are created.
* **Underlying Text**: Preserves original characters.

### GSUB Approach (e.g., `digitgrouper.py --terminal` mode)
* **Mechanism**: Uses `GSUB` contextual substitutions. It inserts marker glyphs, evaluates spacing rules, replaces markers with spacing separators, and replaces digit glyphs with pre-shifted duplicates.
* **Glyphs**: Generates new glyph variants (e.g., `zero.lf_1_4` representing `0` shifted left by 1/4 of the gap size). The paths inside these glyphs are translated, but their layout bounding box width (advance width) remains identical to the original digits.
* **Underlying Text**: Still maps to original characters for copy-paste operations, though the font internally contains extra glyphs.

---

## 2. Layout Engine Compatibility

### Browser Compatibility
* **GPOS**: Excellent. Modern browsers use full-featured text shaping engines (HarfBuzz in Blink/Firefox, CoreText in WebKit) that support complex GPOS tables natively.
* **GSUB**: Excellent. Standard GSUB features are universal.

### Terminal Compatibility
* **GPOS**: Poor to Moderate. Many terminal emulators (e.g., older or lightweight emulators, VTE-based terminals in basic modes) bypass standard OpenType positioning. They render text strictly cell-by-cell on a rigid grid. GPOS shift values are often ignored because the terminal forces each glyph's draw position to match the cell boundaries.
* **GSUB**: High. Almost all terminals that support ligatures handle GSUB (glyph substitution).
* **How GSUB solves this**: By creating pre-shifted glyphs (like `digit.lf_1_4` where visual content is translated *inside* the glyph box but the box itself retains the standard width), the shaper substitutes the original digit for the pre-shifted one. The terminal renders this cell exactly on its grid, but because the ink inside the cell is shifted, a visual gap appears between digit groups.

---

## 3. Boundary & Space Segmentation Issues

### The GPOS Left-to-Right Matching Problem
In `digitgrouper.js` (and standard GPOS chaining), matching is evaluated left-to-right:
1. To group a number (e.g., `1234567` $\rightarrow$ `1 234 567`), we must start grouping from the right.
2. Since text is parsed left-to-right, a left-to-right shaper doesn't know whether `1` needs a gap until it looks ahead to see if there are exactly 6 digits remaining before the number ends.
3. Therefore, rules must be explicitly written for every supported length modulo 3 (e.g., lookahead of 3, 6, 9, 12, 15, 18 digits).
4. To prevent these rules from matching sub-parts of a longer number (e.g., matching the first 3 digits of a 4-digit number), the rule must be anchored by checking that the digit sequence is immediately followed by a **non-digit** (Class 0).
5. **Boundary Failure**: If the number is at the very end of a text node, line, or shaping run, there is no trailing glyph to match Class 0 (non-digit). The lookahead check fails, and the number is not grouped.

### How the GSUB Reverse-Chaining Approach Solves It
In `digitgrouper.py`, a multi-pass approach using **Reverse-Chaining Contextual Single Substitution (`gsub_reversecchain` / Type 8)** is used:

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

#### Why this is superior:
1. **No Tail-Anchor Needed**: The marking phase uses a simple left-to-right propagation rule (`marker | digit -> digit + marker`) that runs until the digits stop, regardless of what follows (even if it's the end of the text run).
2. **Dynamic / Arbitrary Lengths**: The reverse-chaining rule only checks the immediate 3 digits (5 glyphs) to its right. Because it runs right-to-left, each substituted `sep3` acts as a barrier, preventing the next two markers to its left from matching. This scales to numbers of *any* length without requiring pre-computed lookahead rules for 3, 6, 9... digits.
3. **No Boundary Failure**: Since the reverse-chaining lookahead only checks digits and markers that are *already part of the number*, it never needs to look ahead for a non-digit anchor. The grouping succeeds even at the end of text runs, line breaks, or node boundaries.
