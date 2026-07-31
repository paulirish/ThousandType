# Font with Built-in Syntax Highlighting

*Original post:* [https://blog.glyphdrawing.club/font-with-built-in-syntax-highlighting/](https://blog.glyphdrawing.club/font-with-built-in-syntax-highlighting/)

---

## The Problem: Syntax Highlighting in Hand-Coded Websites

For hand-coded websites (websites built without frameworks, generators, or third-party DOM-manipulating scripts), **syntax highlighting** is a major roadblock. 

Normally, displaying syntax-highlighted code requires libraries like [Prism](https://prismjs.com/) or [highlight.js](https://highlightjs.org/). These libraries scan code, parse it, wrap code parts in styled HTML tags (like `<span>`), and inject the modified HTML back into the DOM. This introduces complexity, bloat, and external dependencies.

---

## The Solution: Leveraging OpenType Features

The author explores whether it is possible to build syntax highlighting **directly into a font**, eliminating JavaScript and extra HTML markup entirely.

By modifying the open-source font **Monaspace Krypton**, the author created a version that supports syntax highlighting out-of-the-box. It works by combining two OpenType features:
1. **COLR Table (Color Fonts)**: Allows glyphs to have built-in colors.
2. **Contextual Alternates (`calt`)**: Allows character substitutions based on neighboring characters (a lookup-based finite state machine).

### Basic Setup
To use this font:
1. Include the font file (`.woff2`).
2. Set the `font-family` of your `<code>` blocks to use the font.

```css
@font-face {
  font-family: 'FontWithASyntaxHighlighter';
  src: url('/FontWithASyntaxHighlighter-Regular.woff2') format('woff2');
}
code {
  font-family: "FontWithASyntaxHighlighter", monospace;
}
```

---

## Pros & Cons

### Pros
* **Simple Integration:** Standard font inclusion via CSS.
* **No JavaScript:** Works completely without client-side JS.
* **No CSS Themes Required:** Color schemes can be hardcoded inside the font itself.
* **Themeable with CSS:** Custom colors can be defined using the CSS `@font-palette-values` rule with `override-colors`.
* **Fast & Performance-Friendly:** Native rendering.
* **Clean HTML Source:** No extra markup (`<span>` tags) or classes needed.
* **Works in Inputs:** Can highlight inside `<textarea>` and `<input>` elements (which normally only display plain text).
* **Cross-application:** Works in any desktop application supporting OpenType (e.g., Adobe InDesign).

### Cons
* **Difficult to Customize:** Modifying the syntax parser or adding support for new languages requires rebuilds of the font via toolchains like `fontmake`.
* **OpenType Dependency:** Requires OpenType support (not available in some legacy tools like PowerPoint).
* **Primitive Parsing:** Contextual alternates rely on lookups, which are far less robust than regular-expression parsers. Keywords can be falsely highlighted inside regular text (e.g., JS keywords appearing within HTML paragraph tags).
* **Single-line Scope:** OpenType rules cannot maintain context across line breaks, meaning multi-line comments and multi-line template literals cannot be highlighted correctly.

---

## How It Works Under the Hood

### 1. COLR Table
The font defines a palette of 8 colors. All characters (`A-Z`, `0-9`, symbols, etc.) are duplicated multiple times and assigned specific suffixes (`.alt`, `.alt2`, etc.), each corresponding to a different color in the palette.

### 2. Contextual Alternates & Chaining
To highlight keywords (e.g., `if` or `console`), OpenType contextual substitution rules are applied.

For example, to highlight the keyword `if`:
1. When `i` is followed by `f`, substitute `i` with `i.alt2`.
2. When `i.alt2` is followed by `f`, substitute `f` with `f.alt2`.

Instead of writing rules for every word combination, the author defined a base lookup table (`ALT_SUBS`) containing individual character substitutions, and then applied contextual substitutions to trigger them in sequence:

```opentype
lookup console {
    ignore sub @AllLetters c' o' n' s' o' l' e';
    ignore sub c' o' n' s' o' l' e' @AllLetters;
    sub c' lookup ALT_SUBS
        o' lookup ALT_SUBS
        n' lookup ALT_SUBS
        s' lookup ALT_SUBS
        o' lookup ALT_SUBS
        l' lookup ALT_SUBS
        e' lookup ALT_SUBS;
} console;
```

### 3. Parsing HTML, CSS, and Functions
To handle dynamic words like CSS function names (e.g., `rgb()`, `linear-gradient()`) without bloating the font file with endless lists of functions:
* The font uses a class (`@CssParam`) containing characters allowed in function names.
* It checks if a sequence of these characters (up to 25 characters, matching the length of the longest function name like `repeating-linear-gradient`) is immediately followed by a left parenthesis `(`.
* If matched, it swaps the sequence with colored alternates.

### 4. Finite State Machine for Comments
For multi-character sequences of unknown length (like `/* comment */`), the font implements a basic finite state machine using contextual alternates:
* When a slash is followed by an asterisk (`/*`), it switches the text style to the comment color.
* It continues styling all subsequent characters with the comment color until it encounters the closing sequence (`*/`), where an ignore/stop rule terminates the formatting.

---

## Changing the Color Theme with CSS
The font's colors can be overwritten dynamically in the browser using `@font-palette-values`:

```css
@font-palette-values --myCustomPalette {
  font-family: 'FontWithASyntaxHighlighter';
  override-colors:
    0 red,        /* Keywords */
    1 lightblue,  /* Comments */
    2 yellow,     /* Literals */
    3 purple,     /* Numbers */
    4 green,      /* Functions */
    5 orange,     /* JS others */
    7 hotpink;    /* Strings & CSS properties */
}

code {
  font-family: "FontWithASyntaxHighlighter", monospace;
  font-palette: --myCustomPalette;
}
```

---

## Source and Future Potential
* **License:** SIL Open Font License v1.1 (inherited from **MonaSpace**).
* **Source Code:** [FontWithASyntaxHighlighter GitHub Repository](https://github.com/hlotvonen/FontWithASyntaxHighlighter)
* **Future Work:** The author suggests that using **harfbuzz-wasm** could resolve most limitations (like multi-line comments and primitive parsing) by allowing a true parser to run within the font engine.
