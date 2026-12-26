#!/usr/bin/env python3
"""BodyGuard reader carrier board (single sided, through hole, traces only) for toner transfer.

Generates a 1:1 PDF (copper artwork for toner transfer, assembly view, notes) and PNG artwork, after checking the layout
(clearances and connectivity) in continuous geometry. Units are millimetres. Run: python3 make_pcb.py
"""
import math, os, sys

H = 55.0                       # board height; the ESP32 USB end is (almost) the bottom edge (width W is derived below)
ROW = float(os.environ.get("ROW_SPACING", "23.0"))   # distance between the two ESP32 socket rows (measure your board!)
PITCH = 2.54
XL, Y0 = 7.5, 4.7             # the wire pads sit between the two ESP32 rows; the left strip (x < XL) holds the external 5 V power section
XR = XL + ROW
XC = XL + ROW / 2
XB = XR - 3.5                   # signal pads next to the right row (soldered wires)
XB2 = XB - PITCH                # GND bus column (and 3V3 pad of the chip reader)
XB3 = XB2 - PITCH               # 5 V bus column
XA = XL + 3.5                   # buzzer pads next to the left row
Y = lambda i: round(Y0 + PITCH * i, 3)

# ---- GM65 QR scanner (board + camera head on a flat cable) and 7941W chip reader, both mounted on the board on stand-offs.
# All values are measured by the owner except the 7941W hole positions (estimated from a photo: check them on the printout).
GM_W, GM_L, GM_HEAD = 28.0, 36.0, 14.0                # board width/length, the camera head sticks out beyond the far end
GM_HOLE_X, GM_HOLE_NEAR, GM_HOLE_FAR = 25.0, 7.0, 35.0 # hole spacing across, distance of the near/far holes from the connector edge
HEAD_CUT_W, HEAD_CUT_L = 22.0, 15.0                    # cut-out in the board for the camera head (head 20 x 12 x 15 mm)
RW_L, RW_W = 48.0, 25.0                                # 7941W size (thickness 5 mm)
RW_HOLES = [(6.0, 4.8), (43.6, 18.2)]                  # (along the length, along the width) from the top-left corner, landscape
RW_X0 = XR + 2.5 + 4.0 - RW_HOLES[0][0]                # the left hole sits 4 mm right of the ESP32 edge, the long side runs across the board
GMX = RW_X0 + RW_L / 2                                 # the GM65 and the 7941W share the same centre line
GM_SOUTH = H - 2.0                                     # connector edge of the GM65 (south), the camera head points north
GM_NORTH = GM_SOUTH - GM_L
RW_Y0 = GM_NORTH + GM_L / 2 - RW_W / 2
CUT = (GMX - HEAD_CUT_W / 2, GM_NORTH - HEAD_CUT_L, HEAD_CUT_W, HEAD_CUT_L)   # x, y (top), width, height
# power section on the right of the 7941W: three columns GND | 5 V rail | external 5 V input
XQ1 = max(RW_X0 + RW_HOLES[1][0] + 4.15, RW_X0 + RW_L + 3.2)   # the 12 V screw terminals (body 10.4 mm wide) must stay clear of the 7941W outline
XQ2 = XQ1 + PITCH
XQ3 = XQ2 + PITCH
W = round(XQ3 + 3.0, 1)                                # board width (rectangle)
LANE = round(Y(18) + 2.5, 3)                           # 5 V trunk runs under the last pin row of the ESP32
GNDY = 23.5                                            # GND trunk runs across the board between the camera cut-out and the mount pads

# ESP32 NodeMCU-32S, view from the component side (antenna at the top, USB at the bottom)
LEFT = ["3V3", "EN", "SVP", "SVN", "P34", "P35", "P32", "P33", "P25", "P26", "P27", "P14", "P12", "GND", "P13", "SD2", "SD3", "CMD", "5V"]
RIGHT = ["GND", "P23", "P22", "TX", "RX", "P21", "GND", "P19", "P18", "P5", "P17", "P16", "P4", "P0", "P2", "P15", "SD1", "SD0", "CLK"]
NETOF = {("L", 0): "3V3", ("L", 10): "BZA", ("L", 11): "BZB", ("L", 13): "GND", ("L", 18): "5V",
         ("R", 5): "CHIPTX", ("R", 6): "GND", ("R", 7): "G19", ("R", 8): "G18", ("R", 10): "CANTX", ("R", 11): "CANRX", ("R", 12): "LEDOUT", ("R", 14): "LEDIN"}

pads = []   # dict(name, x, y, d, net, drill)
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))

for i, n in enumerate(LEFT):
    pad(f"ESP.L{i}:{n}", XL, Y(i), NETOF.get(("L", i), f"NC.L{i}"))
for i, n in enumerate(RIGHT):
    pad(f"ESP.R{i}:{n}", XR, Y(i), NETOF.get(("R", i), f"NC.R{i}"))

# ---- every module is connected with its own wires soldered into pads between the ESP32 rows (GM65, chip reader, light strips, power).
# Chip reader 7941W (own antenna at the box wall): 3V3, TX, GND.
pad("JC.3V3", XB2, Y(4), "3V3"); pad("JC.TX", XB, Y(5), "CHIPTX"); pad("JC.GND", XB, Y(6), "GND")
# GM65: ESP TX (GPIO19) -> GM65 RX, ESP RX (GPIO18) <- GM65 TX, 5 V and GND.
pad("JG.RX", XB, Y(7), "G19"); pad("JG.TX", XB, Y(8), "G18"); pad("JG.GND", XB2, Y(7), "GND"); pad("JG.VCC", XB3, Y(8), "5V")
# CAN bus module (Waveshare SN65HVD230, plus the classroom readers later): only the two signals get pads here, 3V3 and GND are taken from the
# 7941W pads (a second wire into the same pad). TX -> GPIO17, RX <- GPIO16.
pad("CAN.TX", XB, Y(10), "CANTX"); pad("CAN.RX", XB, Y(11), "CANRX")
# Light strips: 3-pad rows (5 V, GND, DATA) and an inline 220 ohm resistor in the data wire.
pad("JL1.5V", XB3, Y(12), "5V"); pad("JL1.GND", XB2, Y(12), "GND"); pad("JL1.DATA", XB, Y(12), "LEDOUT")
pad("JL2.5V", XB3, Y(14), "5V"); pad("JL2.GND", XB2, Y(14), "GND"); pad("JL2.DATA", XB, Y(14), "LEDIN")
# Passive buzzer between GPIO27 and GPIO14.
pad("BZ.A", XA, Y(10), "BZA"); pad("BZ.B", XA, Y(11), "BZB")
# Power section on the right of the 7941W: J1 = external 5 V input (the rocker switch goes in its + wire), D1 = diode into the 5 V rail,
# C1 = 470 uF, PL = power indicator LED (1 kohm in its wire).
pad("PL.+", XQ2, 8.0, "5V"); pad("PL.-", XQ1, 8.0, "GND")
pad("J1.5V", XQ3, 30.0, "5VIN"); pad("J1.GND", XQ1, 30.0, "GND")
pad("C1.+", XQ2, 37.0, "5V"); pad("C1.-", XQ1, 37.0, "GND")
# 12 V supply (one adapter feeds everything). Two 2-pole screw terminals (pitch 5.08 mm) sit next to the camera cut-out at the north edge: adapter (top)
# and bus cable to the classroom nodes (below it), +12 V in the left column, GND in the right one. Under them the wires of the MP1584 input (the module
# sits off the board on wires; its 5.2 V output goes to the J1 pads). The 12 V copper never meets the 5 V copper.
TXL = CUT[0] + CUT[2] + 6.5; TXR = TXL + 2 * PITCH; TYA, TYB, TYM = 6.0, 13.6, 19.0
pad("TA.+", TXL, TYA, "V12", d=2.3, drill=1.3); pad("TA.-", TXR, TYA, "GND", d=2.3, drill=1.3)
pad("TB.+", TXL, TYB, "V12", d=2.3, drill=1.3); pad("TB.-", TXR, TYB, "GND", d=2.3, drill=1.3)
pad("MI.+", TXL, TYM, "V12"); pad("MI.-", TXR, TYM, "GND")
pad("D1.A", XQ3, 44.0, "5VIN"); pad("D1.K", XQ2, 44.0, "5V")
# Stand-off pads (M3): GM65 on four 5 mm stand-offs, 7941W on two tall stand-offs. Drilled 3.2 mm, no electrical function.
MOUNT = [("GM.H1", GMX - GM_HOLE_X / 2, GM_SOUTH - GM_HOLE_NEAR), ("GM.H2", GMX + GM_HOLE_X / 2, GM_SOUTH - GM_HOLE_NEAR),
         ("GM.H3", GMX - GM_HOLE_X / 2, GM_SOUTH - GM_HOLE_FAR), ("GM.H4", GMX + GM_HOLE_X / 2, GM_SOUTH - GM_HOLE_FAR),
         ("RW.H1", RW_X0 + RW_HOLES[0][0], RW_Y0 + RW_HOLES[0][1]), ("RW.H2", RW_X0 + RW_HOLES[1][0], RW_Y0 + RW_HOLES[1][1])]
