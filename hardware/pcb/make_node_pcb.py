#!/usr/bin/env python3
"""KidGate classroom node board (single sided, through hole, traces only) for toner transfer.

One node = ESP32-C3 Super Mini (on female header strips, lying horizontally, USB-C pointing at the MP1584 with a free gap for the plug)
+ CAN module SN65HVD230 + MP1584 12 V -> 5 V (components up, trimmer reachable) + screw terminals: the bus cable (in and out) on the top edge,
the 4 wire cable to the PN532 reader on the bottom edge. Generates a 1:1 PDF (copper artwork, assembly view, notes) and PNG artwork
after checking the layout (clearances, shorts and connectivity). Units are millimetres. Run: python3 make_node_pcb.py [--render]
The same conventions as make_pcb.py (the main reader board): not mirrored artwork for toner transfer, traces only, no copper fills.
"""
import math, os, sys

PITCH = 2.54
ROW = float(os.environ.get("ROW_SPACING", "15.24"))          # distance between the two rows of ESP32-C3 header holes (measure your board!)
PIN_FROM_USB = float(os.environ.get("PIN_FROM_USB", "2.7"))  # first pin hole to the tip of the USB-C connector (from the picture, check it)
USB_GAP = float(os.environ.get("USB_GAP", "9.0"))            # free space between the MP1584 and the tip of the USB-C connector (for the plug)
ESP_L, ESP_W = 22.5, 18.0                                    # ESP32-C3 Super Mini size

# ---- MP1584 step-down module 22 x 17 mm, components up, IN on the left (- top, + bottom), OUT on the right (- top, + bottom)
# turned 90 degrees clockwise: IN on the top short edge (IN+ left, IN- right), OUT on the bottom short edge (OUT+ left, OUT- right)
MP_W, MP_H, MP_PX, MP_PY, MP_SEP = 17.0, 22.0, 2.0, 1.8, 13.0
MPXA = 6.54                                                  # left pads (IN+, OUT+), in line with the +12 V terminal
MPXB = round(MPXA + MP_SEP, 3)                               # right pads (IN-, OUT-), in line with the GND terminal
MP_X0 = round(MPXA - MP_PX, 3)
MP_RIGHT = MP_X0 + MP_W

# ---- ESP32-C3 lying horizontally, USB-C on the left. x_k along the rows, top row y = YT, bottom row y = YB
X0 = round(MP_RIGHT + USB_GAP + PIN_FROM_USB, 3)             # first (leftmost) pin column
YT = 27.0
YB = round(YT + ROW, 3)
XP = lambda k: round(X0 + PITCH * k, 3)
USB_TIP = X0 - PIN_FROM_USB

# MP1584 vertical position: OUT- level with the horizontal GND line through the middle of the ESP, OUT+ just below the bottom row
Y1 = round(YB - 10.0, 3)                                     # IN-, OUT-
YI = round(Y1 - (MP_H - 2 * MP_PY), 3)                       # IN pads row (OUT pads are on row Y1)
Y5 = round(Y1 + 6.0, 3)                                      # 5 V feed runs under the MP1584 along this row
MP_Y0 = round(YI - MP_PY, 3)

# ---- reader screw terminals on the bottom edge, fan out from the pad pitch to the terminal pitch
TYT = 5.0                                                    # bus terminals (top edge)
POLE, BLK = 5.08, 11.0
H = round(YB + 16.2, 1)
YP = round(H - 5.0, 3)                                       # reader terminal pads (wire entry from the bottom edge)

SIG, RAIL, GAP = 1.0, 1.5, 0.6
HOLE_D, HOLE_KEEPOUT = 3.2, 2.75

pads = []
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))
traces = []
def tr(net, pts, w=SIG): traces.append(dict(net=net, w=w, pts=[(round(x, 3), round(y, 3)) for x, y in pts]))

