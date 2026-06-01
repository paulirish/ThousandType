# /// script
# dependencies = [
#   "fonttools",
# ]
# ///
import sys
import os
from fontTools.ttLib import TTFont

def dump_tables(font_path):
    print(f"Loading {font_path}...")
    font = TTFont(font_path)
    
    base_name = os.path.basename(font_path)
    
    if 'GPOS' in font:
        out = f"scratch/{base_name}.gpos.xml"
        print(f"Dumping GPOS to {out}...")
        font.saveXML(out, tables=['GPOS'])
        
    if 'GSUB' in font:
        out = f"scratch/{base_name}.gsub.xml"
        print(f"Dumping GSUB to {out}...")
        font.saveXML(out, tables=['GSUB'])
        
    print("Done!")

if __name__ == '__main__':
    font_path = 'test_fonts/DG/RobotoDG Medium.ttf'
    if len(sys.argv) > 1:
        font_path = sys.argv[1]
    dump_tables(font_path)