for nm, mx, my in MOUNT: pad(nm, mx, my, "NC." + nm, d=4.4, drill=3.2)
LINKS = []

SIG, RAIL = 1.0, 1.5
traces = []   # dict(net, w, pts)
def tr(net, pts, w=SIG): traces.append(dict(net=net, w=w, pts=[(round(x, 3), round(y, 3)) for x, y in pts]))

tr("BZA", [(XL, Y(10)), (XA, Y(10))])
tr("BZB", [(XL, Y(11)), (XA, Y(11))])
tr("3V3", [(XL, Y(0)), (XB2, Y(0)), (XB2, Y(4))], RAIL)
tr("CHIPTX", [(XB, Y(5)), (XR, Y(5))])
tr("GND", [(XR, Y(6)), (XB2, Y(6)), (XB2, Y(14))], RAIL)   # GND bus: GND pin of the ESP32 and all GND pads
tr("G19", [(XB, Y(7)), (XR, Y(7))]); tr("G18", [(XB, Y(8)), (XR, Y(8))])
tr("CANTX", [(XB, Y(10)), (XR, Y(10))]); tr("CANRX", [(XB, Y(11)), (XR, Y(11))])
tr("LEDOUT", [(XB, Y(12)), (XR, Y(12))]); tr("LEDIN", [(XB, Y(14)), (XR, Y(14))])
tr("5V", [(XL, Y(18)), (XB3, Y(18)), (XB3, Y(8))], RAIL)   # 5 V bus: 5 V pin of the ESP32 and all 5 V pads
tr("5V", [(XL, Y(18)), (XL, LANE), (XQ2, LANE), (XQ2, 8.0)], RAIL)   # 5 V trunk: ESP32 5 V pin along the bottom to D1, C1 and the indicator LED
tr("GND", [(XR, Y(6)), (XR + 2.7, Y(6)), (XR + 2.7, GNDY), (XQ1, GNDY), (XQ1, 8.0)], RAIL)   # GND trunk across the board to J1, C1 and the LED
tr("GND", [(XQ1, 8.0), (XQ1, 37.0)], RAIL)
tr("V12", [(TXL, TYA), (TXL, TYM)], RAIL)
tr("GND", [(TXR, TYA), (TXR, TYM), (XQ1, TYM)], RAIL)
tr("5VIN", [(XQ3, 30.0), (XQ3, 44.0)], RAIL)
HOLES = [(3.5, 3.5), (3.5, H - 3.5), (W - 3.5, 3.5), (XR + 6.0, 49.0)]   # the fourth leg sits between the ESP32 and the GM65, the right strip is full of copper   # M3 mounting holes
HOLE_D, HOLE_KEEPOUT = 3.2, 2.75

# ---------------------------------------------------------------- checks (continuous geometry)
GAP = 0.6
def seg_dist(p, q, a, b):
    def pt_seg(pt, s, e):
        sx, sy = s; ex, ey = e; dx, dy = ex - sx, ey - sy
        l2 = dx * dx + dy * dy
        t = 0 if l2 == 0 else max(0, min(1, ((pt[0] - sx) * dx + (pt[1] - sy) * dy) / l2))
        return math.hypot(pt[0] - (sx + t * dx), pt[1] - (sy + t * dy))
    def cross(o, a1, b1): return (a1[0] - o[0]) * (b1[1] - o[1]) - (a1[1] - o[1]) * (b1[0] - o[0])
    if (cross(p, q, a) * cross(p, q, b) < 0) and (cross(a, b, p) * cross(a, b, q) < 0): return 0.0
    return min(pt_seg(p, a, b), pt_seg(q, a, b), pt_seg(a, p, q), pt_seg(b, p, q))
def segs(t): return list(zip(t["pts"][:-1], t["pts"][1:]))
def d_tt(t1, t2): return min(seg_dist(a, b, c, d) for a, b in segs(t1) for c, d in segs(t2)) - (t1["w"] + t2["w"]) / 2
def d_tp(t, p): return min(seg_dist(a, b, (p["x"], p["y"]), (p["x"], p["y"])) for a, b in segs(t)) - t["w"] / 2 - p["d"] / 2
def d_pp(p, q): return math.hypot(p["x"] - q["x"], p["y"] - q["y"]) - (p["d"] + q["d"]) / 2