# ---- ESP32-C3 Super Mini seen from the component side with the USB-C on the left (the board of the picture turned by 90 degrees)
TOP = ["G5", "G6", "G7", "G8", "G9", "G10", "G20", "G21"]
BOT = ["5V", "GND", "3V3", "G4", "G3", "G2", "G1", "G0"]
NETOF = {("T", 0): "CANTX", ("T", 1): "CANRX", ("B", 0): "5V", ("B", 1): "GND", ("B", 2): "3V3", ("B", 3): "RDTX", ("B", 4): "RDRX"}
for k, n in enumerate(TOP): pad(f"ESP.T{k}:{n}", XP(k), YT, NETOF.get(("T", k), f"NC.T{k}"))
for k, n in enumerate(BOT): pad(f"ESP.B{k}:{n}", XP(k), YB, NETOF.get(("B", k), f"NC.B{k}"))

# ---- CAN module SN65HVD230 (26.92 x 10.24 mm, four pins along the short edge, CANL/CANH header 17 mm from that edge), lying above the ESP32
CM_W, CM_H = 26.92, 10.24
CN_SHIFT = float(os.environ.get("CN_SHIFT", "5.0"))                     # CAN module moved this far to the left of the ESP32 header (keeps it off the board edge)
CNX = round(XP(0) - CN_SHIFT, 3)                                       # x of the four CAN module pins
CN_Y = [round(YT - 4 * PITCH + k * PITCH, 3) for k in range(4)]       # 3V3, GND, RX, TX
pad("CN.3V3", CNX, CN_Y[0], "3V3"); pad("CN.GND", CNX, CN_Y[1], "GND"); pad("CN.RX", CNX, CN_Y[2], "CANRX"); pad("CN.TX", CNX, CN_Y[3], "CANTX")
CM_X0, CM_Y0 = CNX - 1.3, round((CN_Y[1] + CN_Y[2]) / 2 - CM_H / 2, 3)
CHX = CM_X0 + 17.0
CH_Y = ((CN_Y[1] + CN_Y[2]) / 2 - 1.27, (CN_Y[1] + CN_Y[2]) / 2 + 1.27)  # CANL (upper) and CANH (lower) header pins

# ---- bus screw terminals along the top edge: [+12 V][GND] ... [CAN H][CAN L]; the two poles of every block are bridged on the board
T = dict(d=2.3, drill=1.3)
bxy = lambda x0, i: round(x0 + POLE * i, 3)
XV, XG = 4.0, round(MPXB - POLE / 2, 3)
XH = 28.0
XLB = round(XH + BLK, 3)
for nm, x0, net in (("TV", XV, "V12"), ("TG", XG, "GND"), ("TH", XH, "CANH"), ("TL", XLB, "CANL")):
    pad(nm + ".in", bxy(x0, 0), TYT, net, **T); pad(nm + ".out", bxy(x0, 1), TYT, net, **T)
tap = lambda x0: round(x0 + POLE / 2, 3)
JY = 11.0
pad("JH", tap(XH), JY, "CANH"); pad("JL", tap(XLB), JY, "CANL")                 # wire pads for the module header wires

# ---- MP1584 pads
pad("MP.IN+", MPXA, YI, "V12"); pad("MP.IN-", MPXB, YI, "GND")
pad("MP.OUT+", MPXA, Y1, "5V"); pad("MP.OUT-", MPXB, Y1, "GND")

# ---- reader terminals (bottom edge): the four ESP pins GND, 3V3, G4, G3 fan out to blocks [GND|VCC] and [RX|TX] (reader side names)
FAN = [("GND", XP(1)), ("3V3", XP(2)), ("RDTX", XP(3)), ("RDRX", XP(4))]
RX0 = float(os.environ.get("READER_X0", "9.0"))                          # left pole of the reader terminals: under the MP1584, where the board is free
PX = [round(RX0, 3), round(RX0 + POLE, 3), round(RX0 + BLK, 3), round(RX0 + BLK + POLE, 3)]
pad("TR.GND", PX[0], YP, "GND", **T); pad("TR.VCC", PX[1], YP, "3V3", **T)
pad("TR.RX", PX[2], YP, "RDTX", **T); pad("TR.TX", PX[3], YP, "RDRX", **T)

# ---- traces
for x0, net in ((XV, "V12"), (XG, "GND"), (XH, "CANH"), (XLB, "CANL")):
    tr(net, [(bxy(x0, 0), TYT), (bxy(x0, 1), TYT)], RAIL)             # bridge between the in pole and the out pole
