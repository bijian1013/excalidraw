import os
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from lib import ADV
from glyphs_upper import UPPER
from glyphs_lower import LOWER
from glyphs_digits import DIGITS

name_map = {'zero': '0', 'one': '1', 'two': '2', 'three': '3', 'four': '4',
            'five': '5', 'six': '6', 'seven': '7', 'eight': '8', 'nine': '9'}

glyph_set = {}
glyph_set.update(UPPER)
glyph_set.update(LOWER)
glyph_set.update(DIGITS)

empty_pen = TTGlyphPen(None)
glyphs = {'.notdef': empty_pen.glyph()}
for name, fn in glyph_set.items():
    pen = TTGlyphPen(None)
    fn(pen)
    glyphs[name if name not in name_map else name_map[name]] = pen.glyph()

fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(['.notdef'] + sorted(k for k in glyphs if k != '.notdef'))
fb.setupCharacterMap({ord(c): c for c in glyphs if c != '.notdef'})
fb.setupGlyf(glyphs)
metrics = {name: (ADV, min(p[0] for p in g.coordinates) if g.coordinates else 0)
           for name, g in glyphs.items()}
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=800, descent=-200)
fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
fb.setupNameTable({'familyName': 'MCPFont', 'styleName': 'Regular',
                   'fullName': 'MCPFont Regular', 'psName': 'MCPFont-Regular'})
fb.setupPost()
fb.setupMaxp()

os.makedirs('fonts', exist_ok=True)
ver = sys.argv[1] if len(sys.argv) > 1 else 'v1'
path = os.path.join('fonts', 'mcpfont-%s.ttf' % ver)
fb.save(path)
print('saved', path)

# ---- self check ----
from fontTools.ttLib import TTFont
f = TTFont(path)
cmap = f.getBestCmap()
chars = [chr(c) for c in range(65, 91)] + [chr(c) for c in range(97, 123)] + [chr(c) for c in range(48, 58)]
missing = [c for c in chars if ord(c) not in cmap]
assert not missing, 'missing: %s' % missing
upe = f['head'].unitsPerEm
asc = f['hhea'].ascent
desc = f['hhea'].descent
assert upe == 1000 and asc == 800 and desc == -200, (upe, asc, desc)
glyf = f['glyf']
empty = []
for gname in f.getGlyphOrder():
    if gname == '.notdef':
        continue
    g = glyf[gname]
    if g.numberOfContours == 0:
        empty.append(gname)
assert not empty, 'empty glyphs: %s' % empty
adv = f['hmtx'][f.getGlyphOrder()[1]][0]
print('CHECK PASS: 62 cmap, upe=%d asc=%d desc=%d, no empty glyf, adv=%d, glyphs=%d'
      % (upe, asc, desc, adv, len(f.getGlyphOrder()) - 1))
