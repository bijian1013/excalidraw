import sys
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen

f = TTFont(sys.argv[1] if len(sys.argv) > 1 else 'fonts/mcpfont-v2.ttf')
gs = f.getGlyphSet()

class FlatPen(BasePen):
    def __init__(self, glyphset=None):
        BasePen.__init__(self, glyphset)
        self.contours = []

    def _moveTo(self, pt):
        self.contours.append([pt])

    def _lineTo(self, pt):
        self.contours[-1].append(pt)

    def _curveToOne(self, p1, p2, p3):
        self.contours[-1].append(p3)

    def _qCurveToOne(self, pt1, pt2):
        c = self.contours[-1][-1]
        for t in (0.2, 0.4, 0.6, 0.8, 1.0):
            mt = 1.0 - t
            x = mt*mt*c[0] + 2*mt*t*pt1[0] + t*t*pt2[0]
            y = mt*mt*c[1] + 2*mt*t*pt1[1] + t*t*pt2[1]
            self.contours[-1].append((x, y))

def raster(name, W=30, H=22, ymin=-240, ymax=760):
    fp = FlatPen(gs)
    gs[name].draw(fp)
    contours = fp.contours
    rows = []
    for r in range(H):
        y = ymax - (r + 0.5) * (ymax - ymin) / H
        xints = []
        for c in contours:
            n = len(c)
            for i in range(n):
                x1, y1 = c[i]
                x2, y2 = c[(i + 1) % n]
                if (y1 <= y < y2) or (y2 <= y < y1):
                    xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
                    xints.append((xi, 1 if y2 > y1 else -1))
        xints.sort()
        marks = []
        w = 0
        for xi, s in xints:
            w += s
            marks.append((xi, w))
        line = ''
        for col in range(W):
            x = (col + 0.5) * 600 / W
            fill = 0
            for xi, wi in marks:
                if xi <= x:
                    fill = wi
            line += '#' if fill != 0 else '.'
        rows.append(line)
    return rows

if __name__ == '__main__':
    names = [chr(c) for c in range(65, 91)] + [chr(c) for c in range(97, 123)] + [chr(c) for c in range(48, 58)]
    H = 22
    for start in range(0, len(names), 10):
        chunk = names[start:start+10]
        grids = [raster(n) for n in chunk]
        print('  '.join(chunk))
        for r in range(H):
            print('  '.join(g[r] for g in grids))
        print()
