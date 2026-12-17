#!/usr/bin/env python3
"""BodyGuard reader carrier board (single sided, through hole, traces only) for toner transfer.

Generates a 1:1 PDF (mirrored copper artwork, assembly view, notes) and PNG artwork, after checking the layout
(clearances and connectivity) in continuous geometry. Units are millimetres. Run: python3 make_pcb.py
"""
import math, os, sys

W, H = 50.6, 53.3              # board size (rectangle); the ESP32 USB end is the bottom edge
ROW = float(os.environ.get("ROW_SPACING", "28.0"))   # distance between the two ESP32 socket rows (measure your board!)
PITCH = 2.54
XL, Y0 = 9.5, 3.0
XR = XL + ROW
XC = XL + ROW / 2
Y = lambda i: round(Y0 + PITCH * i, 3)

# ESP32 NodeMCU-32S, view from the component side (antenna at the top, USB at the bottom)
LEFT = ["3V3", "EN", "SVP", "SVN", "P34", "P35", "P32", "P33", "P25", "P26", "P27", "P14", "P12", "GND", "P13", "SD2", "SD3", "CMD", "5V"]
RIGHT = ["GND", "P23", "P22", "TX", "RX", "P21", "GND", "P19", "P18", "P5", "P17", "P16", "P4", "P0", "P2", "P15", "SD1", "SD0", "CLK"]
NETOF = {("L", 6): "LEDG", ("L", 10): "BZA", ("L", 11): "BZB", ("L", 13): "GND", ("L", 14): "LEDR", ("L", 18): "5V",
         ("R", 5): "RDMTX", ("R", 6): "GND", ("R", 10): "G17", ("R", 11): "G16"}

pads = []   # dict(name, x, y, d, net, drill)
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))

for i, n in enumerate(LEFT):
    pad(f"ESP.L{i}:{n}", XL, Y(i), NETOF.get(("L", i), f"NC.L{i}"))
for i, n in enumerate(RIGHT):
    pad(f"ESP.R{i}:{n}", XR, Y(i), NETOF.get(("R", i), f"NC.R{i}"))

# ---- RDM6300 (38.5 x 19.0 mm). Mounted on the COMPONENT side between the ESP32 rows, upside down (its components face the
# board, pins through the board), soldered from the copper side. Coordinates (u along the long edge, v across) are from the
# datasheet top view; the module is mirrored when it is turned over.
MOD_L, MOD_W = 38.5, 19.0
U1, P1V, P3V = 35.55, 17.6, 1.34
YM = Y(5) - (MOD_L - U1)                      # P1 pin 1 (TX) lines up with the ESP32 pin P21
def mxy(u, v): return XC + (v - MOD_W / 2), YM + MOD_L - u
P1 = ["TX", "RX", "NC", "GND", "5V"]
for k, nm in enumerate(P1):
    x, y = mxy(U1 - PITCH * k, P1V)
    net = {"TX": "RDMTX", "GND": "GND", "5V": "5V"}.get(nm, f"NC.P1.{k + 1}")
    pad(f"RDM.P1.{k + 1}:{nm}", x, y, net)
for k, nm in enumerate(["LED", "5V", "GND"]):
    x, y = mxy(U1 - PITCH * k, P3V); pad(f"RDM.P3.{k + 1}:{nm}", x, y, f"NC.P3.{k + 1}")
for k, u in enumerate([2.23, 4.77]):
    x, y = mxy(u, P3V); pad(f"RDM.P2.{k + 1}:ANT{k + 1}", x, y, f"ANT{k + 1}")
XA = 12.4                                      # antenna wire pads (solder the coil wires here)
ANT1Y, ANT2Y = mxy(2.23, P3V)[1], mxy(4.77, P3V)[1]
pad("ANT1.wire", XA, ANT1Y, "ANT1"); pad("ANT2.wire", XA, ANT2Y, "ANT2")
XP3 = mxy(0, P3V)[0]; XP1 = mxy(0, P1V)[0]

