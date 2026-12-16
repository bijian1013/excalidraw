from lib import hstroke, vstroke, diag, arc_stroke, ring, CAP, RAD

DIGITS = {}
XL, XR = 150, 450
TOP, MID, BOT = CAP - RAD, 340, RAD

def _g(fn):
    DIGITS[fn.__name__] = fn
    return fn

@_g
def zero(pen):
    ring(pen, 300, 350, 160, 290)

@_g
def one(pen):
    vstroke(pen, 300, RAD, TOP)
    diag(pen, 170, 540, 290, TOP)
    hstroke(pen, 180, 430, BOT)

@_g
def two(pen):
    arc_stroke(pen, 300, 470, 190, 130, -80, 160)
    diag(pen, 330, 330, 170, RAD)
    hstroke(pen, 160, 450, BOT)

@_g
def three(pen):
    arc_stroke(pen, 300, 460, 190, 140, -60, 160)
    arc_stroke(pen, 300, 200, 190, 140, 200, 420)

@_g
def four(pen):
    vstroke(pen, 450, RAD, TOP)
    vstroke(pen, 150, 470, TOP)
    hstroke(pen, 150, 450, 400)

@_g
def five(pen):
    hstroke(pen, 160, 450, TOP)
    vstroke(pen, 150, 460, 620)
    arc_stroke(pen, 300, 190, 190, 130, 200, 410)

@_g
def six(pen):
    ring(pen, 300, 210, 170, 150)
    arc_stroke(pen, 300, 500, 170, 140, -30, 250)

@_g
def seven(pen):
    hstroke(pen, 160, 450, TOP)
    diag(pen, 440, 640, 200, 80)

@_g
def eight(pen):
    ring(pen, 300, 510, 120, 150)
    ring(pen, 300, 190, 170, 130)

@_g
def nine(pen):
    ring(pen, 300, 490, 170, 150)
    arc_stroke(pen, 300, 200, 170, 140, 110, 390)
