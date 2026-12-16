import sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen

f = TTFont(sys.argv[1] if len(sys.argv) > 1 else 'fonts/mcpfont-v2.ttf')
gs = f.getGlyphSet()
bad = []
for name in f.getGlyphOrder():
    if name == '.notdef':
        continue
    rp = RecordingPen()
    gs[name].draw(rp)
    xs = [p[0] for op in rp.value for p in (op[1] if op[0] != 'closePath' else [])]
    ys = [p[1] for op in rp.value for p in (op[1] if op[0] != 'closePath' else [])]
    bb = (min(xs), min(ys), max(xs), max(ys))
    ok = 60 <= bb[0] <= 200 and bb[1] >= -240 and 300 <= bb[2] <= 560 and bb[3] <= 780
    if not ok:
        bad.append((name, bb))
print('outliers:', bad if bad else 'none - all glyphs positioned sanely')
