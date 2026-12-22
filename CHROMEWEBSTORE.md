# Chrome Web Store Listing — ThousandType

> Last Updated: 2026-12-22

## Store Listing

**Extension Name** [REQUIRED]
ThousandType

**Short Description** [REQUIRED]
Automatically patches web fonts to group long numbers with underscore separators.

**Detailed Description** [REQUIRED]
ThousandType automatically patches web fonts as pages load so long numbers render in groups of three (1048576 → 1_048_576) while keeping the underlying text completely unchanged.

FEATURES
• Live OpenType digit grouping for proportional and monospace web fonts (@font-face and FontFace API)
• Text never changes: copy-paste, Ctrl+F, screen readers, and parsers still see the raw digits
• Smart avoidance keeps 4-digit numbers (like 2026 or :8080) and YYYYMMDD date stamps (like 20260531) ungrouped
• Dynamic CSS control: switch between underscore grouping (calt, on by default) and thin-gap grouping (dgsp) or disable per element via font-feature-settings
• Skips icon fonts automatically and caches patched fonts locally in IndexedDB so repeat page loads stay fast

HOW IT WORKS
1. Install ThousandType — no setup or toolbar click required
2. Visit any webpage that loads web fonts containing digits
3. Numbers with 5 or more digits are visually grouped in threes from the right (decimals supported, e.g., 1250000.75 → 1_250_000.75)

PRIVACY
ThousandType does not collect, store, sell, or transmit any personal data, browsing history, cookies, or page content. All font parsing and patching runs locally in your browser using JavaScript and bundled WebAssembly (wawoff2). Up to 50 patched fonts are cached locally in the extension's IndexedDB.

PERMISSIONS
• Access to all websites (*://*/*) — needed so the content script can detect @font-face rules and FontFace calls on pages you visit, and so the background service worker can fetch those web font files and cross-origin stylesheets directly from their original servers to patch them locally. Only stylesheet URLs actually attached to the current document are fetched.

SUPPORT
Found a bug or have feedback? Open an issue at https://github.com/paulirish/ThousandType/issues
Source code and live font studio: https://paulirish.github.io/ThousandType/

Version 1.0.2 — Initial Chrome Web Store release

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Automatically patches web fonts on webpages to visually group long numbers in threes without changing the underlying text.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `extension/icons/icon-128.png` |
| Extension Icon (16px) | 16×16 PNG | ✅ Ready | `extension/icons/icon-16.png` |
| Extension Icon (48px) | 48×48 PNG | ✅ Ready | `extension/icons/icon-48.png` |
| Screenshot 1 [REQUIRED] | 1280×800 PNG | ✅ Ready | `store-assets/screenshot-1-1280x800.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 PNG | ✅ Ready | `store-assets/screenshot-2-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 PNG | ✅ Ready | `store-assets/promo-small-440x280.png` |
| Marquee Promo Tile | 1400×560 | ⬜ Optional | — |

### Screenshot Notes
- `screenshot-1-1280x800.png`: Dark editorial before/after comparison rendered with real `Fira Code` → `Fira Code TT` OpenType shaping, showing grouped long numbers alongside ungrouped years (`2026`), dates (`20260531`), and ports (`:8080`).
- `screenshot-2-1280x800.png`: Side-by-side browser mockup rendered with real `Roboto` → `Roboto TT` proportional font shaping showing copy-paste stays raw digits (`4831838208`).

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `*://*/*` | host_permissions | ThousandType patches web fonts dynamically on any site the user visits. The content script intercepts `@font-face` rules and `FontFace` API calls, and the background service worker fetches those referenced web font files and cross-origin stylesheets (restricted to stylesheets attached to the active document) so they can be patched locally via OpenType GSUB/GPOS and bundled WebAssembly (`wawoff2`). No data is sent to the developer or any third party. |
| (none) | permissions | No additional `chrome.*` permissions are requested (`"permissions": []`). |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | — | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | No | No | — | No |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | — | No |
| User activity | No | No | — | No |
| Website content | No | No | — | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED because of `*://*/*` host permission]
https://paulirish.github.io/ThousandType/privacy.html

*(Source: `web/privacy.html`, copied to `site/privacy.html` by `pnpm run build` and deployed via GitHub Pages on push to `main`.)*

## Distribution

**Visibility**: Public
**Regions**: All regions
**Pricing**: Free

## Developer Info

**Publisher Name** [REQUIRED]
Paul Irish

**Contact Email** [REQUIRED]
*(Fill in your verified CWS developer contact email in the dashboard)*

**Support URL / Email** [RECOMMENDED]
https://github.com/paulirish/ThousandType/issues

**Homepage URL** [RECOMMENDED]
https://paulirish.github.io/ThousandType/

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.2 | 2026-12-22 | Initial Chrome Web Store submission package (adds 16/48/128 PNG icons, privacy policy, store assets) | Draft |

## Review Notes

### Known Issues / Limitations
- System/local fonts installed on the OS are not patched by the extension (only `@font-face` and programmatic `FontFace` web fonts).
- `content_security_policy.extension_pages` includes `'wasm-unsafe-eval'` strictly for the bundled `wawoff2` WebAssembly WOFF2 decoder. No remote code or `eval()` is executed.
- The `publish-cws` job in `.github/workflows/release-extension.yml` uses Chrome Web Store API v2 (OIDC) for **updates** after the item is created in the Developer Dashboard and the `CWS_*` repository variables are configured.

### Rejection History
*(None yet)*
