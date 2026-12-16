import math

CAP = 700    # cap height
XH = 500     # x-height
W = 120      # stroke width
ADV = 600    # default advance
RAD = W / 2  # half stroke
R = RAD

def hstroke(pen, x1, x2, y, capL=True, capR=True):
    pen.moveTo((x1, y - RAD))
    pen.lineTo((x2, y - RAD))
    if capR:
        pen.qCurveTo((x2 + RAD, y - RAD), (x2 + RAD, y))
        pen.qCurveTo((x2 + RAD, y + RAD), (x2, y + RAD))
    else:
        pen.lineTo((x2, y + RAD))
    pen.lineTo((x1, y + RAD))
    if capL:
        pen.qCurveTo((x1 - RAD, y + RAD), (x1 - RAD, y))
        pen.qCurveTo((x1 - RAD, y - RAD), (x1, y - RAD))
    pen.closePath()

def vstroke(pen, x, y1, y2, capB=True, capT=True):
    pen.moveTo((x - RAD, y1))
    if capB:
        pen.qCurveTo((x - RAD, y1 - RAD), (x, y1 - RAD))
        pen.qCurveTo((x + RAD, y1 - RAD), (x + RAD, y1))
    else:
        pen.lineTo((x + RAD, y1))
    pen.lineTo((x + RAD, y2))
    if capT:
        pen.qCurveTo((x + RAD, y2 + RAD), (x, y2 + RAD))
        pen.qCurveTo((x - RAD, y2 + RAD), (x - RAD, y2))
    else:
        pen.lineTo((x - RAD, y2))
    pen.closePath()

def diag(pen, x1, y1, x2, y2):
    pts = [(x1 - RAD, y1 - RAD), (x2 - RAD, y2 - RAD), (x2 + RAD, y2 + RAD), (x1 + RAD, y1 + RAD)]
    if (x2 - x1) - (y2 - y1) < 0:
        pts = [pts[0], pts[3], pts[2], pts[1]]
    pen.moveTo(pts[0])
    for p in pts[1:]:
        pen.lineTo(p)
    pen.closePath()

def _mid(a, b):
    return ((a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0)

def _chain_open(pen, pts):
    for i in range(1, len(pts) - 1):
        pen.qCurveTo(pts[i], _mid(pts[i], pts[i + 1]))

def _chain_closed(pen, pts):
    n = len(pts)
    pen.moveTo(_mid(pts[-1], pts[0]))
    for i in range(n):
        pen.qCurveTo(pts[i], _mid(pts[i], pts[(i + 1) % n]))
    pen.closePath()

def _enorm(rx, ry, a):
    t = math.radians(a)
    c, s = math.cos(t), math.sin(t)
    nx, ny = c / rx, s / ry
    d = math.hypot(nx, ny)
    return (nx / d, ny / d)

def _offset(cx, cy, rx, ry, angs, hw):
    outer, inner, cent = [], [], []
    for a in angs:
        t = math.radians(a)
        ex, ey = cx + rx * math.cos(t), cy + ry * math.sin(t)
        nx, ny = _enorm(rx, ry, a)
        cent.append((ex, ey))
        outer.append((ex + nx * hw, ey + ny * hw))
        inner.append((ex - nx * hw, ey - ny * hw))
    return outer, inner, cent

def _cap_pts(c, nvec, hw, phase):
    a0 = math.atan2(nvec[1], nvec[0]) + phase
    return [(c[0] + hw * math.cos(a0 + math.pi * i / 6.0),
             c[1] + hw * math.sin(a0 + math.pi * i / 6.0)) for i in range(1, 6)]

def ring(pen, cx, cy, rx, ry, w=W):
    hw = w / 2.0
    angs = [22.5 * i for i in range(16)]
    outer, inner, _ = _offset(cx, cy, rx, ry, angs, hw)
    _chain_closed(pen, outer)
    _chain_closed(pen, list(reversed(inner)))

def arc_stroke(pen, cx, cy, rx, ry, a0, a1, w=W, flat=False):
    sweep = a1 - a0
    assert 0 < sweep < 360, sweep
    hw = w / 2.0
    n = max(4, int(sweep / 12))
    angs = [a0 + sweep * i / n for i in range(n + 1)]
    outer, inner, cent = _offset(cx, cy, rx, ry, angs, hw)
    if flat:
        pen.moveTo(outer[0])
        _chain_open(pen, outer)
        pen.lineTo(inner[-1])
        _chain_open(pen, list(reversed(inner)))
        pen.closePath()
        return
    ec = _cap_pts(cent[-1], _enorm(rx, ry, a1), hw, 0.0)
    sc = _cap_pts(cent[0], _enorm(rx, ry, a0), hw, math.pi)
    pts = outer + ec + list(reversed(inner)) + sc
    _chain_closed(pen, pts)