def check():
    errs = []
    for i, p in enumerate(pads):
        for q in pads[i + 1:]:
            if p["net"] != q["net"] and d_pp(p, q) < GAP: errs.append(f"pad-pad {p['name']} / {q['name']}: {d_pp(p, q):.2f}")
    for t in traces:
        for p in pads:
            if t["net"] != p["net"] and d_tp(t, p) < GAP: errs.append(f"trace({t['net']})-pad {p['name']}: {d_tp(t, p):.2f}")
    for i, t in enumerate(traces):
        for u in traces[i + 1:]:
            if t["net"] != u["net"] and d_tt(t, u) < GAP: errs.append(f"trace {t['net']} / {u['net']}: {d_tt(t, u):.2f}")
    for hx, hy in HOLES:
        hp = dict(x=hx, y=hy, d=HOLE_KEEPOUT * 2 - 0.0, net="HOLE")
        for p in pads:
            if d_pp(hp, p) < 0: errs.append(f"hole near {p['name']}")
        for t in traces:
            if d_tp(t, hp) < 0: errs.append(f"hole near trace {t['net']}")
    # the cut-out for the camera head must stay free of copper (and keep 1 mm from every pad and trace)
    cx0, cy0, cw, ch = CUT
    def in_cut(x, y, r): return cx0 - 1 - r < x < cx0 + cw + 1 + r and cy0 - 1 - r < y < cy0 + ch + 1 + r
    for p in pads:
        if not p["name"].startswith("GM.H") and in_cut(p["x"], p["y"], p["d"] / 2): errs.append(f"pad {p['name']} in the cut-out")
    for t in traces:
        for (xa, ya), (xb, yb) in segs(t):
            for k in range(21):
                x, y = xa + (xb - xa) * k / 20, ya + (yb - ya) * k / 20
                if in_cut(x, y, t["w"] / 2): errs.append(f"trace {t['net']} in the cut-out"); break
    for nm, mx, my in MOUNT:     # drilling a stand-off hole right at the cut-out edge would break the board
        dx = max(cx0 - mx, 0, mx - (cx0 + cw)); dy = max(cy0 - my, 0, my - (cy0 + ch))
        if math.hypot(dx, dy) < (0.9 if nm.startswith("GM.H") else 1.2): errs.append(f"mount hole {nm} too close to the cut-out")
    # edges
    for p in pads:
        if min(p["x"], p["y"], W - p["x"], H - p["y"]) < p["d"] / 2 + 1.0: errs.append(f"pad {p['name']} too close to the edge")
    for t in traces:
        for x, y in t["pts"]:
            if min(x, y, W - x, H - y) < t["w"] / 2 + 1.0: errs.append(f"trace {t['net']} too close to the edge")
    # connectivity: union-find of touching copper
    items = [("p", i) for i in range(len(pads))] + [("t", i) for i in range(len(traces))]
    parent = {k: k for k in items}
    def find(k):
        while parent[k] != k: parent[k] = parent[parent[k]]; k = parent[k]
        return k
    def union(a, b): parent[find(a)] = find(b)
    for i, t in enumerate(traces):
        for j, p in enumerate(pads):
            if d_tp(t, p) <= 0.0: union(("t", i), ("p", j))
        for j in range(i + 1, len(traces)):
            if d_tt(t, traces[j]) <= 0.0: union(("t", i), ("t", j))
    for i, p in enumerate(pads):
        for j in range(i + 1, len(pads)):
            if d_pp(p, pads[j]) <= 0.0: union(("p", i), ("p", j))
    pidx = {p["name"]: i for i, p in enumerate(pads)}
    for na, nb in LINKS: union(("p", pidx[na]), ("p", pidx[nb]))
    comp = {}
    for k in items: comp.setdefault(find(k), []).append(k)
    nets = {}
    for i, p in enumerate(pads): nets.setdefault(p["net"], []).append(i)
    for net, idx in nets.items():
        if net.startswith("NC") or len(idx) < 2: continue
        roots = {find(("p", i)) for i in idx}
        if net == "GND":
            # the GND pins of the ESP32 board are common inside the module, so each GND island only needs one of them
            for r in roots:
                if not any(pads[i]["name"].startswith("ESP.") and find(("p", i)) == r for i in idx):
                    errs.append("GND island without an ESP32 GND pin: " + str([pads[i]["name"] for i in idx if find(("p", i)) == r]))
        elif len(roots) > 1: errs.append(f"net {net} is not fully connected: {[pads[i]['name'] for i in idx]}")
    for r, members in comp.items():
        ns = {(pads[i]["net"] if k == "p" else traces[i]["net"]) for k, i in members}
        if len(ns) > 1: errs.append(f"SHORT between nets {sorted(ns)}")
    return errs

# ---------------------------------------------------------------- rendering
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))

