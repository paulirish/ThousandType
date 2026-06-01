import sys
import os

# Add fonttools to path
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
fonttools_path = os.path.join(project_root, 'submodules', 'fonttools', 'Lib')
sys.path.insert(0, fonttools_path)

from fontTools.ttLib import TTFont

original_path = os.path.join(project_root, 'test_fonts/srcfonts/SF - TrueType versions/SF Pro/sf-pro-text_ultralight.ttf')
patched_path = os.path.join(project_root, 'scratch/patched_sf_pro.ttf')

print(f"Loading original: {original_path}")
orig_font = TTFont(original_path)
print(f"Loading patched: {patched_path}")
pat_font = TTFont(patched_path)

orig_tables = set(orig_font.keys())
pat_tables = set(pat_font.keys())

print("\n--- Table Comparison ---")
missing_in_patched = orig_tables - pat_tables
added_in_patched = pat_tables - orig_tables
common_tables = orig_tables & pat_tables

print(f"Tables only in original (missing in patched): {missing_in_patched}")
print(f"Tables only in patched (added): {added_in_patched}")

# Check for specific variation/layout tables
check_tables = ['MVAR', 'HVAR', 'avar', 'fvar', 'gvar', 'vhea', 'vmtx']
print("\nChecking for specific tables:")
for t in check_tables:
    in_orig = t in orig_tables
    in_pat = t in pat_tables
    print(f"  {t:4} | In Original? {str(in_orig):5} | In Patched? {str(in_pat):5}")

# Step 3: Compare specific values
print("\n--- Metric Comparison ---")

def compare_table_fields(table_tag, fields):
    print(f"\nComparing {table_tag}:")
    if table_tag not in orig_font:
        print(f"  {table_tag} not in original")
        return
    if table_tag not in pat_font:
        print(f"  {table_tag} not in patched")
        return
    
    orig_table = orig_font[table_tag]
    pat_table = pat_font[table_tag]
    
    for field in fields:
        orig_val = getattr(orig_table, field, None)
        pat_val = getattr(pat_table, field, None)
        status = "MATCH" if orig_val == pat_val else "MISMATCH"
        print(f"  {field:20} | Original: {str(orig_val):10} | Patched: {str(pat_val):10} | {status}")

compare_table_fields('hhea', ['ascender', 'descender', 'lineGap'])
compare_table_fields('OS/2', ['version', 'fsSelection', 'sTypoAscender', 'sTypoDescender', 'sTypoLineGap', 'usWinAscent', 'usWinDescent', 'usMaxContext'])
compare_table_fields('head', ['unitsPerEm', 'xMin', 'yMin', 'xMax', 'yMax', 'macStyle', 'flags'])
compare_table_fields('post', ['formatType', 'italicAngle', 'underlinePosition', 'underlineThickness', 'isFixedPitch'])

if 'CFF ' in pat_font:
    print("\nComparing CFF FontBBox to head bounds:")
    cff = pat_font['CFF '].cff
    for font_name in cff.keys():
        top_dict = cff[font_name]
        orig_head = orig_font['head']
        actual_bounds = [orig_head.xMin, orig_head.yMin, orig_head.xMax, orig_head.yMax]
        cff_bbox = getattr(top_dict, 'FontBBox', None)
        status = "MATCH" if list(cff_bbox) == actual_bounds else "MISMATCH"
        print(f"  FontBBox             | Expected: {actual_bounds} | Patched: {list(cff_bbox)} | {status}")

