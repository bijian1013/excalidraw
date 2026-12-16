from lib import hstroke, vstroke, diag, arc_stroke, ring, CAP, XH, RAD

LOWER = {}
XT, XB = XH - RAD, RAD

def _g(fn):
    LOWER[fn.__name__] = fn
    return fn

@_g
def a(pen):
    ring(pen, 270, 250, 120, 190)
    vstroke(pen, 430, RAD, XT)

@_g
def b(pen):
    vstroke(pen, 130, RAD, CAP - RAD)
    arc_stroke(pen, 190, 250, 290, 190, -90, 90, flat=True)

@_g
def c(pen):
    arc_stroke(pen, 300, 250, 150, 190, 55, 305)

@_g
def d(pen):
    arc_stroke(pen, 410, 250, 290, 190, 90, 270, flat=True)
    vstroke(pen, 470, RAD, CAP - RAD)

@_g
def e(pen):
    arc_stroke(pen, 300, 250, 150, 190, 55, 305)
    hstroke(pen, 130, 470, 250)

@_g
def f(pen):
    vstroke(pen, 300, RAD, CAP - RAD)
    hstroke(pen, 180, 420, CAP - RAD)
    hstroke(pen, 200, 400, 310)

@_g
def g(pen):
    ring(pen, 300, 250, 150, 190)
    vstroke(pen, 440, -140, XT)
    hstroke(pen, 300, 440, -140)

@_g
def h(pen):
    vstroke(pen, 130, RAD, CAP - RAD)
    vstroke(pen, 470, RAD, XT)
    hstroke(pen, 130, 470, XT)

@_g
def i(pen):
    vstroke(pen, 300, RAD, XT)
    vstroke(pen, 300, 600, 620)

@_g
def j(pen):
    vstroke(pen, 400, -140, XT)
    vstroke(pen, 400, 600, 620)
    arc_stroke(pen, 400, -80, 120, 60, 180, 270)

@_g
def k(pen):
    vstroke(pen, 130, RAD, CAP - RAD)
    diag(pen, 440, 460, 170, 300)
    diag(pen, 280, 260, 470, RAD)

@_g
def l(pen):
    vstroke(pen, 300, RAD, CAP - RAD)

@_g
def m(pen):
    vstroke(pen, 130, RAD, XT)
    vstroke(pen, 300, RAD, XT)
    vstroke(pen, 470, RAD, XT)
    hstroke(pen, 130, 470, XT)

@_g
def n(pen):
    vstroke(pen, 130, RAD, XT)
    vstroke(pen, 470, RAD, XT)
    hstroke(pen, 130, 470, XT)

@_g
def o(pen):
    ring(pen, 300, 250, 150, 190)

@_g
def p(pen):
    vstroke(pen, 130, -140, XT)
    arc_stroke(pen, 190, 350, 290, 190, -90, 90, flat=True)

@_g
def q(pen):
    arc_stroke(pen, 410, 250, 290, 190, 90, 270, flat=True)
    vstroke(pen, 470, -140, XT)

@_g
def r(pen):
    vstroke(pen, 130, RAD, XT)
    hstroke(pen, 150, 430, 400)
    vstroke(pen, 430, 370, 430)

@_g
def s(pen):
    arc_stroke(pen, 300, 345, 170, 95, 45, 270)
    arc_stroke(pen, 300, 155, 170, 95, 225, 450)

@_g
def t(pen):
    vstroke(pen, 300, RAD, 540)
    hstroke(pen, 200, 400, 540)

@_g
def u(pen):
    vstroke(pen, 130, RAD, XT)
    vstroke(pen, 470, RAD, XT)
    hstroke(pen, 130, 470, XB)

@_g
def v(pen):
    diag(pen, 130, XT, 300, RAD)
    diag(pen, 470, XT, 300, RAD)

@_g
def w(pen):
    diag(pen, 130, XT, 250, RAD)
    diag(pen, 250, RAD, 300, 330)
    diag(pen, 300, 330, 360, RAD)
    diag(pen, 360, RAD, 470, XT)

@_g
def x(pen):
    diag(pen, 150, XT, 450, RAD)
    diag(pen, 450, XT, 150, RAD)

@_g
def y(pen):
    diag(pen, 130, XT, 300, RAD)
    diag(pen, 470, XT, 300, RAD)
    vstroke(pen, 470, -140, 240)

@_g
def z(pen):
    hstroke(pen, 160, 440, XT)
    diag(pen, 430, 440, 170, RAD)
    hstroke(pen, 160, 440, XB)