tr("V12", [(tap(XV), TYT), (MPXA, YI)], RAIL)
tr("GND", [(tap(XG), TYT), (MPXB, YI)], RAIL)
tr("CANH", [(tap(XH), TYT), (tap(XH), JY)]); tr("CANL", [(tap(XLB), TYT), (tap(XLB), JY)])
# 5 V from the MP1584 straight to the 5 V pin of the ESP32 (no diode: unplug the 12 V before connecting USB, see the notes)
tr("5V", [(MPXA, Y1), (MPXA, Y5), (X0 - 4.5, Y5), (X0 - 4.5, YB), (XP(0), YB)], RAIL)
# GND: MP1584 OUT-, across the USB gap and through the middle of the ESP32, up to the GND pin, on to the CAN module
XL1, X3R = round(CNX - 3.0, 3), round(XP(7) + 3.0, 3)                  # GND lane left of the ESP32 (USB side), 3V3 lane round the antenna end
Y3 = round(YT + 10.0, 3)
tr("GND", [(MPXB, Y1), (XP(1), Y1), (XP(1), YB)], RAIL)                # OUT- of the MP1584 across the middle of the ESP32 to its GND pin
tr("GND", [(XL1, Y1), (XL1, CN_Y[1]), (CNX, CN_Y[1])], RAIL)         # up the left side to the CAN module (nothing runs under its CANL/CANH header)
tr("3V3", [(XP(2), YB), (XP(2), Y3), (X3R, Y3), (X3R, CN_Y[0]), (CNX, CN_Y[0])], RAIL)
# CAN signals: TX straight into the pad above, RX one column to the right
tr("CANTX", [(CNX, CN_Y[3]), (XP(0), CN_Y[3]), (XP(0), YT)])
tr("CANRX", [(CNX, CN_Y[2]), (XP(1), CN_Y[2]), (XP(1), YT)])
# reader lanes down from the bottom row, jogging sideways at staggered levels
JOG = [YB + 3.2, YB + 5.4, YB + 7.6, YB + 9.8]     # all lanes move left: the lane farther to the right jogs lower (no crossings)
for (net, xs), xp, yj in zip(FAN, PX, JOG):
    tr(net, [(xs, YB), (xp, YP)] if yj is None else [(xs, YB), (xs, yj), (xp, yj), (xp, YP)])
W = round(max(X3R + 4.5, bxy(XLB, 1) + 1.15 + 2.0), 1)
HOLES = [(2.8, 43.0), (W - 3.0, 10.0), (2.8, H - 3.0), (W - 3.0, H - 3.0)]

