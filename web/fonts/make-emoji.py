"""Makes emoji.woff2 from Noto Emoji, the one-color emoji font (SIL Open Font License).

Many emoji are written as a character plus U+FE0F, "show in color". The font doesn't know these
pairs, so browsers would take them from the phone's color font. This adds them, with the font's
normal drawings.   pip install fonttools brotli && python3 fonts/make-emoji.py
"""
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

font = TTFont("node_modules/@fontsource-variable/noto-emoji/files/noto-emoji-emoji-wght-normal.woff2")
pairs = CmapSubtable.newSubtable(14)
pairs.platformID, pairs.platEncID, pairs.language, pairs.cmap = 0, 5, 0xFF, {}
pairs.uvsDict = {0xFE0F: [(c, None) for c in sorted(font.getBestCmap()) if c not in (0, 0x0D, 0x200D, 0xFE0F)]}
font["cmap"].tables = [t for t in font["cmap"].tables if t.format != 14] + [pairs]
font.flavor = "woff2"
font.save("fonts/emoji.woff2")
