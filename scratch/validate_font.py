import sys
import os
from fontTools.ttLib import TTFont
from fontTools.misc.xmlWriter import XMLWriter
import logging

logging.basicConfig(level=logging.WARNING)

def print_gpos_xml(font_path):
    if not os.path.exists(font_path):
        print(f"Error: File {font_path} does not exist.")
        return
    
    try:
        font = TTFont(font_path)
        if "GPOS" in font:
            # Create fontTools XMLWriter
            writer = XMLWriter(sys.stdout)
            # Write just the GPOS table
            writer.begintag("GPOS")
            writer.newline()
            font["GPOS"].toXML(writer, font)
            writer.endtag("GPOS")
            writer.newline()
        else:
            print("GPOS table not found.")
    except Exception as e:
        print("Failed to print GPOS XML:")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    patched_font = os.path.join(os.path.dirname(__file__), "patched_sample.otf")
    print_gpos_xml(patched_font)