def render_png(path, mirrored=False, dpi=600, ss=3, onebit=False):
    px = dpi / 25.4 * ss
    pad_m = 4.0   # white margin (mm)
    Wp, Hp = int((W + 2 * pad_m) * px), int((H + 2 * pad_m) * px)
    img = Image.new("L", (Wp, Hp), 255)
    d = ImageDraw.Draw(img)
    def X(x): return (pad_m + ((W - x) if mirrored else x)) * px
    def Yy(y): return (pad_m + y) * px
    def disc(x, y, r, fill):
        d.ellipse([X(x) - r * px, Yy(y) - r * px, X(x) + r * px, Yy(y) + r * px], fill=fill)
    for t in traces:
        pts = t["pts"]
        for (x1, y1), (x2, y2) in zip(pts[:-1], pts[1:]):
            d.line([X(x1), Yy(y1), X(x2), Yy(y2)], fill=0, width=max(1, int(t["w"] * px)))
        for x, y in pts: disc(x, y, t["w"] / 2, 0)
    for p in pads:
        disc(p["x"], p["y"], p["d"] / 2, 0)
        disc(p["x"], p["y"], 0.25, 255)        # centre mark for the drill
    cx0, cy0, cw, ch = CUT                      # cut-out for the camera head: thin outline, saw it out after etching
    xa, xb = sorted([X(cx0), X(cx0 + cw)])
    d.rectangle([xa, Yy(cy0), xb, Yy(cy0 + ch)], outline=0, width=max(1, int(0.15 * px)))
    for hx, hy in HOLES:
        disc(hx, hy, 0.25, 0)                  # tiny dot only: drill centre of a mounting hole, no copper ring
        d.ellipse([X(hx) - 0.4 * px, Yy(hy) - 0.4 * px, X(hx) + 0.4 * px, Yy(hy) + 0.4 * px], outline=0, width=max(1, int(0.1 * px)))
    # corner marks outside the board (cut guide)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0, y0 = ((W - cx) if mirrored else cx), cy
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 3.0) * px, (pad_m + y0 + sy * 0.6) * px], fill=0, width=max(1, int(0.15 * px)))
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 3.0) * px], fill=0, width=max(1, int(0.15 * px)))
    img = img.resize((Wp // ss, Hp // ss), Image.LANCZOS).convert("1", dither=Image.NONE) if onebit else img.resize((Wp // ss, Hp // ss), Image.LANCZOS)
    img.save(path, dpi=(dpi, dpi))

# ---------------------------------------------------------------- PDF (vector, 1:1)
def pad_of(name): return next(p for p in pads if p["name"] == name)

def render_pdf(path):
    from reportlab.pdfgen import canvas
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    fd = "/usr/share/fonts/truetype/dejavu/"
    pdfmetrics.registerFont(TTFont("DV", fd + "DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("DVB", fd + "DejaVuSans-Bold.ttf"))
    PW, PH = 210.0, 297.0
    c = canvas.Canvas(path, pagesize=(PW * mm, PH * mm))
    c.setTitle("BodyGuard reader board (single sided)")

    def text(x, y, s, size=9, bold=False, color=(0, 0, 0), align="l", bg=False):
        font = "DVB" if bold else "DV"
        if bg:
            w = pdfmetrics.stringWidth(s, font, size) / mm
            x0 = x if align == "l" else (x - w / 2 if align == "c" else x - w)
            c.setFillColorRGB(1, 1, 1); c.rect((x0 - 0.6) * mm, (y - 0.9) * mm, (w + 1.2) * mm, (size * 0.3528 + 0.9) * mm, stroke=0, fill=1)
        c.setFillColorRGB(*color); c.setFont(font, size)
        {"l": c.drawString, "c": c.drawCentredString, "r": c.drawRightString}[align](x * mm, y * mm, s)

    def board_frame(ox, oy, mirrored):
        fx = (lambda x: ox + (W - x)) if mirrored else (lambda x: ox + x)
        fy = lambda y: oy + (H - y)
        c.setLineCap(1); c.setLineJoin(1)
        for t in traces:
            c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(t["w"] * mm)
            p = c.beginPath(); p.moveTo(fx(t["pts"][0][0]) * mm, fy(t["pts"][0][1]) * mm)
            for x, y in t["pts"][1:]: p.lineTo(fx(x) * mm, fy(y) * mm)
            c.drawPath(p, stroke=1, fill=0)
        for pd in pads:
            c.setFillColorRGB(0, 0, 0); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, pd["d"] / 2 * mm, stroke=0, fill=1)
            c.setFillColorRGB(1, 1, 1); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, 0.25 * mm, stroke=0, fill=1)
        return fx, fy

    # ---- page 1: copper artwork for toner transfer. The pad coordinates are in the component side view. The paper is pressed face down
    # onto the copper, which flips it once, so the print itself must NOT be mirrored: it is the component side view, and the transferred
    # copper then reads correctly when you look at the copper side (as a mirror image of the component side).
    ox, oy = (PW - W) / 2, 165.0
    text(PW / 2, 280, "BodyGuard čítačka: cesty na plošný spoj", 15, True, align="c")
    text(PW / 2, 273.5, "NEZRKADLENE, na prenos tonera žehličkou (pri prenose sa obrázok otočí).", 9, align="c")
    text(PW / 2, 269.3, "Tlačte v mierke 100 % (Skutočná veľkosť), laserová tlačiareň.", 9, align="c")
    text(PW / 2, 264.2, "Toner patrí na medenú stranu. Rozmer dosky %.1f × %.1f mm. Jednostranná doska, len cesty (žiadne plochy medi)." % (W, H), 9, align="c")
    fx1, fy1 = board_frame(ox, oy, False)
    c.setLineWidth(0.15 * mm); c.setStrokeColorRGB(0, 0, 0)
    c.rect(fx1(CUT[0]) * mm, fy1(CUT[1] + CUT[3]) * mm, CUT[2] * mm, CUT[3] * mm, stroke=1, fill=0)   # cut-out outline
    c.setLineWidth(0.15 * mm); c.setStrokeColorRGB(0, 0, 0)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0 = ox + cx; y0 = oy + (H - cy)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 3.0) * mm, (y0 - sy * 0.6) * mm)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 3.0) * mm)
    c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(0.3 * mm)
    c.line(55 * mm, 125 * mm, 155 * mm, 125 * mm); c.line(55 * mm, 123 * mm, 55 * mm, 127 * mm); c.line(155 * mm, 123 * mm, 155 * mm, 127 * mm)
    text(PW / 2, 128, "Kontrola mierky: táto čiara musí mať presne 100 mm (a nepoužívajte „prispôsobiť stránke“).", 8.5, align="c")
    text(PW / 2, 112, "Pred leptaním: výtlačok je pohľad zo strany súčiastok. Priložte k nemu päty ESP32 a lišty zo strany tonera a overte rozstup.", 9, align="c")
    text(PW / 2, 106, "Rozstup radov pätíc ESP32 je %.2f mm (zmerajte svoju dosku, pozri strana 3)." % ROW, 9, align="c")
    c.showPage()

    # ---- page 2: assembly (component side, copper shown through the board), enlarged
    S = min(3.0, 190.0 / W)
    ox, oy = (PW - W * S) / 2, 297 - 38 - H * S
    text(PW / 2, 283, "Osadenie (pohľad zhora, strana súčiastok)", 15, True, align="c")
    text(PW / 2, 276.5, "Šedé cesty sú na spodnej strane dosky (zväčšené %.1f×, nie na tlač). Súčiastky a moduly sa zapájkujú zo spodnej strany." % S, 9, align="c")
    fx = lambda x: ox + x * S
    fy = lambda y: oy + (H - y) * S
    c.setStrokeColorRGB(0.2, 0.2, 0.2); c.setLineWidth(0.4 * mm); c.rect(ox * mm, oy * mm, W * S * mm, H * S * mm, stroke=1, fill=0)
    c.setLineCap(1); c.setLineJoin(1)
    for t in traces:
        c.setStrokeColorRGB(0.72, 0.72, 0.72); c.setLineWidth(t["w"] * S * mm)
        p = c.beginPath(); p.moveTo(fx(t["pts"][0][0]) * mm, fy(t["pts"][0][1]) * mm)
        for x, y in t["pts"][1:]: p.lineTo(fx(x) * mm, fy(y) * mm)
        c.drawPath(p, stroke=1, fill=0)
    for pd in pads:
        c.setFillColorRGB(0.72, 0.72, 0.72); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, pd["d"] / 2 * S * mm, stroke=0, fill=1)
        c.setFillColorRGB(1, 1, 1); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, 0.3 * S * mm, stroke=0, fill=1)
    for hx, hy in HOLES:
        c.setStrokeColorRGB(0.2, 0.2, 0.2); c.setLineWidth(0.25 * mm); c.circle(fx(hx) * mm, fy(hy) * mm, HOLE_D / 2 * S * mm, stroke=1, fill=0)
    for nm, mx, my in MOUNT:
        c.setStrokeColorRGB(0.2, 0.2, 0.2); c.setLineWidth(0.25 * mm); c.circle(fx(mx) * mm, fy(my) * mm, 3.2 / 2 * S * mm, stroke=1, fill=0)
    blue, orange, green, red = (0.1, 0.35, 0.7), (0.85, 0.4, 0.0), (0, 0.5, 0.1), (0.8, 0, 0)
    # GM65 (board + camera head), 7941W and the head cut-out
    gmx0, gmx1 = GMX - GM_W / 2, GMX + GM_W / 2
    c.setStrokeColorRGB(*green); c.setLineWidth(0.5 * mm); c.setDash(3, 2)
    c.rect(fx(gmx0) * mm, fy(GM_SOUTH) * mm, GM_W * S * mm, GM_L * S * mm, stroke=1, fill=0)
    c.setDash(); c.setStrokeColorRGB(*red); c.setLineWidth(0.5 * mm)
    c.rect(fx(CUT[0]) * mm, fy(CUT[1] + CUT[3]) * mm, CUT[2] * S * mm, CUT[3] * S * mm, stroke=1, fill=0)
    c.setStrokeColorRGB(*orange); c.setLineWidth(0.5 * mm); c.setDash(4, 2)
    c.rect(fx(RW_X0) * mm, fy(RW_Y0 + RW_W) * mm, RW_L * S * mm, RW_W * S * mm, stroke=1, fill=0)
    c.setDash()
    # 2-pole screw terminals 5.08 mm next to the camera cut-out (adapter above, bus cable below): body about 10.4 x 7.6 mm, pins in the middle
    purple = (0.55, 0.1, 0.75)
    c.setStrokeColorRGB(*purple); c.setLineWidth(0.5 * mm); c.setDash(2, 1.5)
    for ty in (TYA, TYB):
        c.rect(fx(TXL - 2.66) * mm, fy(ty + 3.8) * mm, 10.4 * S * mm, 7.6 * S * mm, stroke=1, fill=0)
    c.setDash()
    for ty, nm in ((TYA, "adaptér"), (TYB, "zbernica")):
        text(fx(TXL - 2.66) + 0.6, fy(ty - 3.8) + 0.7, nm, 5.4, True, purple, "l", bg=True)
        text(fx(TXL), fy(ty) - 0.9 + 0.3 * S, "+12 V", 5.2, True, (0.8, 0, 0), "c", bg=True); text(fx(TXR), fy(ty) - 0.9 + 0.3 * S, "GND", 5.2, True, (0, 0, 0), "c", bg=True)
    text(fx(TXL), fy(TYM) - 0.9 + 0.3 * S, "+", 6, True, (0.8, 0, 0), "c", bg=True); text(fx(TXR), fy(TYM) - 0.9 + 0.3 * S, "−", 6, True, (0, 0, 0), "c", bg=True)
    text(fx((TXL + TXR) / 2), fy(TYM + 2.4) - 2.2, "MP1584 IN", 5.6, True, (0, 0, 0), "c", bg=True)
    text(fx(GMX), fy(GM_NORTH + 5), "GM65", 10, True, green, "c", bg=True)
    text(fx(GMX), fy(GM_NORTH + 5) - 4.0, "objektív k sklu, kamera hore", 6.4, False, green, "c", bg=True)
    text(fx(GMX), fy(GM_NORTH + 5) - 7.4, "bzučiak GM65 odpájkovať", 6.0, False, green, "c", bg=True)
    text(fx(GMX), fy(CUT[1] + CUT[3] / 2) - 1.2, "výrez pre kameru", 6.8, True, red, "c", bg=True)
    text(fx(GMX), fy(RW_Y0 + RW_W / 2) - 1.2, "7941W (cievka k zadnej stene)", 6.8, True, orange, "c", bg=True)
    for nm, mx, my in MOUNT:
        col = orange if nm.startswith("RW") else green
        text(fx(mx), fy(my) + 2.6 * S * 0.4 + 0.2, "5 mm" if nm.startswith("GM") else "~20 mm", 5.6, True, col, "c", bg=True)
    # ESP32 outline
    c.setStrokeColorRGB(*blue); c.setLineWidth(0.5 * mm); c.setDash(3, 2)
    c.rect(fx(XL - 1.7) * mm, fy(Y(18) + 3.9) * mm, (ROW + 3.4) * S * mm, (Y(18) - Y(0) + 3.9 + 4.5) * S * mm, stroke=1, fill=0)
    c.setDash()
    text(fx(XC), fy(Y(1)) - 1, "ESP32", 11, True, blue, "c", bg=True)
    text(fx(XC), fy(Y(1)) - 5.4, "anténa hore, USB dole", 8, False, blue, "c", bg=True)
    text(fx(XC), fy(Y(1)) - 9.4, "(päty zasuňte do pätíc)", 7.5, False, blue, "c", bg=True)
    black = (0, 0, 0)
    # labels of the wire pads (each module is connected with its own wires, soldered into these pads from the copper side)
    def lab(key, s_, dx, dy, bold=True, size=6.8, col=black, align="l"):
        p = pad_of(key); text(fx(p["x"]) + dx, fy(p["y"]) - 0.9 + dy, s_, size, bold, col, align, bg=True)
    # chip reader 7941W
    lab("JC.3V3", "3V3", 0, 1.2 * S, col=orange)
    text(fx(pad_of("JC.3V3")["x"]) - 1.6 * S, fy(pad_of("JC.3V3")["y"]) - 0.9, "7941W:", 6.8, True, orange, "r", bg=True)
    # GM65
    lab("JG.GND", "GND", -1.6 * S, 0, align="r"); lab("JG.VCC", "5V", -1.6 * S, 0, align="r")
    # light strips
    for k, nm, col in [("1", "pásiky von (sklo)", green), ("2", "pásiky dnu (vrátnica)", red)]:
        lab(f"JL{k}.GND", "GND", 0, 1.2 * S, size=6.0)
        lab(f"JL{k}.5V", nm, -1.6 * S, 0, col=col, align="r", size=6.2)
    # buzzer
    pa, pb = pad_of("BZ.A"), pad_of("BZ.B")
    text(fx(pa["x"]) + 1.6 * S, fy(pa["y"]) - 0.9 + 0.3 * S, "bzučiak 2 drôty", 6.2, True, black, "l", bg=True)
    # power section labels (right strip, columns: GND | 5 V rail | external 5 V input)
    for key, nm in [("PL.-", "LED − | +"), ("J1.GND", "MP1584 OUT − | +"), ("C1.-", "C1 − | +"), ("D1.K", "D1 K | A")]:
        lab(key, nm, -1.6 * S, 0, size=6.2, align="r")
    # ESP pin names next to the used pins, outside the board rows
    for (side, i), net in NETOF.items():
        nm = (LEFT if side == "L" else RIGHT)[i]
        if side == "L": text(fx(XL) - 1.5 * S, fy(Y(i)) - 0.9, nm, 7.2, False, black, "r", bg=True)
        else:
            text(fx(XR) + 1.5 * S, fy(Y(i)) - 0.9, nm, 6.6, False, black, "l", bg=True)
    text(PW / 2, oy - 7, "Súčiastky (všetko cez otvor, zapájkované zo spodnej strany):", 10, True, align="c", bg=True)
    bom = ["2× pätica 1×19 pinov 2,54 mm (ESP32, rozstup radov %.2f mm). GM65, čítačka 7941W a LED pásiky sa pripájajú drôtmi do padov." % ROW,
           "Vpravo od 7941W (GND | 5 V | 5 V vstup): LED (kontrolka, rezistor 1 kΩ v drôte), J1 = výstup MP1584 (5,2 V),",
           "C1 470 µF/10 V (− vľavo, + vpravo), D1 1N5819 (K = prúžok vľavo, A vpravo). Vypínač do plusového drôtu zdierky.",
           "Bez diódy dajte drôt medzi pady D1 (A a K).",
           "Pri severnej hrane vedľa kamery: 2 svorky 5,08 mm (hore adaptér, dolu kábel zbernice), +12 V vľavo, GND vpravo.",
           "Pod svorkami sú pady vstupu MP1584 (+ vľavo, − vpravo).",
           "Svorky: diery 1,3 mm (pady 2,3 mm). Pady MP1584 IN: bežné drôty. Cesty +12 V a GND medzi nimi sú už nakreslené.",
           "GM65: 4 stĺpiky 5 mm do zelených padov, kamera hore (sever), objektív k sklu, hlava prejde výrezom. Bzučiak GM65 odpájkujte.",
           "7941W: 2 stĺpiky asi 20 mm (plastové) do oranžových padov, cievka k zadnej stene. Polohu dier overte na výtlačku (odhad z fotky).",
           "LED pásiky: pady „pásiky von (sklo)“ a „pásiky dnu (vrátnica)“ medzi radmi ESP32 (5V, GND, DATA), do dátového drôtu rezistor 220 Ω.",
           "Pasívny bzučiak: 2 drôty do padov BZ.",
           "Modul CAN (SN65HVD230): TX modulu na pad CAN TX (GPIO17), RX modulu na pad CAN RX (GPIO16), 3V3 a GND k padom 7941W (3V3, GND)."]
    for i, l in enumerate(bom): text(PW / 2, oy - 14 - 4.9 * i, l, 7.9, align="c", bg=True)
    # CAN module (SN65HVD230, Waveshare) drawn to scale 26.92 x 10.24 mm, same scale as the board; pins on the left, CANL/CANH header in the middle
    def can_inset(x0, y0, k):
        mw, mh = 26.92, 10.24
        ink = (0.1, 0.1, 0.1)
        c.setFillColorRGB(0.85, 0.92, 1); c.setStrokeColorRGB(*ink); c.setLineWidth(0.5 * mm); c.rect(x0 * mm, y0 * mm, mw * k * mm, mh * k * mm, stroke=1, fill=1)
        c.setStrokeColorRGB(0.5, 0.5, 0.5); c.setLineWidth(0.3 * mm); c.line((x0 + 23.24 * k) * mm, y0 * mm, (x0 + 23.24 * k) * mm, (y0 + mh * k) * mm)
        text(x0 + mw * k / 2, y0 + mh * k + 3.5, "CAN modul SN65HVD230 (Waveshare) 26,92 × 10,24 mm, v mierke dosky", 7.2, True, align="c")
        names = [("3.3V", (0.55, 0.1, 0.75), "pad 3V3 (pri 7941W)"), ("GND", (0, 0, 0), "pad GND (pri 7941W)"), ("CAN RX", (0, 0.6, 0.2), "pad CAN RX (GPIO16)"), ("CAN TX", (0, 0.35, 0.85), "pad CAN TX (GPIO17)")]
        for i, (nm, col, tgt) in enumerate(names):
            px_, py_ = x0 + 1.3 * k, y0 + mh * k / 2 + (1.5 - i) * 2.54 * k
            c.setFillColorRGB(*col); c.circle(px_ * mm, py_ * mm, 0.9 * k * mm, stroke=0, fill=1)
            c.setStrokeColorRGB(*col); c.setLineWidth(0.7 * mm); c.line(px_ * mm, py_ * mm, (x0 - 8) * mm, py_ * mm)
            text(px_ + 2.2 * k, py_ - 0.9, nm, 6.4, True, color=col); text(x0 - 9.5, py_ - 0.9, tgt, 6.4, color=col, align="r")
        yel_ = (0.75, 0.6, 0)
        for j, nm in enumerate(("CANL", "CANH")):
            px_, py_ = x0 + 17.0 * k, y0 + mh * k / 2 + (0.5 - j) * 2.54 * k
            c.setFillColorRGB(*yel_); c.circle(px_ * mm, py_ * mm, 0.9 * k * mm, stroke=0, fill=1)
            text(px_ + 2.2 * k, py_ - 0.9, nm, 6.4, True, color=yel_)
        text(x0 + 23.24 * k + 1.0, y0 + mh * k / 2 - 0.9, "výstupok", 5.2, color=(0.4, 0.4, 0.4))
        text(x0 + mw * k / 2, y0 - 5, "Poradie pinov podľa obrázka výrobcu (zhora: 3.3V, GND, CAN RX, CAN TX). Drôty k padom si ťaháte vy.", 5.6, align="c")
    can_inset(78, 36, S)
    c.showPage()

    # ---- page 3: notes
    y = 284
    def wrap(line, width_mm=166.0, size=8.6):
        words, cur, out = line.split(" "), "", []
        for w in words:
            t = (cur + " " + w).strip() if cur else w
            if pdfmetrics.stringWidth(t, "DV", size) / mm <= width_mm: cur = t
            else: out.append(cur); cur = "   " + w
        out.append(cur)
        return out
    def para(title, lines):
        nonlocal y
        text(20, y, title, 10.5, True); y -= 5.6
        for l in lines:
            for part in wrap(l): text(22, y, part, 8.6); y -= 4.5
        y -= 2.6
    para("Zapojenie pinov ESP32 (pohľad zhora, anténa hore)", [
        "Ľavý rad zhora: 3V3, EN, SVP, SVN, P34, P35, P32, P33, P25, P26, P27, P14, P12, GND, P13, SD2, SD3, CMD, 5V",
        "Pravý rad zhora: GND, P23, P22, TX, RX, P21, GND, P19, P18, P5, P17, P16, P4, P0, P2, P15, SD1, SD0, CLK",
        "Používané piny: P27 a P14 bzučiak, P21 ← TX čítačky čipov 7941W, P19 → RX čítačky GM65, P18 ← TX čítačky GM65,",
        "P4 dáta LED pásikov k sklu (vonku), P2 dáta LED pásikov do vrátnice (dnu), 5V a GND napájanie, 3V3 → napájanie 7941W (ľavý rad).",
        "Pred leptaním porovnajte popisy na svojej doske s týmto zoznamom (doska ESP32 môže mať iné poradie)."])
    para("Firmvér pre túto dosku", [
        "V bodyguard_reader.ino nastavte BOARD_PCB na 2 a v Arduino IDE doinštalujte knižnicu Adafruit NeoPixel.",
        "Dva pásiky sú vo vnútri každého reťazca zapojené do série. Ak sa pri prečítaní zelená \"hladina\" nehýbe na oboch stranách rovnako,",
        "prepnite STRIP_B_REVERSED. Jas upravuje LED_BRIGHTNESS (predvolene 60 z 255). Pozor: magnetický bzučiak (odpor desiatky Ω) potrebuje v sérii 47 až 100 Ω."])
    para("Čítačka čipov 7941W: ako sa pripája", [
        "Modul má vlastnú anténu (cievka na doske), nesmie byť pri kovových stĺpikoch. Použite plastové stĺpiky a cievku nasmerujte k stene,",
        "ku ktorej sa prikladajú čipy (najďalej od skla). Dosah je približne 3 až 5 cm.",
        "Do padov idú tri drôty: 3V3 (pin 3.3-5V modulu), TX (pin TX/D0) a GND. RX a ostatné piny modulu nezapájajte.",
        "Modul je napájaný z pinu 3V3 ESP32, takže jeho TX nikdy neprekročí 3,3 V (merané 3,1 V). Žiadny delič netreba."])
    para("Moduly na doske (kamera GM65 smeruje hore)", [
        "GM65 sa priskrutkuje na štyri stĺpiky 5 mm (zelené pady, rozostup dier %.0f × %.0f mm). Hlava kamery (20 × 12 × 15 mm) prejde výrezom v doske," % (GM_HOLE_X, GM_HOLE_FAR - GM_HOLE_NEAR),
        "výrez %.0f × %.0f mm vypíľte po leptaní (jeho obrys je v tlači). Objektív sa pozerá k sklu, bzučiak GM65 odpájkujte, zvuk robí bzučiak na doske." % (CUT[2], CUT[3]),
        "7941W (48 × 25 × 5 mm) je na dvoch stĺpikoch, ktoré musia byť dosť vysoké, aby doska prešla nad ESP32 (asi 16 mm) a GM65, rádovo 20 mm.",
        "Dierky pre 7941W sú odhad z fotky. Pred leptaním ich porovnajte s modulom priloženým k výtlačku, prípadne posuňte parametre RW_HOLES v skripte.",
        "Pásiky: dva vyžarujú k sklu (výsledok QR kódu a Wi-Fi: červená), dva do vrátnice (výsledok čipu a Wi-Fi: oranžová)."])
    para("Rozstup radov pätíc ESP32 a koniec s USB", [
        "Zadaný rozstup radov je %.2f mm (stred pinu k stredu pinu). Overte ho na výtlačku, zmena je parameter ROW_SPACING v skripte." % ROW,
        "Dolná hrana dosky je %.1f mm pod posledným párom pinov (5V a CLK), USB konektor ESP32 má byť pri tejto hrane. Doska stojí na 10 mm nôžkach v rohoch." % (H - Y(18)),
        "Ak je konektor ďalej alebo bližšie, napíšte mi vzdialenosť od posledného páru pinov po koniec konektora a hranu upravím."])
    para("Prenos tonera žehličkou (stručne)", [
        "1. Vytlačte stranu 1 laserovo na lesklý fotopapier alebo stranu z lesklého časopisu, bez šetrenia tonera, v mierke 100 %. Výtlačok NIE JE zrkadlový: pri prítlaku tonerom na meď sa otočí.",
        "2. Medenú dosku očistite jemným brúsnym papierom a odmastite acetónom. Nedotýkajte sa medi prstami.",
        "3. Papier položte tonerom na med, zafixujte páskou. Žehlite pri maximálnej teplote bez pary 3 až 5 minút, silno pritláčajte.",
        "4. Nechajte vychladnúť a ponorte do vody, papier opatrne zrolujte preč. Chyby prekreslite lakom na nechty alebo permanentkou.",
        "5. Leptajte, opláchnite, toner zmyte acetónom, navŕtajte otvory 1,0 mm (väčšie pre kondenzátor a lišty podľa potreby), montážne 3,2 mm."])
    para("Návrh a kontrola", [
        "Šírka ciest 1,0 mm (signály) a 1,5 mm (napájanie), medzera medzi meďou aspoň 0,6 mm, pad 1,9 mm.",
        "Skript make_pcb.py skontroloval medzery, skraty, výrez a prepojenia v presnej geometrii. Doska sa nevyrobila a výtlačok nebol overený.",
        "GND piny ESP32 sú vnútri dosky spojené, preto sú ľavé a pravé GND cesty samostatné a prepája ich ESP32."])
    c.showPage()

    # ---- page 4: wiring diagram (power and CAN), schematic, not to scale
    red, blk, org, blu, grn, pur, yel = (0.8, 0, 0), (0, 0, 0), (0.95, 0.5, 0), (0, 0.35, 0.85), (0, 0.6, 0.2), (0.55, 0.1, 0.75), (0.75, 0.6, 0)
    def box(x, y, w, h, color=(0.2, 0.2, 0.2), width=0.5, dash=None, fill=None):
        c.setStrokeColorRGB(*color); c.setLineWidth(width * mm)
        if dash: c.setDash(*dash)
        if fill: c.setFillColorRGB(*fill)
        c.rect(x * mm, y * mm, w * mm, h * mm, stroke=1, fill=1 if fill else 0); c.setDash()
    def wire(pts, color, w=0.9):
        c.setStrokeColorRGB(*color); c.setLineWidth(w * mm); c.setLineCap(1); c.setLineJoin(1)
        p = c.beginPath(); p.moveTo(pts[0][0] * mm, pts[0][1] * mm)
        for x_, y_ in pts[1:]: p.lineTo(x_ * mm, y_ * mm)
        c.drawPath(p, stroke=1, fill=0)
    def dot(x, y, color):
        c.setFillColorRGB(*color); c.circle(x * mm, y * mm, 1.1 * mm, stroke=0, fill=1)
    text(PW / 2, 284, "Schéma zapojenia: napájanie a CAN", 14, True, align="c")
    text(PW / 2, 278, "Schematicky, nie v mierke. Farby: červená +12 V, čierna GND, oranžová 5,2 V, modrá CAN TX, zelená CAN RX, fialová 3V3, žltá CAN H/L.", 6.6, align="c")
    # board frame and rows
    box(48, 70, 90, 168, color=(0.35, 0.35, 0.35), width=0.7)
    text(93, 232, "HLAVNÁ DOSKA", 9, True, color=(0.35, 0.35, 0.35), align="c")
    rows = {"T1": (212, "svorka adaptér (+12 V, GND)", purple := pur), "R2": (190, "pady MP1584 IN (+, −)", blk), "T3": (168, "svorka zbernica (+12 V, GND)", pur),
            "J1": (140, "pady J1 = výstup MP1584", blk), "CP": (115, "pady CAN TX | CAN RX", blk), "PW": (92, "pady 3V3 | GND (pri 7941W)", blk)}
    for k, (yy, lbl, colr) in rows.items():
        box(53, yy, 52, 11, color=colr, width=0.5)
        text(55, yy + 4.2, lbl, 7, True, color=colr)
    L, R = 53, 105
    # adapter (left column) with a fuse in the + wire
    box(8, 205, 30, 24, width=0.7); text(23, 220, "Adaptér", 8.5, True, align="c"); text(23, 214, "12 V / 2 A", 8, align="c"); text(23, 208, "(nastaviteľný zdroj ok)", 5.6, align="c")
    wire([(L, 219.5), (38, 219.5)], red); wire([(L, 215.5), (38, 215.5)], blk)
    box(41, 217.5, 8, 4, color=red, fill=(1, 1, 1)); text(45, 224, "poistka 2 A", 5.8, True, color=red, align="c")
    dot(L, 219.5, red); dot(L, 215.5, blk)
    # bus cable (left column)
    box(8, 160, 30, 30, width=0.7); text(23, 183, "Kábel", 8.5, True, align="c"); text(23, 177, "zbernice", 8.5, True, align="c"); text(23, 170, "k uzlom v triedach", 6, align="c")
    wire([(L, 175.5), (38, 175.5)], red); wire([(L, 171.5), (38, 171.5)], blk); dot(L, 175.5, red); dot(L, 171.5, blk)
    text(46, 177.5, "+12 V", 6, color=red, align="r"); text(46, 168.6, "GND", 6, align="r")
    # MP1584 (right column)
    box(150, 170, 52, 46, width=0.7); text(176, 210, "Menič MP1584", 8.5, True, align="c"); text(176, 205, "22 × 17 mm, mimo dosky", 5.8, align="c")
    text(200, 186, "pred pripojením nastaviť", 5.8, align="r"); text(200, 181.5, "výstup na 5,2 V trimrom", 5.8, True, color=org, align="r")
    text(153, 199.5, "IN +", 6, True, color=red); text(153, 195.5, "IN −", 6, True); text(153, 182, "OUT +", 6, True, color=org); text(153, 177.5, "OUT −", 6, True)
    wire([(R, 197.5), (150, 197.5)], red); wire([(R, 193.5), (150, 193.5)], blk); dot(R, 197.5, red); dot(R, 193.5, blk)
    wire([(150, 181), (142, 181), (142, 147.5), (R, 147.5)], org); wire([(150, 177), (146, 177), (146, 143.5), (R, 143.5)], blk); dot(R, 147.5, org); dot(R, 143.5, blk)
    # CAN module (right column)
    box(150, 88, 52, 52, width=0.7); text(176, 134, "CAN modul SN65HVD230", 8, True, align="c"); text(176, 129.5, "Waveshare, asi 10 × 28 mm", 5.8, align="c"); text(176, 126, "(leží v krabici vedľa dosky)", 5.8, align="c")
    pins = [(122.5, blu, "CAN TX"), (118.5, grn, "CAN RX"), (99.5, pur, "3V3"), (95.5, blk, "GND")]
    for yy, colr, nm in pins:
        wire([(R, yy), (150, yy)], colr); dot(R, yy, colr); text(153, yy - 0.8, nm, 6, True, color=colr)
    text(176, 105, "poradie pinov podľa popisu na module", 5.4, align="c")
    text(176, 91, "svorka: CAN H | CAN L", 6.2, True, color=yel, align="c")
    wire([(170, 88), (170, 60), (26, 60), (26, 160)], yel); wire([(174, 88), (174, 56), (20, 56), (20, 160)], yel)
    text(100, 62, "CAN L", 6, True, color=yel, align="c"); text(100, 52.5, "CAN H", 6, True, color=yel, align="c")
    text(PW / 2, 40, "Poznámky", 9, True, align="c")
    for i, ln in enumerate(["Spoločná zem: GND adaptéra, MP1584, dosky aj kábla zbernice je spojená v jednom mieste (na doske sú všetky pady GND spojené).",
                            "Výstup MP1584 ide len do padov J1 (cez diódu D1 do 5 V rozvodu). 12 V sa 5 V medi dosky nedotýka.",
                            "Zbernica končí rezistorom 120 Ω medzi CAN H a CAN L na oboch koncoch (pri doske a pri poslednom uzle).",
                            "Pred zapnutím multimetrom: medzi +12 V a 5 V nesmie pípať, medzi GND body musí pípať."]):
        text(PW / 2, 33 - i * 5, ln, 6.6, align="c")
    c.showPage()
    c.save()