# ---------------------------------------------------------------- checks (continuous geometry)
def seg_dist(p, q, a, b):
    def pd(pt, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy))
    def inter(p, q, a, b):
        def o(a, b, c): return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        return o(p, q, a) * o(p, q, b) < 0 and o(a, b, p) * o(a, b, q) < 0
    if inter(p, q, a, b): return 0.0
    return min(pd(p, a, b), pd(q, a, b), pd(a, p, q), pd(b, p, q))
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
        hp = dict(x=hx, y=hy, d=HOLE_KEEPOUT * 2, net="HOLE")
        for p in pads:
            if d_pp(hp, p) < 0: errs.append(f"hole near {p['name']}")
        for t in traces:
            if d_tp(t, hp) < 0: errs.append(f"hole near trace {t['net']}")
    for p in pads:
        if min(p["x"], p["y"], W - p["x"], H - p["y"]) < p["d"] / 2 + 1.0: errs.append(f"pad {p['name']} too close to the edge")
    for t in traces:
        for x, y in t["pts"]:
            if min(x, y, W - x, H - y) < t["w"] / 2 + 1.0: errs.append(f"trace {t['net']} too close to the edge")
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
    comp = {}
    for k in items: comp.setdefault(find(k), []).append(k)
    nets = {}
    for i, p in enumerate(pads): nets.setdefault(p["net"], []).append(i)
    for net, idx in nets.items():
        if net.startswith("NC") or len(idx) < 2: continue
        roots = {find(("p", i)) for i in idx}
        if net == "GND":
            # the GND pins of the ESP32 and the pads of the MP1584 are common inside those modules, so each GND island needs one of them
            for r in roots:
                if not any(pads[i]["name"].startswith(("ESP.", "MP.")) and find(("p", i)) == r for i in idx):
                    errs.append("GND island without an ESP32 or MP1584 pad: " + str([pads[i]["name"] for i in idx if find(("p", i)) == r]))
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
    pad_m = 4.0
    Wp, Hp = int((W + 2 * pad_m) * px), int((H + 2 * pad_m) * px)
    img = Image.new("L", (Wp, Hp), 255)
    d = ImageDraw.Draw(img)
    X = lambda x: (pad_m + ((W - x) if mirrored else x)) * px
    Yy = lambda y: (pad_m + y) * px
    def disc(x, y, r, fill): d.ellipse([X(x) - r * px, Yy(y) - r * px, X(x) + r * px, Yy(y) + r * px], fill=fill)
    for t in traces:
        pts = t["pts"]
        for (x1, y1), (x2, y2) in zip(pts[:-1], pts[1:]): d.line([X(x1), Yy(y1), X(x2), Yy(y2)], fill=0, width=max(1, int(t["w"] * px)))
        for x, y in pts: disc(x, y, t["w"] / 2, 0)
    for p in pads:
        disc(p["x"], p["y"], p["d"] / 2, 0); disc(p["x"], p["y"], 0.25, 255)
    for hx, hy in HOLES:
        disc(hx, hy, 0.25, 0)
        d.ellipse([X(hx) - 0.4 * px, Yy(hy) - 0.4 * px, X(hx) + 0.4 * px, Yy(hy) + 0.4 * px], outline=0, width=max(1, int(0.1 * px)))
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0, y0 = ((W - cx) if mirrored else cx), cy
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 3.0) * px, (pad_m + y0 + sy * 0.6) * px], fill=0, width=max(1, int(0.15 * px)))
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 3.0) * px], fill=0, width=max(1, int(0.15 * px)))
    img = img.resize((Wp // ss, Hp // ss), Image.LANCZOS)
    if onebit: img = img.convert("1", dither=Image.NONE)
    img.save(path, dpi=(dpi, dpi))

def pad_of(name): return next(p for p in pads if p["name"] == name)

def render_pdf(path):
    from reportlab.pdfgen import canvas
    from reportlab.lib.units import mm
    from reportlab.lib.utils import simpleSplit
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    fd = "/usr/share/fonts/truetype/dejavu/"
    pdfmetrics.registerFont(TTFont("DV", fd + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", fd + "DejaVuSans-Bold.ttf"))
    PW, PH = 210.0, 297.0
    c = canvas.Canvas(path, pagesize=(PW * mm, PH * mm))
    c.setTitle("KidGate uzol triedy (jednostranná doska)")

    def text(x, y, s, size=9, bold=False, color=(0, 0, 0), align="l", bg=False):
        font = "DVB" if bold else "DV"
        if bg:
            w = pdfmetrics.stringWidth(s, font, size) / mm
            x0 = x if align == "l" else (x - w / 2 if align == "c" else x - w)
            c.setFillColorRGB(1, 1, 1); c.rect((x0 - 0.6) * mm, (y - 0.9) * mm, (w + 1.2) * mm, (size * 0.3528 + 0.9) * mm, stroke=0, fill=1)
        c.setFillColorRGB(*color); c.setFont(font, size)
        {"l": c.drawString, "c": c.drawCentredString, "r": c.drawRightString}[align](x * mm, y * mm, s)

    # ---- page 1: copper artwork for toner transfer (not mirrored, like the main board)
    ox, oy = (PW - W) / 2, 175.0
    fx1, fy1 = (lambda x: ox + x), (lambda y: oy + (H - y))
    text(PW / 2, 280, "KidGate uzol triedy: cesty na plošný spoj", 15, True, align="c")
    text(PW / 2, 273.5, "NEZRKADLENE, na prenos tonera žehličkou (pri prenose sa obrázok otočí), rovnako ako hlavná doska.", 9, align="c")
    text(PW / 2, 269.3, "Tlačte v mierke 100 % (Skutočná veľkosť), laserová tlačiareň. Toner patrí na medenú stranu.", 9, align="c")
    text(PW / 2, 264.2, "Rozmer dosky %.1f × %.1f mm. Jednostranná doska, len cesty (žiadne plochy medi)." % (W, H), 9, align="c")
    c.setLineCap(1); c.setLineJoin(1)
    for t in traces:
        c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(t["w"] * mm)
        p = c.beginPath(); p.moveTo(fx1(t["pts"][0][0]) * mm, fy1(t["pts"][0][1]) * mm)
        for x, y in t["pts"][1:]: p.lineTo(fx1(x) * mm, fy1(y) * mm)
        c.drawPath(p, stroke=1, fill=0)
    for pd in pads:
        c.setFillColorRGB(0, 0, 0); c.circle(fx1(pd["x"]) * mm, fy1(pd["y"]) * mm, pd["d"] / 2 * mm, stroke=0, fill=1)
        c.setFillColorRGB(1, 1, 1); c.circle(fx1(pd["x"]) * mm, fy1(pd["y"]) * mm, 0.25 * mm, stroke=0, fill=1)
    for hx, hy in HOLES:
        c.setFillColorRGB(0, 0, 0); c.circle(fx1(hx) * mm, fy1(hy) * mm, 0.25 * mm, stroke=0, fill=1)
        c.setLineWidth(0.1 * mm); c.circle(fx1(hx) * mm, fy1(hy) * mm, 0.4 * mm, stroke=1, fill=0)
    c.setLineWidth(0.15 * mm); c.setStrokeColorRGB(0, 0, 0)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0 = ox + cx; y0 = oy + (H - cy)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 3.0) * mm, (y0 - sy * 0.6) * mm)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 3.0) * mm)
    c.setLineWidth(0.3 * mm)
    c.line(55 * mm, 125 * mm, 155 * mm, 125 * mm); c.line(55 * mm, 123 * mm, 55 * mm, 127 * mm); c.line(155 * mm, 123 * mm, 155 * mm, 127 * mm)
    text(PW / 2, 128, "Kontrola mierky: táto čiara musí mať presne 100 mm (a nepoužívajte „prispôsobiť stránke“).", 8.5, align="c")
    text(PW / 2, 112, "Rozstup radov pätíc ESP32-C3 je %.2f mm (zmerajte svoju dosku, pozri strana 3)." % ROW, 9, align="c")
    text(PW / 2, 106, "Na jeden A4 sa zmestí viac kópií: súbory cesty-uzol-A4-vsetky-kopie.pdf a cesty-uzol-A4-2-kopie.pdf.", 9, align="c")
    c.showPage()

    # ---- page 2: assembly (component side, copper shown through the board), enlarged
    S = min(3.0, 190.0 / W)
    ox, oy = (PW - W * S) / 2, 297 - 36 - H * S
    fx = lambda x: ox + x * S
    fy = lambda y: oy + (H - y) * S
    text(PW / 2, 283, "Osadenie uzla (pohľad zhora, strana súčiastok)", 15, True, align="c")
    text(PW / 2, 276.5, "Šedé cesty sú na spodnej strane dosky (zväčšené %.1f×, nie na tlač). Súčiastky sa zapájkujú zo spodnej strany." % S, 9, align="c")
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
    blue, green, purple, yel, ink = (0.1, 0.35, 0.7), (0, 0.5, 0.1), (0.55, 0.1, 0.75), (0.75, 0.6, 0.0), (0.1, 0.1, 0.1)
    def outline(x0_, y0_, w_, h_, col, dash=(3, 2), lw=0.5):
        c.setStrokeColorRGB(*col); c.setLineWidth(lw * mm); c.setDash(*dash) if dash else c.setDash()
        c.rect(fx(x0_) * mm, fy(y0_ + h_) * mm, w_ * S * mm, h_ * S * mm, stroke=1, fill=0); c.setDash()
    # ESP32-C3 on its header strips (lying, USB-C on the left)
    ymid = (YT + YB) / 2
    outline(USB_TIP, ymid - ESP_W / 2, ESP_L, ESP_W, blue)
    text(fx(X0 + 8.9), fy(ymid) - 1, "ESP32-C3 Super Mini", 8, True, blue, "c", bg=True)
    text(fx(USB_TIP) + 1.2, fy(ymid) - 1, "USB-C", 6.5, True, blue, "l", bg=True)
    text(fx(USB_TIP) + 0.2, fy(ymid) + 2.6, "◄", 8, True, blue, "l")
    for key, nm in (("ESP.T0:G5", "G5 TX"), ("ESP.T1:G6", "G6 RX")):
        text(fx(pad_of(key)["x"]), fy(YT) - 1.5 * S - 2.4, nm, 4.8, True, blue, "c", bg=True)
    for key, nm in (("ESP.B0:5V", "5V"), ("ESP.B1:GND", "GND"), ("ESP.B2:3V3", "3V3"), ("ESP.B3:G4", "G4 TX"), ("ESP.B4:G3", "G3 RX")):
        text(fx(pad_of(key)["x"]), fy(YB) + 1.5 * S + 0.6, nm, 5.0, True, blue, "c", bg=True)
    # CAN module and its two wires
    outline(CM_X0, CM_Y0, CM_W, CM_H, ink, dash=None, lw=0.4)
    text(fx(CM_X0 + CM_W) - 1.0, fy(CM_Y0) - 0.9 * S - 3.2, "CAN modul SN65HVD230", 5.8, True, (0.1, 0.25, 0.6), "r", bg=True)
    for key, nm in (("CN.3V3", "3.3V"), ("CN.GND", "GND"), ("CN.RX", "CAN RX"), ("CN.TX", "CAN TX")):
        text(fx(CNX) - 1.7 * S, fy(pad_of(key)["y"]) - 0.9, nm, 5.4, True, ink, "r", bg=True)
    for yy, nm, jn in ((CH_Y[0], "CANL", "JL"), (CH_Y[1], "CANH", "JH")):
        c.setFillColorRGB(*yel); c.circle(fx(CHX) * mm, fy(yy) * mm, 0.9 * S * mm, stroke=0, fill=1)
        text(fx(CHX) + 1.6 * S, fy(yy) - 0.9, nm, 5.4, True, yel, "l")
        c.setStrokeColorRGB(*yel); c.setLineWidth(0.35 * mm); c.setDash(1.2, 1.2)
        c.line(fx(CHX) * mm, fy(yy) * mm, fx(pad_of(jn)["x"]) * mm, fy(pad_of(jn)["y"]) * mm); c.setDash()
    text(fx(pad_of("JH")["x"]), fy(JY) - 2.0 * S - 2.4, "JH → CANH", 5.4, True, yel, "c", bg=True)
    text(fx(pad_of("JL")["x"]), fy(JY) - 2.0 * S - 2.4, "JL → CANL", 5.4, True, yel, "c", bg=True)
    # MP1584: components up, trimmer on top
    outline(MP_X0, MP_Y0, MP_W, MP_H, purple)
    text(fx(MP_X0 + MP_W / 2), fy(MP_Y0 + MP_H / 2) - 1, "MP1584", 8, True, purple, "c", bg=True)
    text(fx(MP_X0 + MP_W / 2), fy(MP_Y0 + MP_H / 2) - 4.4, "súčiastkami hore", 5.4, False, purple, "c", bg=True)
    text(fx(MP_X0 + MP_W / 2), fy(MP_Y0 + MP_H / 2) - 7.4, "výstup 5,0–5,2 V", 5.4, False, purple, "c", bg=True)
    for key, nm, al in (("MP.IN-", "IN −", "r"), ("MP.IN+", "IN +", "l"), ("MP.OUT-", "OUT −", "r"), ("MP.OUT+", "OUT +", "l")):
        pp = pad_of(key); text(fx(pp["x"]) + (1.7 if al == "l" else -1.7) * S, fy(pp["y"]) - 0.9, nm, 5.4, True, purple, al, bg=True)
    text(fx((MP_RIGHT + USB_TIP) / 2), fy(ymid) - 1, "miesto", 5.4, True, blue, "c")
    text(fx((MP_RIGHT + USB_TIP) / 2), fy(ymid) - 4, "pre zástrčku", 5.4, True, blue, "c")
    text(fx((MP_RIGHT + USB_TIP) / 2), fy(ymid) - 7, "USB-C", 5.4, True, blue, "c")
    # terminals: bus on the top edge, reader on the bottom edge
    for x0, nm in ((XV, "+12 V"), (XG, "GND"), (XH, "CAN H"), (XLB, "CAN L")):
        cx = x0 + POLE / 2
        outline(x0 - 2.6, TYT - 4.2, POLE + 5.2, 7.6, green, dash=None, lw=0.4)
        text(fx(cx), fy(TYT) + 3.4 * S + 3.2, nm, 6.4, True, green, "c")
        text(fx(cx), fy(TYT) + 3.4 * S - 0.1, "z uzla | do uzla", 4.6, False, green, "c")
    for (i0, i1), nm in (((0, 1), "GND | 3V3"), ((2, 3), "RX čít. | TX čít.")):
        cx = (PX[i0] + PX[i1]) / 2
        outline(PX[i0] - 2.6, YP - 3.4, POLE + 5.2, 7.6, green, dash=None, lw=0.4)
        text(fx(cx), fy(YP) - 3.4 * S - 4.2, nm, 6.0, True, green, "c")
        text(fx(cx), fy(YP) - 3.4 * S - 7.2, "čítačka PN532", 4.6, False, green, "c")
    c.showPage()

    # ---- page 3: notes
    y = 280.0
    def para(s, size=9.0, bold=False, gap=5.2):
        nonlocal y
        cont = s.lstrip().startswith(("•", "1.", "2.", "3.", "4.", "5.", "6.", "7."))
        indent = 3.0 if s.startswith("  ") else 0.0
        font = "DVB" if bold else "DV"
        for k, ln in enumerate(simpleSplit(s.strip(), font, size, (PW - 30 - indent - (2.5 if cont else 0)) * mm)):
            text(15 + indent + (2.5 if k > 0 and cont else 0), y, ln, size, bold); y -= gap
    text(PW / 2, y, "KidGate uzol triedy: poznámky k zostave", 15, True, align="c"); y -= 12
    for s in ("Čo uzol robí: ESP32-C3 načíta číslo čipu z čítačky PN532 (malá krabička pri dverách) a pošle ho po zbernici CAN",
              "s číslom uzla na hlavné ESP32 pri vrátnici. Jeden kábel zbernice (CAN H, CAN L, +12 V, GND) prechádza celou chodbou.",
              "Doska je určená pre jednu triedu: hlavnú dosku (čítačka na vrátnici) to nenahrádza."):
        para(s)
    y -= 3; para("Svorky 5,08 mm (2-pólové, diery 1,3 mm)", 10, True)
    for s in ("• Horný okraj, kábel zbernice: +12 V, GND, CAN H, CAN L. Každý blok má dva póly prepojené cestou na doske: ľavý pól = kábel z predošlého uzla,",
              "  pravý = kábel do ďalšieho. Posledný uzol má obsadený len ľavý pól.",
              "• Dolný okraj, čítačka PN532 (4 drôty): GND, 3V3 (napájanie čítačky 3,3 V), RX čít. (RX čítačky, z GPIO4) a TX čít. (TX čítačky, do GPIO3).",
              "  DIP prepínače PN532 do polohy UART (HSU). Ak tvoj modul PN532 potrebuje 5 V, spojte svorku 3V3 drôtom s pinom 5V ESP32."):
        para(s)
    y -= 3; para("Súčiastky a poradie osadzovania", 10, True)
    for s in ("1. Svorky (6 blokov): najprv overte spojitosť medzi ľavým a pravým pólom každého bloku zbernice.",
              "2. MP1584: súčiastkami HORE (trimer je zhora prístupný aj po zapojení), IN hore (+ vľavo, − vpravo), OUT dole (+ vľavo, − vpravo). Pred osadením ESP nastavte",
              "   výstup trimrom na 5,0–5,2 V a skontrolujte nameraním.",
              "3. Dutinkové lišty 1×8 (2 kusy) pre ESP32-C3: rozstup radov %.2f mm (zmerajte svoju dosku). Lišty spájkujte, keď je v nich ESP32-C3 zasunuté." % ROW,
              "   ESP32-C3 leží vodorovne, USB-C smeruje doľava k MP1584. Medzi MP1584 a USB-C je %.0f mm voľného miesta pre zástrčku (nedávajte tam nič vysoké)." % USB_GAP,
              "4. CAN modul SN65HVD230: 4 piny do padov 3.3V, GND, CAN RX, CAN TX (modul leží nad ESP32). Poradie pinov podľa potlače modulu: skontrolujte.",
              "   Drôty z hlavičky CANL na pad JL a z hlavičky CANH na pad JH (žlté čiary). Pri koncovom uzle nechajte rezistor 120 Ω medzi CAN H a CAN L, inde ho odpojte.",
              "5. Hotový uzol skúšajte najprv len s 12 V, bez ESP32 a bez CAN modulu: na OUT MP1584 je 5,0–5,2 V a rovnaké napätie na pine 5V pätice.",
              "6. Cez USB programujte pri ODPOJENOM 12 V (svorky): doska nemá diódu, takže by sa 5 V z MP1584 a z USB stretli."):
        para(s)
    y -= 3; para("Piny ESP32-C3 (firmvér firmware/can_prototype/can_node, NODE_PCB 1)", 10, True)
    for s in ("CAN TX = GPIO5, CAN RX = GPIO6. PN532: ESP RX = GPIO3 (z TX čítačky), ESP TX = GPIO4 (do RX čítačky). Číslo uzla NODE_ID nastavte v kóde.",):
        para(s)
    y -= 3; para("Meranie pred prvým zapnutím", 10, True)
    for s in ("• GND zbernice (svorka GND, ide na IN− MP1584) a GND ESP32 (OUT−) sú spojené cez MP1584 (IN− a OUT− sú v module spojené): zmerajte spojitosť pri osadenom module.",
              "• Medzi +12 V a GND žiadny skrat. Medzi 5V a GND žiadny skrat. Potom až osaďte ESP32-C3."):
        para(s)
    c.showPage()
    c.save()

