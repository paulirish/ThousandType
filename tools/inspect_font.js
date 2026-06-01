const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');

const GSUB_TYPES = {
  1: 'Single',
  2: 'Multiple',
  3: 'Alternate',
  4: 'Ligature',
  5: 'Context',
  6: 'Chaining Context',
  7: 'Extension',
  8: 'Reverse Chaining'
};

const GPOS_TYPES = {
  1: 'Single',
  2: 'Pair',
  3: 'Cursive',
  4: 'MarkToBase',
  5: 'MarkToLigature',
  6: 'MarkToMark',
  7: 'Context',
  8: 'Chaining Context',
  9: 'Extension'
};

function getGlyphName(g) {
  if (!g) return 'null';
  return g.name || `g${g.index}`;
}

function summarizeScripts(scripts) {
  if (!scripts) return 'None';
  return scripts.map(s => {
    const langs = s.script.langSysRecords ? s.script.langSysRecords.map(r => r.tag.trim()) : [];
    const hasDefault = s.script.defaultLangSys ? true : false;
    const parts = [];
    if (hasDefault) parts.push('default');
    if (langs.length > 0) parts.push(`langs: ${langs.join(', ')}`);
    return `${s.tag.trim()} (${parts.join(', ')})`;
  }).join(', ');
}

function summarizeFeatures(features) {
  if (!features) return 'None';
  return features.map(f => {
    return `${f.tag.trim()} (lookups: ${f.feature.lookupListIndexes.join(', ')})`;
  }).join(', ');
}

async function inspectFont(fontPath) {
  if (!fs.existsSync(fontPath)) {
    console.error(`Error: File not found at ${fontPath}`);
    process.exit(1);
  }

  console.log(`Analyzing font: ${path.resolve(fontPath)}`);
  const fileBuffer = fs.readFileSync(fontPath);
  console.log(`File size: ${fileBuffer.length} bytes`);

  let arrayBuffer = fileBuffer.buffer.slice(fileBuffer.byteOffset, fileBuffer.byteOffset + fileBuffer.byteLength);
  
  const view = new DataView(arrayBuffer);
  const signatureVal = view.byteLength >= 4 ? view.getUint32(0) : 0;
  const isWoff2 = (signatureVal === 0x774F4632);

  if (isWoff2) {
    console.log('Detected WOFF2 format. Decompressing...');
    try {
      const wawoff2 = require('wawoff2');
      const decompressed = await wawoff2.decompress(new Uint8Array(arrayBuffer));
      arrayBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength);
    } catch (e) {
      console.error('Error decompressing WOFF2 font. Make sure wawoff2 is installed.', e);
      process.exit(1);
    }
  }

  // SFNT Header Checks
  const headerView = new DataView(arrayBuffer);
  if (headerView.byteLength < 12) {
    console.error('Error: File is too small to contain an SFNT header.');
    process.exit(1);
  }

  const sfntVersion = headerView.getUint32(0);
  const numTables = headerView.getUint16(4);
  const searchRange = headerView.getUint16(6);
  const entrySelector = headerView.getUint16(8);
  const rangeShift = headerView.getUint16(10);

  let versionStr = `0x${sfntVersion.toString(16).padStart(8, '0')}`;
  if (sfntVersion === 0x4f54544f) {
    versionStr = 'OTTO (CFF OpenType)';
  } else if (sfntVersion === 0x00010000) {
    versionStr = '0x00010000 (TrueType)';
  } else if (sfntVersion === 0x74727565) {
    versionStr = 'true (TrueType)';
  }

  const expectedEntrySelector = Math.floor(Math.log2(numTables));
  const expectedSearchRange = Math.pow(2, expectedEntrySelector) * 16;
  const expectedRangeShift = numTables * 16 - expectedSearchRange;

  console.log('\n--- SFNT Header ---');
  console.log(`SFNT Version:  ${versionStr}`);
  console.log(`numTables:     ${numTables}`);
  
  let headerValid = true;
  
  if (searchRange !== expectedSearchRange) {
    console.log(`searchRange:   ${searchRange} (WARNING: Expected ${expectedSearchRange})`);
    headerValid = false;
  } else {
    console.log(`searchRange:   ${searchRange} (OK)`);
  }

  if (entrySelector !== expectedEntrySelector) {
    console.log(`entrySelector: ${entrySelector} (WARNING: Expected ${expectedEntrySelector})`);
    headerValid = false;
  } else {
    console.log(`entrySelector: ${entrySelector} (OK)`);
  }

  if (rangeShift !== expectedRangeShift) {
    console.log(`rangeShift:    ${rangeShift} (WARNING: Expected ${expectedRangeShift})`);
    headerValid = false;
  } else {
    console.log(`rangeShift:    ${rangeShift} (OK)`);
  }

  if (!headerValid) {
    console.log('WARNING: SFNT header search parameters are mathematically INCORRECT.');
  } else {
    console.log('SFNT header search parameters are mathematically CORRECT.');
  }

  // Parse font
  let font;
  try {
    font = opentype.parse(arrayBuffer);
  } catch (e) {
    console.error('Error parsing font with opentype.js:', e);
    process.exit(1);
  }

  console.log(`\nBasic Info:`);
  console.log(`  Outlines Format: ${font.outlinesFormat}`);
  console.log(`  Glyphs Count:    ${font.glyphs.length}`);

  // Custom Glyph Audits
  console.log('\n--- Glyph Audit ---');
  const standardChars = [' ', '0', '_'];
  standardChars.forEach(char => {
    try {
      const glyph = font.charToGlyph(char);
      if (glyph && (glyph.index !== 0 || glyph.name !== '.notdef' || char === '\0')) {
        console.log(`  Standard glyph '${char}': index=${glyph.index}, name="${getGlyphName(glyph)}", advanceWidth=${glyph.advanceWidth}`);
      } else {
        console.log(`  Standard glyph '${char}': NOT FOUND`);
      }
    } catch (e) {
      console.log(`  Standard glyph '${char}': Error (${e.message})`);
    }
  });

  const customGlyphNames = ['thsp.capture3', 'thsp.sep3', 'thsp.sep3_underscore', 'thsp.ignore_capture'];
  const terminalSuffixes = ['.lf_1_4', '.lf_1_2', '.lf_3_4', '.lf_1_1'];

  console.log('  ThousandType Custom / Shifted Glyphs:');
  let customCount = 0;
  for (let i = 0; i < font.glyphs.length; i++) {
    const g = font.glyphs.get(i);
    if (customGlyphNames.includes(g.name) || (g.name && terminalSuffixes.some(s => g.name.endsWith(s)))) {
      console.log(`    - "${getGlyphName(g)}": index=${i}, advanceWidth=${g.advanceWidth}`);
      customCount++;
    }
  }
  if (customCount === 0) {
    console.log('    None found.');
  }

  // GSUB Table Summary
  printTableSummary(font.tables.gsub, 'GSUB', true);
  if (font.tables.gsub) {
    printLigatures(font, font.tables.gsub);
  }

  // GPOS Table Summary
  printTableSummary(font.tables.gpos, 'GPOS', false);
}

