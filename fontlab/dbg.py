import sys
from fontTools.ttLib import TTFont
from preview import FlatPen, gs

fp = FlatPen(gs)
gs['E'].draw(fp)
print('contours:', len(fp.contours))
for ci, c in enumerate(fp.contours):
    print('contour', ci, 'npts', len(c), 'start', c[0], 'end', c[-1])

y = 691.8
for ci, c in enumerate(fp.contours):
    n = len(c)
    for i in range(n):
        x1, y1 = c[i]
        x2, y2 = c[(i + 1) % n]
        if (y1 <= y < y2) or (y2 <= y < y1):
            xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            print('  c%d edge %d->%d (%.0f,%.0f)->(%.0f,%.0f) x=%.1f dir=%d'
                  % (ci, i, (i + 1) % n, x1, y1, x2, y2, xi, 1 if y2 > y1 else -1))
