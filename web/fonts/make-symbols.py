"""Makes symbols-*.woff2 and symbols.css: small Noto fonts (SIL Open Font License) with just the
characters of src/characters.js that the text font doesn't have. Run it after changing that list.

    npm i --no-save @fontsource/noto-sans @fontsource/noto-sans-math @fontsource/noto-sans-mono \
        @fontsource/noto-sans-symbols @fontsource/noto-sans-symbols-2
    pip install fonttools brotli && python3 fonts/make-symbols.py
"""
import glob
import os
import re

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

text = open("src/characters.js").read()
wanted = {ord(c) for _, line in re.findall(r'\["(\w+)", "([^"]+)"\]', text) for c in line.split(" ")}
for part in ("latin", "latin-ext"):
    wanted -= set(TTFont(f"node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-{part}-wght-normal.woff2").getBestCmap())

for old in glob.glob("fonts/symbols*"):
    os.remove(old)
css, count = [], 0
# Lines come from the font with fixed widths, so that they join.
for package, only in (("mono", range(0x2500, 0x25A0)), ("", None), ("-math", None), ("-symbols-2", None), ("-symbols", None)):
    name = "noto-sans-mono" if package == "mono" else f"noto-sans{package}"
    for path in sorted(glob.glob(f"node_modules/@fontsource/{name}/files/*-400-normal.woff2")):
        font = TTFont(path)
        found = sorted(c for c in wanted & set(font.getBestCmap()) if only is None or c in only)
        if not found:
            continue
        wanted -= set(found)
        options = Options()
        options.flavor = "woff2"
        options.layout_features = []
        subsetter = Subsetter(options)
        subsetter.populate(unicodes=found)
        subsetter.subset(font)
        count += 1
        font.flavor = "woff2"
        font.save(f"fonts/symbols-{count}.woff2")
        ranges = ",".join(f"U+{c:X}" for c in found)
        css.append(f'@font-face{{font-family:"Rock Symbols";src:url(fonts/symbols-{count}.woff2);font-display:block;unicode-range:{ranges}}}\n')
open("fonts/symbols.css", "w").writelines(css)
print(count, "fonts; not found:", "".join(map(chr, sorted(wanted))) or "none")