# ---------------------------------------------------------------- A4 sheets of the print artwork (no text, many copies per sheet)
def a4_layout(gap=4.0, margin=5.0):
    """Grid of copies on A4 (210 x 297 mm), unrotated; returns (cols, rows, [(x, y)]) of the copies' top-left corners."""
    PW, PH = 210.0, 297.0
    cols = int((PW - 2 * margin + gap) // (W + gap)); rows = int((PH - 2 * margin + gap) // (H + gap))
    gw, gh = cols * W + (cols - 1) * gap, rows * H + (rows - 1) * gap
    x0, y0 = (PW - gw) / 2, (PH - gh) / 2
    return cols, rows, [(x0 + c * (W + gap), y0 + r * (H + gap)) for r in range(rows) for c in range(cols)]

def render_a4(path, per_page=None, mirrored=False):
    """per_page=None: one page with every copy. Otherwise one page for each copy (a single copy in its slot)."""
    from reportlab.pdfgen import canvas
    from reportlab.lib.units import mm
    PW, PH = 210.0, 297.0
    cols, rows, slots = a4_layout()
    c = canvas.Canvas(path, pagesize=(PW * mm, PH * mm))
    c.setTitle("BodyGuard PCB, print artwork")
    def draw(ox, oy):
        fx = (lambda x: ox + (W - x)) if mirrored else (lambda x: ox + x)   # default not mirrored: pressing the paper on the copper flips it once
        fy = lambda y: PH - (oy + y)
        c.setLineCap(1); c.setLineJoin(1); c.setStrokeColorRGB(0, 0, 0)
        for t in traces:
            c.setLineWidth(t["w"] * mm)
            pth = c.beginPath(); pth.moveTo(fx(t["pts"][0][0]) * mm, fy(t["pts"][0][1]) * mm)
            for x, y in t["pts"][1:]: pth.lineTo(fx(x) * mm, fy(y) * mm)
            c.drawPath(pth, stroke=1, fill=0)
        for pd in pads:
            c.setFillColorRGB(0, 0, 0); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, pd["d"] / 2 * mm, stroke=0, fill=1)
            c.setFillColorRGB(1, 1, 1); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, 0.25 * mm, stroke=0, fill=1)
        cxa, cxb = sorted([fx(CUT[0]), fx(CUT[0] + CUT[2])])
        c.setLineWidth(0.15 * mm); c.rect(cxa * mm, fy(CUT[1] + CUT[3]) * mm, (cxb - cxa) * mm, CUT[3] * mm, stroke=1, fill=0)   # cut-out
        for hx, hy in HOLES:   # drill centre of a mounting hole: tiny dot in a thin ring
            c.setFillColorRGB(0, 0, 0); c.circle(fx(hx) * mm, fy(hy) * mm, 0.25 * mm, stroke=0, fill=1)
            c.setLineWidth(0.1 * mm); c.circle(fx(hx) * mm, fy(hy) * mm, 0.4 * mm, stroke=1, fill=0)
        c.setLineWidth(0.15 * mm)          # small corner marks in the gaps (cut guides)
        for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
            x0, y0 = fx(cx), fy(cy)
            c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 2.6) * mm, (y0 - sy * 0.6) * mm)
            c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 2.6) * mm)
    if per_page is None:
        for ox, oy in slots: draw(ox, oy)
        c.showPage()
    else:
        for ox, oy in slots:
            draw(ox, oy); c.showPage()
    c.save()
    return len(slots), cols, rows

if __name__ == "__main__":
    e = check()
    print("DRC:", "OK" if not e else "\n".join(e))
    if e: sys.exit(1)
    if "--render" in sys.argv:
        out = os.path.join(HERE, "out"); os.makedirs(out, exist_ok=True)
        render_pdf(os.path.join(out, "bodyguard-reader-pcb.pdf"))
        render_png(os.path.join(out, "cesty-na-tlac-600dpi.png"), False, 600, onebit=True)
        render_png(os.path.join(out, "nahlad-zhora-300dpi.png"), False, 300)
        n, cols, rows = render_a4(os.path.join(out, "cesty-A4-vsetky-kopie.pdf"))
        render_a4(os.path.join(out, "cesty-A4-po-jednej-kopii.pdf"), per_page=True)
        print(f"A4: {n} copies ({cols} x {rows})")
        if "--also-mirrored" in sys.argv:   # fallback for a transfer method that does not flip the image
            render_png(os.path.join(out, "ZRKADLOVO-cesty-600dpi.png"), True, 600, onebit=True)
            render_a4(os.path.join(out, "ZRKADLOVO-cesty-A4-vsetky-kopie.pdf"), mirrored=True)
        print("rendered into", out)