# ---------------------------------------------------------------- A4 sheets
def a4_layout(gap=4.0, margin=5.0):
    PW, PH = 210.0, 297.0
    cols = int((PW - 2 * margin + gap) // (W + gap)); rows = int((PH - 2 * margin + gap) // (H + gap))
    gw, gh = cols * W + (cols - 1) * gap, rows * H + (rows - 1) * gap
    x0, y0 = (PW - gw) / 2, (PH - gh) / 2
    return cols, rows, [(x0 + c * (W + gap), y0 + r * (H + gap)) for r in range(rows) for c in range(cols)]

def render_a4(path, max_copies=None, mirrored=False):
    from reportlab.pdfgen import canvas
    from reportlab.lib.units import mm
    PW, PH = 210.0, 297.0
    cols, rows, slots = a4_layout()
    if max_copies: slots = slots[:max_copies]
    c = canvas.Canvas(path, pagesize=(PW * mm, PH * mm))
    c.setTitle("KidGate uzol triedy PCB, print artwork")
    def draw(ox, oy):
        fx = (lambda x: ox + (W - x)) if mirrored else (lambda x: ox + x)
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
        for hx, hy in HOLES:
            c.setFillColorRGB(0, 0, 0); c.circle(fx(hx) * mm, fy(hy) * mm, 0.25 * mm, stroke=0, fill=1)
            c.setLineWidth(0.1 * mm); c.circle(fx(hx) * mm, fy(hy) * mm, 0.4 * mm, stroke=1, fill=0)
        c.setLineWidth(0.15 * mm)
        for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
            x0, y0 = fx(cx), fy(cy)
            c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 2.6) * mm, (y0 - sy * 0.6) * mm)
            c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 2.6) * mm)
    for ox, oy in slots: draw(ox, oy)
    c.showPage(); c.save()
    return len(slots), cols, rows

if __name__ == "__main__":
    e = check()
    print("DRC:", "OK" if not e else "\n".join(e))
    print(f"Board {W} x {H} mm, ESP rows {ROW} mm")
    if e: sys.exit(1)
    if "--render" in sys.argv:
        out = os.path.join(HERE, "out"); os.makedirs(out, exist_ok=True)
        render_pdf(os.path.join(out, "kidgate-uzol-pcb.pdf"))
        render_png(os.path.join(out, "cesty-uzol-na-tlac-600dpi.png"), False, 600, onebit=True)
        render_png(os.path.join(out, "nahlad-uzol-zhora-300dpi.png"), False, 300)
        n, cols, rows = render_a4(os.path.join(out, "cesty-uzol-A4-vsetky-kopie.pdf"))
        render_a4(os.path.join(out, "cesty-uzol-A4-2-kopie.pdf"), max_copies=2)
        print(f"A4: {n} copies ({cols} x {rows})")
        print("rendered into", out)