# ---- left strip: LED + resistor chains (standing resistors), buzzer wire pads
XC1 = 6.8
pad("R1.a", XC1, Y(6), "LEDG"); pad("R1.b", XC1, Y(7), "LEDGR"); pad("LEDG.A", XC1, Y(8), "LEDGR"); pad("LEDG.K", XC1, Y(9), "GND")
pad("BZ.A", XC1, Y(10), "BZA"); pad("BZ.B", XC1, Y(11), "BZB")
pad("R2.a", XC1, Y(14), "LEDR"); pad("R2.b", XC1, Y(15), "LEDRR"); pad("LEDR.A", XC1, Y(16), "LEDRR"); pad("LEDR.K", XC1, Y(17), "GND")

# ---- right strip: GM65 header, power section
XH, XV, XG = XR + 5.8, XR + 10.6, XR + 2.8
LANE = Y(18) + 2.8                             # 5 V rail under the ESP32 pins
pad("JG.GND", XH, Y(9), "GND"); pad("JG.RX", XH, Y(10), "G17"); pad("JG.TX", XH, Y(11), "G16"); pad("JG.VCC", XH, Y(12), "5V")
pad("LK1.a", XG, Y(13), "GND"); pad("LK1.b", XG, Y(8), "GND")
pad("C1.-", XV - 2.54, Y(14), "GND"); pad("C1.+", XV, Y(14), "5V")
pad("D1.A", XV - 2.54, Y(16), "5VIN"); pad("D1.K", XV, Y(16), "5V")
pad("J1.GND", XV - 5.08, Y(18), "GND"); pad("J1.5V", XV - 2.54, Y(18), "5VIN")
LINKS = [("LK1.a", "LK1.b")]                   # wire link on the component side (crosses the G16/G17 traces)

SIG, RAIL = 1.0, 1.5
traces = []   # dict(net, w, pts)
def tr(net, pts, w=SIG): traces.append(dict(net=net, w=w, pts=[(round(x, 3), round(y, 3)) for x, y in pts]))

tr("LEDG", [(XL, Y(6)), (XC1, Y(6))])
tr("LEDGR", [(XC1, Y(7)), (XC1, Y(8))])
tr("BZA", [(XL, Y(10)), (XC1, Y(10))])
tr("BZB", [(XL, Y(11)), (XC1, Y(11))])
tr("LEDR", [(XL, Y(14)), (XC1, Y(14))])
tr("LEDRR", [(XC1, Y(15)), (XC1, Y(16))])
tr("GND", [(XC1, Y(9)), (2.8, Y(9)), (2.8, Y(17)), (XC1, Y(17))], RAIL)
tr("GND", [(XL, Y(13)), (2.8, Y(13))], RAIL)
# inside, between the ESP32 rows
tr("RDMTX", [(XP1, mxy(U1, P1V)[1]), (XR, Y(5))])
gy = pads[[p["name"] for p in pads].index("RDM.P1.4:GND")]["y"]
tr("GND", [(XP1, gy), (XR - 2.5, gy), (XR - 2.5, Y(6)), (XR, Y(6))], RAIL)
v5y = pads[[p["name"] for p in pads].index("RDM.P1.5:5V")]["y"]
tr("5V", [(XP1, v5y), (XP1, LANE)], RAIL)
tr("ANT1", [(XA, ANT1Y), (XP3, ANT1Y)]); tr("ANT2", [(XA, ANT2Y), (XP3, ANT2Y)])
# 5 V rail under the ESP32 pins
tr("5V", [(XL, Y(18)), (XL, LANE), (XV, LANE), (XV, Y(12)), (XH, Y(12))], RAIL)
# right strip
tr("GND", [(XR, Y(6)), (XG, Y(6)), (XG, Y(9)), (XH, Y(9))], RAIL)
tr("G17", [(XR, Y(10)), (XH, Y(10))]); tr("G16", [(XR, Y(11)), (XH, Y(11))])
tr("GND", [(XG, Y(13)), (XG, Y(18)), (XV - 5.08, Y(18))], RAIL)
tr("GND", [(XV - 2.54, Y(14)), (XG, Y(14))], RAIL)
tr("5VIN", [(XV - 2.54, Y(18)), (XV - 2.54, Y(16))], RAIL)
HOLES = [(3.5, 3.5), (W - 3.5, 3.5), (3.5, 50.3)]   # M3 mounting holes
HOLE_D, HOLE_KEEPOUT = 3.2, 3.0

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

