import sys
import os
import json

# Add fonttools to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '../submodules/fonttools/Lib')))

from fontTools.ttLib import TTFont
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString

def makeTTFont():
    glyphs = [
        ".notdef", "space",
        "a", "a.alt", "b", "b.alt", "c", "c.alt", "d",
        "f", "i", "f_i", "f_f_i",
        "dec", "thsp.capture3", "thsp.sep3"
    ]
    font = TTFont()
    font.setGlyphOrder(glyphs)
    return font

def compile_fea(fea_text):
    font = makeTTFont()
    addOpenTypeFeaturesFromString(font, fea_text)
    if 'GSUB' in font:
        return font['GSUB'].compile(font).hex()
    raise Exception("GSUB not compiled")

# Define test cases
tests = {
    "gsub_type1": {
        "test_name": "gsub_type1_single_basic",
        "lookup_type": 1,
        "input_rules": {
            "substitutions": {
                "a": "a.alt",
                "b": "b.alt"
            }
        },
        "fea": """
            feature test {
                sub a by a.alt;
                sub b by b.alt;
            } test;
        """
    },
    "gsub_type2": {
        "test_name": "gsub_type2_multiple_basic",
        "lookup_type": 2,
        "input_rules": {
            "substitutions": {
                "f_f_i": ["f", "f", "i"]
            }
        },
        "fea": """
            feature test {
                sub f_f_i by f f i;
            } test;
        """
    },
    "gsub_type4": {
        "test_name": "gsub_type4_ligature_basic",
        "lookup_type": 4,
        "input_rules": {
            "substitutions": {
                "f_f_i": ["f", "f", "i"],
                "f_i": ["f", "i"]
            }
        },
        "fea": """
            feature test {
                sub f f i by f_f_i;
                sub f i by f_i;
            } test;
        """
    },
    "gsub_type8": {
        "test_name": "gsub_type8_reverse_chaining_basic",
        "lookup_type": 8,
        "input_rules": {
            "backtrack": [["a"]],
            "coverage": ["b"],
            "lookahead": [["c"]],
            "substitutions": {
                "b": "b.alt"
            }
        },
        "fea": """
            feature test {
                reversesub a b' c by b.alt;
            } test;
        """
    }
}

output_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '../tests/fixtures'))
os.makedirs(output_dir, exist_ok=True)

for filename, test_data in tests.items():
    print(f"Compiling {test_data['test_name']}...")
    try:
        hex_output = compile_fea(test_data['fea'])
        
        # Prepare JSON output
        json_data = {
            "test_name": test_data["test_name"],
            "lookup_type": test_data["lookup_type"],
            "input_rules": test_data["input_rules"],
            "expected_binary_hex": hex_output
        }
        
        output_path = os.path.join(output_dir, f"{filename}.json")
        with open(output_path, 'w') as f:
            json.dump(json_data, f, indent=2)
        print(f"Wrote to {output_path}")
    except Exception as e:
        print(f"Failed to compile {test_data['test_name']}: {e}")

print("Done!")
