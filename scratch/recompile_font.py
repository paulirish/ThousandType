import sys
import os
from fontTools.ttLib import TTFont

def recompile_font(input_path, output_path):
    print(f"Recompiling {input_path} -> {output_path}...")
    if not os.path.exists(input_path):
        print(f"Error: Input file {input_path} does not exist.")
        return False
    try:
        font = TTFont(input_path)
        font.save(output_path)
        print("Recompiled successfully.")
        return True
    except Exception as e:
        print("Failed to recompile:")
        import traceback
        traceback.print_exc()
        return False

if __name__ == "__main__":
    src = os.path.join(os.path.dirname(__file__), "patched_sample_kern.otf")
    dst = os.path.join(os.path.dirname(__file__), "recompiled_sample_kern.otf")
    recompile_font(src, dst)
    
    # Also do it for the calt-based one if it exists
    src_calt = os.path.join(os.path.dirname(__file__), "patched_sample.otf")
    dst_calt = os.path.join(os.path.dirname(__file__), "recompiled_sample.otf")
    if os.path.exists(src_calt):
        recompile_font(src_calt, dst_calt)