def render_png(path, mirrored=True, dpi=600, ss=3):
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
    for hx, hy in HOLES:
        disc(hx, hy, 0.25, 0)                  # tiny dot only: drill centre of a mounting hole, no copper ring
        d.ellipse([X(hx) - 0.4 * px, Yy(hy) - 0.4 * px, X(hx) + 0.4 * px, Yy(hy) + 0.4 * px], outline=0, width=max(1, int(0.1 * px)))
    # corner marks outside the board (cut guide)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0, y0 = ((W - cx) if mirrored else cx), cy
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 3.0) * px, (pad_m + y0 + sy * 0.6) * px], fill=0, width=max(1, int(0.15 * px)))
        d.line([(pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 0.6) * px, (pad_m + x0 + sx * 0.6) * px, (pad_m + y0 + sy * 3.0) * px], fill=0, width=max(1, int(0.15 * px)))
    img = img.resize((Wp // ss, Hp // ss), Image.LANCZOS).convert("1", dither=Image.NONE) if mirrored else img.resize((Wp // ss, Hp // ss), Image.LANCZOS)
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

    # ---- page 1: copper artwork, mirrored (for toner transfer)
    ox, oy = (PW - W) / 2, 165.0
    text(PW / 2, 280, "BodyGuard čítačka: cesty na plošný spoj", 15, True, align="c")
    text(PW / 2, 273, "ZRKADLOVO, na prenos tonera žehličkou. Tlačte v mierke 100 % (Skutočná veľkosť), laserová tlačiareň.", 9, align="c")
    text(PW / 2, 268, "Toner patrí na medenú stranu. Rozmer dosky %.1f × %.1f mm. Jednostranná doska, len cesty (žiadne plochy medi)." % (W, H), 9, align="c")
    board_frame(ox, oy, True)
    c.setLineWidth(0.15 * mm); c.setStrokeColorRGB(0, 0, 0)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0 = ox + (W - cx); y0 = oy + (H - cy)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 3.0) * mm, (y0 - sy * 0.6) * mm)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 3.0) * mm)
    c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(0.3 * mm)
    c.line(55 * mm, 125 * mm, 155 * mm, 125 * mm); c.line(55 * mm, 123 * mm, 55 * mm, 127 * mm); c.line(155 * mm, 123 * mm, 155 * mm, 127 * mm)
    text(PW / 2, 128, "Kontrola mierky: táto čiara musí mať presne 100 mm (a nepoužívajte „prispôsobiť stránke“).", 8.5, align="c")
    text(PW / 2, 112, "Pred leptaním: po vytlačení priložte päty ESP32, lišty a RDM6300 k papieru a overte rozstup otvorov.", 9, align="c")
    text(PW / 2, 106, "Rozstup radov pätíc ESP32 je %.2f mm (zmerajte svoju dosku, pozri strana 3)." % ROW, 9, align="c")
    c.showPage()

    # ---- page 2: assembly (component side, copper shown through the board), enlarged
    S = 3.0
    ox, oy = (PW - W * S) / 2, 297 - 38 - H * S
    text(PW / 2, 283, "Osadenie (pohľad zhora, strana súčiastok)", 15, True, align="c")
    text(PW / 2, 276.5, "Šedé cesty sú na spodnej strane dosky (zväčšené %.0f×, nie na tlač). Všetko sa zapájkuje zo spodnej strany." % S, 9, align="c")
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
    blue, orange, green, red = (0.1, 0.35, 0.7), (0.85, 0.4, 0.0), (0, 0.5, 0.1), (0.8, 0, 0)
    # ESP32 outline
    c.setStrokeColorRGB(*blue); c.setLineWidth(0.5 * mm); c.setDash(3, 2)
    c.rect(fx(XL - 1.7) * mm, fy(Y(18) + 3.9) * mm, (ROW + 3.4) * S * mm, (Y(18) - Y(0) + 3.9 + 4.5) * S * mm, stroke=1, fill=0)
    c.setDash()
    text(fx(XC), fy(Y(1)) - 1, "ESP32", 11, True, blue, "c", bg=True)
    text(fx(XC), fy(Y(1)) - 5.4, "anténa hore, USB dole", 8, False, blue, "c", bg=True)
    text(fx(XC), fy(Y(1)) - 9.4, "(päty zasuňte do pätíc)", 7.5, False, blue, "c", bg=True)
    # RDM6300 outline (under the ESP32, turned over)
    c.setStrokeColorRGB(*orange); c.setLineWidth(0.5 * mm); c.setDash(2, 2)
    c.rect(fx(XC - MOD_W / 2) * mm, fy(YM + MOD_L) * mm, MOD_W * S * mm, MOD_L * S * mm, stroke=1, fill=0)
    c.setDash()
    text(fx(XC), fy(YM + MOD_L * 0.55) + 1, "RDM6300", 10, True, orange, "c", bg=True)
    text(fx(XC), fy(YM + MOD_L * 0.55) - 3.4, "otočený súčiastkami k doske,", 7.2, False, orange, "c", bg=True)
    text(fx(XC), fy(YM + MOD_L * 0.55) - 6.6, "piny dnu, spájkovať zospodu", 7.2, False, orange, "c", bg=True)
    # ESP pin names next to the used pins
    for (side, i), net in NETOF.items():
        nm = (LEFT if side == "L" else RIGHT)[i]
        if side == "L" and i == 18: text(fx(XL) - 2.6 * S / 1.5, fy(Y(i)) - 0.9, nm, 7.2, False, (0, 0, 0), "r", bg=True)
        elif side == "L": text(fx(XL) + 2.6 * S / 1.5, fy(Y(i)) - 0.9, nm, 7.2, False, (0, 0, 0), "l", bg=True)
        else: text(fx(XR) - 2.6 * S / 1.5, fy(Y(i)) - 0.9, nm, 7.2, False, (0, 0, 0), "r", bg=True)
    def rbox(xc, yc, w, h, col=(0, 0, 0)):
        c.setStrokeColorRGB(*col); c.setLineWidth(0.4 * mm); c.rect((fx(xc) - w * S / 2) * mm, (fy(yc) - h * S / 2) * mm, w * S * mm, h * S * mm, stroke=1, fill=0)
    # left strip: resistors, LEDs, buzzer pads
    for (r1, r2, la, lk, col, nm, rn) in [("R1.a", "R1.b", "LEDG.A", "LEDG.K", green, "zelená LED", "R1"), ("R2.a", "R2.b", "LEDR.A", "LEDR.K", red, "červená LED", "R2")]:
        pa, pb, pla, plk = pad_of(r1), pad_of(r2), pad_of(la), pad_of(lk)
        rbox(pa["x"], (pa["y"] + pb["y"]) / 2, 1.8, 3.6)
        text(fx(pa["x"]) - 1.8 * S, fy((pa["y"] + pb["y"]) / 2) - 0.9, rn + " 220 Ω", 7, True, (0, 0, 0), "r", bg=True)
        c.setStrokeColorRGB(*col); c.setLineWidth(0.5 * mm)
        c.circle(fx(pla["x"]) * mm, fy((pla["y"] + plk["y"]) / 2) * mm, 1.9 * S * mm, stroke=1, fill=0)
        text(fx(pla["x"]) - 1.8 * S, fy((pla["y"] + plk["y"]) / 2) - 0.9, nm, 7, True, col, "r", bg=True)
        text(fx(pla["x"]) + 2.0, fy(pla["y"]) - 1.0, "+", 8, True, bg=True); text(fx(plk["x"]) + 2.0, fy(plk["y"]) - 1.0, "−", 8, True, bg=True)
    pa = pad_of("BZ.A")
    text(fx(pa["x"]) - 1.6 * S, fy(pa["y"]) - 0.9 + 1.2 * S, "bzučiak:", 7, True, (0, 0, 0), "r", bg=True)
    text(fx(pa["x"]) - 1.6 * S, fy(pa["y"]) - 0.9 - 0.2, "2 drôty na meď", 6.6, False, (0, 0, 0), "r", bg=True)
    # antenna pads
    pa = pad_of("ANT1.wire"); pb = pad_of("ANT2.wire")
    text(fx(pa["x"]) + 1.4 * S, fy(pb["y"]) + 2.4 * S, "anténa RDM6300:", 7, True, orange, "l", bg=True)
    text(fx(pa["x"]) + 1.4 * S, fy(pb["y"]) + 2.4 * S - 3.4, "2 drôty cievky", 6.6, False, orange, "l", bg=True)
    # right strip
    for nm, key in [("GM65 GND", "JG.GND"), ("GM65 RX", "JG.RX"), ("GM65 TX", "JG.TX"), ("GM65 VCC", "JG.VCC")]:
        p = pad_of(key); text(fx(p["x"]) + 1.6 * S, fy(p["y"]) - 0.9, nm, 7.2, True, (0, 0, 0), "l", bg=True)
    a, b = pad_of("LK1.a"), pad_of("LK1.b")
    c.setStrokeColorRGB(0.1, 0.1, 0.1); c.setLineWidth(0.6 * mm); c.setDash(1.5, 1.5); c.line(fx(a["x"]) * mm, fy(a["y"]) * mm, fx(b["x"]) * mm, fy(b["y"]) * mm); c.setDash()
    text(fx(a["x"]) + 1.4 * S, fy(Y(8.2)) - 0.9, "mostík (drôt)", 6.6, True, (0, 0, 0), "l", bg=True)
    cm, cp = pad_of("C1.-"), pad_of("C1.+")
    c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(0.4 * mm); c.circle(fx((cm["x"] + cp["x"]) / 2) * mm, fy(cm["y"]) * mm, 3.15 * S * mm, stroke=1, fill=0)
    text(fx((cm["x"] + cp["x"]) / 2), fy(cm["y"]) - 0.9 - 3.4, "C1 470 µF", 6.6, True, (0, 0, 0), "c", bg=True)
    text(fx(cm["x"]), fy(cm["y"]) + 2.6, "−", 9, True, (0, 0, 0), "c", bg=True); text(fx(cp["x"]), fy(cp["y"]) + 2.6, "+", 9, True, (0, 0, 0), "c", bg=True)
    da, dk = pad_of("D1.A"), pad_of("D1.K")
    rbox((da["x"] + dk["x"]) / 2, da["y"], 2.54, 1.6)
    c.setFillColorRGB(0, 0, 0); c.rect(fx(dk["x"] - 0.6) * mm, (fy(dk["y"]) - 0.8 * S) * mm, 0.4 * S * mm, 1.6 * S * mm, stroke=0, fill=1)
    text(fx((da["x"] + dk["x"]) / 2), fy(da["y"]) - 0.9 + 1.6 * S, "D1 1N5819", 7, True, (0, 0, 0), "c", bg=True)
    text(fx((da["x"] + dk["x"]) / 2), fy(da["y"]) - 0.9 - 1.5 * S, "prúžok = katóda", 6.4, False, (0, 0, 0), "c", bg=True)
    for key, nm in [("J1.GND", "GND"), ("J1.5V", "5V IN")]:
        p = pad_of(key); text(fx(p["x"]), fy(p["y"]) - 0.9 - 1.25 * S, nm, 6.6, True, (0, 0, 0), "c", bg=True)
    p = pad_of("J1.GND"); text(fx(p["x"]) - 1.5 * S, fy(p["y"]) - 0.9, "J1", 7.2, True, (0, 0, 0), "r", bg=True)
    text(PW / 2, oy - 7, "Súčiastky (všetko cez otvor, zapájkované zo spodnej strany):", 10, True, align="c", bg=True)
    bom = ["2× pätica 1×19 pinov 2,54 mm (ESP32, rozstup radov %.2f mm). RDM6300 so svojimi 10 pinmi (P1, P2, P3) sa zapájkuje do dosky." % ROW,
           "2× rezistor 220 Ω (R1, R2) postavené nastojato + LED 3 mm zelená a červená (dlhšia nôžka = +).",
           "Lišty 2,54 mm: 1×4 (GM65), 1×2 (J1 napájanie 5 V). Bzučiak a cievku RDM6300 pripojte drôtikmi na medenú stranu.",
           "C1 470 µF/10 V (6,3 mm, rozstup 2,5 mm, polarita!), D1 1N5819. Bez diódy dajte drôt medzi pady D1 (A a K).",
           "Mostík (drôt na hornej strane) prepojí dve časti GND cez vodiče GM65. Dva zdroje naraz (USB aj J1) pripájajte len s diódou D1."]
    for i, l in enumerate(bom): text(PW / 2, oy - 14 - 4.9 * i, l, 7.9, align="c", bg=True)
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
        "Používané piny: P32 zelená LED, P13 červená LED, P27 a P14 bzučiak, 5V a GND napájanie,",
        "P17 → RX čítačky GM65, P16 ← TX čítačky GM65, P21 ← TX čítačky RDM6300 (pravý rad).",
        "Pred leptaním porovnajte popisy na svojej doske s týmto zoznamom (doska ESP32 môže mať iné poradie)."])
    para("Firmvér pre túto dosku", [
        "V bodyguard_reader.ino nastavte BOARD_PCB na 1. Potom platí: zelená LED GPIO32, červená LED GPIO13, RDM6300 číta z GPIO21,",
        "bzučiak je medzi GPIO27 a GPIO14 (zapojenie v protifáze, hlasnejšie). GM65 ostáva na GPIO16 a GPIO17.",
        "Pozor: ak je bzučiak magnetický (odpor desiatky Ω), dajte k nemu do série rezistor 47 až 100 Ω alebo ho spínajte tranzistorom."])
    para("RDM6300: ako sa osadzuje", [
        "Pady má doska len na strane medi, preto sa modul osadzuje zhora, medzi rady ESP32: otočený súčiastkami k doske, dlhými pinmi dnu.",
        "Plastové puzdra pinov ho držia asi 2,5 mm nad doskou, pod ESP32 zostane rezerva (ESP32 v pätici je asi 11 mm nad doskou).",
        "Zapájkujete ho zo spodnej strany. Všetkých 10 pinov (P1, P2, P3) fixuje modul, zapojené sú len TX, 5V a GND (P1 pin 1, 5, 4).",
        "Cievku (anténu) zapájkujte do dvoch padov vľavo dole (ANT1, ANT2), poradie nehrá rolu. Držte ju mimo kovu, čipy sa prikladajú k nej.",
        "Overte pred spájkovaním: modul sedí na pady v tvare ako na výtlačku (modul je otočený, preto je zrkadlový oproti datasheetu)."])
    para("Rozstup radov pätíc ESP32 a koniec s USB", [
        "Zadaný rozstup radov je %.2f mm (stred pinu k stredu pinu). Overte ho na výtlačku, zmena je parameter ROW_SPACING v skripte." % ROW,
        "Dolná hrana dosky je %.1f mm pod posledným párom pinov (5V a CLK), USB konektor ESP32 má byť pri tejto hrane." % (H - Y(18)),
        "Ak je konektor ďalej alebo bližšie, napíšte mi vzdialenosť od posledného páru pinov po koniec konektora a hranu upravím."])
    para("Prenos tonera žehličkou (stručne)", [
        "1. Vytlačte stranu 1 laserovo na lesklý fotopapier alebo stranu z lesklého časopisu, bez šetrenia tonera, v mierke 100 %.",
        "2. Medenú dosku očistite jemným brúsnym papierom a odmastite acetónom. Nedotýkajte sa medi prstami.",
        "3. Papier položte tonerom na med, zafixujte páskou. Žehlite pri maximálnej teplote bez pary 3 až 5 minút, silno pritláčajte.",
        "4. Nechajte vychladnúť a ponorte do vody, papier opatrne zrolujte preč. Chyby prekreslite lakom na nechty alebo permanentkou.",
        "5. Leptajte, opláchnite, toner zmyte acetónom, navŕtajte otvory 1,0 mm (väčšie pre kondenzátor a lišty podľa potreby), montážne 3,2 mm."])
    para("Návrh a kontrola", [
        "Šírka ciest 1,0 mm (signály) a 1,5 mm (napájanie), medzera medzi meďou aspoň 0,6 mm, pad 1,9 mm.",
        "Skript make_pcb.py skontroloval medzery, skraty a prepojenia v presnej geometrii. Doska sa nevyrobila a výtlačok nebol overený.",
        "GND piny ESP32 sú vnútri dosky spojené, preto sú ľavé a pravé GND cesty samostatné a prepája ich ESP32."])
    c.showPage()
    c.save()

if __name__ == "__main__":
    e = check()
    print("DRC:", "OK" if not e else "\n".join(e))
    if e: sys.exit(1)
    if "--render" in sys.argv:
        out = os.path.join(HERE, "out"); os.makedirs(out, exist_ok=True)
        render_pdf(os.path.join(out, "bodyguard-reader-pcb.pdf"))
        render_png(os.path.join(out, "cesty-zrkadlovo-600dpi.png"), True, 600)
        render_png(os.path.join(out, "nahlad-zhora-300dpi.png"), False, 300)
        print("rendered into", out)
