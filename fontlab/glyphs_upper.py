from lib import hstroke, vstroke, diag, arc_stroke, ring, CAP, XH, RAD

UPPER = {}
TH, MID, BOT = CAP - RAD, 340, RAD

def _g(fn):
    UPPER[fn.__name__] = fn
    return fn

@_g
def A(pen):
    diag(pen, 300, RAD, 120, TH)
    diag(pen, 300, RAD, 480, TH)
    hstroke(pen, 185, 415, 260)

@_g
def B(pen):
    vstroke(pen, 120, RAD, TH)
    arc_stroke(pen, 180, 515, 280, 125, -90, 90, flat=True)
    arc_stroke(pen, 180, 185, 300, 125, -90, 90, flat=True)

@_g
def C(pen):
    arc_stroke(pen, 300, 350, 180, 290, 60, 300)

@_g
def D(pen):
    vstroke(pen, 120, RAD, TH)
    arc_stroke(pen, 180, 350, 300, 290, -90, 90, flat=True)

@_g
def E(pen):
    vstroke(pen, 120, RAD, TH)
    hstroke(pen, 120, 480, TH)
    hstroke(pen, 120, 420, MID)
    hstroke(pen, 120, 480, BOT)

@_g
def F(pen):
    vstroke(pen, 120, RAD, TH)
    hstroke(pen, 120, 480, TH)
    hstroke(pen, 120, 420, MID)

@_g
def G(pen):
    arc_stroke(pen, 300, 350, 180, 290, 60, 300)
    hstroke(pen, 310, 480, 250)
    vstroke(pen, 480, 250, 470)

@_g
def H(pen):
    vstroke(pen, 120, RAD, TH)
    vstroke(pen, 480, RAD, TH)
    hstroke(pen, 120, 480, MID)

@_g
def I(pen):
    vstroke(pen, 300, RAD, TH)

@_g
def J(pen):
    vstroke(pen, 480, 260, TH)
    arc_stroke(pen, 420, 160, 120, 100, 90, 270)

@_g
def K(pen):
    vstroke(pen, 120, RAD, TH)
    diag(pen, 480, 640, 170, 400)
    diag(pen, 300, 300, 480, BOT)

@_g
def L(pen):
    vstroke(pen, 120, RAD, TH)
    hstroke(pen, 120, 480, BOT)

@_g
def M(pen):
    diag(pen, 120, RAD, 160, TH)
    diag(pen, 160, TH, 300, 340)
    diag(pen, 300, 340, 440, TH)
    diag(pen, 440, TH, 480, RAD)

@_g
def N(pen):
    vstroke(pen, 120, RAD, TH)
    vstroke(pen, 480, RAD, TH)
    diag(pen, 480, RAD, 140, TH)

@_g
def O(pen):
    ring(pen, 300, 350, 180, 290)

@_g
def P(pen):
    vstroke(pen, 120, RAD, TH)
    arc_stroke(pen, 180, 530, 300, 170, -90, 90, flat=True)

@_g
def Q(pen):
    ring(pen, 300, 350, 180, 290)
    diag(pen, 380, 160, 520, -30)

@_g
def R(pen):
    P(pen)
    diag(pen, 300, 380, 480, BOT)

@_g
def S(pen):
    arc_stroke(pen, 300, 510, 190, 130, 45, 270)
    arc_stroke(pen, 300, 190, 190, 130, 225, 450)

@_g
def T(pen):
    hstroke(pen, 120, 480, TH)
    vstroke(pen, 300, RAD, TH)

@_g
def U(pen):
    vstroke(pen, 120, 180, TH)
    vstroke(pen, 480, 180, TH)
    hstroke(pen, 120, 480, BOT)

@_g
def V(pen):
    diag(pen, 120, TH, 300, RAD)
    diag(pen, 480, TH, 300, RAD)

@_g
def W(pen):
    diag(pen, 120, TH, 250, RAD)
    diag(pen, 250, RAD, 300, 410)
    diag(pen, 300, 410, 360, RAD)
    diag(pen, 360, RAD, 480, TH)

@_g
def X(pen):
    diag(pen, 140, TH, 460, RAD)
    diag(pen, 460, TH, 140, RAD)

@_g
def Y(pen):
    diag(pen, 140, TH, 300, 290)
    diag(pen, 460, TH, 300, 290)
    vstroke(pen, 300, RAD, 290)

@_g
def Z(pen):
    hstroke(pen, 150, 470, TH)
    diag(pen, 450, 640, 160, RAD)
    hstroke(pen, 150, 470, BOT)
