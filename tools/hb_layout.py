# /// script
# dependencies = [
#   "uharfbuzz",
# ]
# ///
import sys
import os
import uharfbuzz as hb

def layout(font_path, text, features=None):
    if not os.path.exists(font_path):
        print(f"Font not found: {font_path}")
        return
    
    with open(font_path, "rb") as f:
        font_data = f.read()
        
    face = hb.Face(font_data)
    font = hb.Font(face)
    
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    
    # Apply features
    hb.shape(font, buf, features)
    
    infos = buf.glyph_positions
    infos_info = buf.glyph_infos
    
    result = []
    for info, pos in zip(infos_info, infos):
        # Find glyph name if possible
        # Face doesn't expose glyph name directly easily in python, but we can print ID
        result.append({
            "id": info.codepoint,
            "x_advance": pos.x_advance,
            "x_offset": pos.x_offset
        })
    return result

if __name__ == "__main__":
    font_path = "test_fonts/srcfonts/Roboto-Black.ttf"
    if len(sys.argv) > 1:
        font_path = sys.argv[1]
        
    print("Layout for:", font_path)
    
    # Test 1: Default
    print("Default features:")
    res = layout(font_path, "123456789")
    for r in res:
        print(f"  GlyphID: {r['id']}, x_advance: {r['x_advance']}, x_offset: {r['x_offset']}")
        
    # Test 2: dgsp
    print("dgsp enabled:")
    res = layout(font_path, "123456789", {"dgsp": True})
    for r in res:
        print(f"  GlyphID: {r['id']}, x_advance: {r['x_advance']}, x_offset: {r['x_offset']}")

    # Test 3: calt
    print("calt enabled:")
    res = layout(font_path, "123456789", {"calt": True})
    for r in res:
        print(f"  GlyphID: {r['id']}, x_advance: {r['x_advance']}, x_offset: {r['x_offset']}")
