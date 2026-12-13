# opentype.js Patches

ThousandType vendors a patched build of `opentype.js` in `third_party/opentype.js/dist/`.
The canonical patch series lives in [third_party/opentype.js/patches.patch](../third_party/opentype.js/patches.patch) (a `git format-patch` mbox exported from the local `patched` branch of `submodules/opentype.js` on top of pinned upstream `master`, commit `5d65b6d`).
See [Maintainer Notes: Vendored `opentype.js`](../README.md#maintainer-notes-vendored-opentypejs) in `README.md` for replay, export, and rebuild commands.

## Summary of Patches

1. **Raw charstring caching (`src/glyphset.mjs`, `src/tables/cff.mjs`):**
   - Stores each glyph's original byte slice on `glyph._rawCharstring` when loaded.
   - Re-emits untouched CFF glyphs as `LITERAL` bytes during serialization instead of calling `glyphToOps(glyph)`, cutting CFF re-serialization from ~9s to ~80ms.
2. **Global and local subroutine preservation (`src/tables/cff.mjs`, `src/tables/sfnt.mjs`):**
   - Forwards `font.gsubrs` and `font.subrs` from `fontToSfntTable` into CFF serialization because raw charstrings still call existing subroutines.
   - Rebuilds `Global Subr INDEX` and appends `Local Subr INDEX` inside the Private DICT with a two-pass relative `subrs` offset calculation.
3. **Private DICT size calculation (`src/tables/cff.mjs`):**
   - Sets `attrs.private[0] = sizeOf.DICT(t.privateDict.dict)` instead of leaving `0`, so parsers stop before the trailing Local Subr INDEX.
4. **Fast SFNT serialization (`src/tables/sfnt.mjs`):**
   - When `font._fastSerialization` is set, copies global bounds, metrics, and Unicode range fields straight from existing `head`, `os2`, and `hhea` tables instead of scanning every glyph.
5. **INDEX encoding performance (`src/types.mjs`):**
   - Pre-allocates output arrays in `encode.INDEX` and computes total length directly in `sizeOf.INDEX` without building the encoded array or calling `Math.log`.
6. **Key-level `getEnglishName` fallback (`src/font.mjs`):**
   - Checks `unicode[name]`, then `macintosh[name]`, then `windows[name]` per key instead of picking only the first populated platform table.
7. **Skip unsupported `cmap` subtable formats (`src/tables/cmap.mjs`):**
   - Restricts subtable selection in `parseCmapTable` to formats `0`, `4`, `12`, and `13` so an earlier unsupported format does not shadow a usable table.
8. **16.16 fixed-point parsing and upper bound (`src/parse.mjs`, `src/types.mjs`, `test/types.spec.mjs`):**
   - Parses signed 16.16 fixed values with `dataView.getInt32(offset, false) / 65536` instead of dividing the fraction by `65535`.
   - Sets `MAX_16_16 = 0x7fffffff / 65536` so values like `0x7fffffff` in `STAT` tables round-trip without throwing a range error.
9. **Build lifecycle hook (`package.json`):**
   - Adds `"prepare": "npm run build"` inside the submodule.