function printTableSummary(table, name, isGsub) {
  if (!table) {
    console.log(`\nNo ${name} table present.`);
    return;
  }
  console.log(`\n--- ${name} Table Summary ---`);
  console.log(`  Version: 0x${table.version.toString(16)}`);
  console.log(`  Scripts: ${summarizeScripts(table.scripts)}`);
  console.log(`  Features: ${summarizeFeatures(table.features)}`);
  console.log(`  Lookups (${table.lookups ? table.lookups.length : 0}):`);
  if (table.lookups) {
    table.lookups.forEach((l, i) => {
      const typeName = isGsub ? (GSUB_TYPES[l.lookupType] || 'Unknown') : (GPOS_TYPES[l.lookupType] || 'Unknown');
      console.log(`    Lookup ${i}: Type ${l.lookupType} (${typeName}), Flag: ${l.lookupFlag}, Subtables: ${l.subtables ? l.subtables.length : 0}`);
    });
  }
}

function printLigatures(font, gsub) {
  if (!gsub || !gsub.lookups) return;
  let found = false;
  gsub.lookups.forEach((l, li) => {
    if (l.lookupType === 4) {
      if (l.subtables) {
        l.subtables.forEach((st, si) => {
          if (st.ligatureSets && st.coverage && st.coverage.glyphs) {
            if (!found) {
              console.log(`\n  GSUB Detailed Ligature Mappings (Lookup Type 4):`);
              found = true;
            }
            st.coverage.glyphs.forEach((gIdx, setIdx) => {
              const firstGlyphObj = font.glyphs.get(gIdx);
              const firstGlyph = getGlyphName(firstGlyphObj);
              const ligSet = st.ligatureSets[setIdx];
              if (ligSet) {
                ligSet.forEach(lig => {
                  const components = lig.components.map(c => {
                    const g = font.glyphs.get(c);
                    return getGlyphName(g);
                  });
                  const ligGlyphObj = font.glyphs.get(lig.ligGlyph);
                  const ligGlyph = getGlyphName(ligGlyphObj);
                  console.log(`    ${firstGlyph} + ${components.join(' + ')} -> ${ligGlyph}`);
                });
              }
            });
          }
        });
      }
    }
  });
}

// Main execution
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('ThousandType Font Inspection Tool');
  console.log('Usage: node tools/inspect_font.js <font_path>');
  process.exit(0);
}

inspectFont(args[0]).catch(e => {
  console.error('Fatal execution error:', e);
  process.exit(1);
});
