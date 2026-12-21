#!/usr/bin/env python3
"""BodyGuard reader carrier board (single sided, through hole, traces only) for toner transfer.

Generates a 1:1 PDF (copper artwork for toner transfer, assembly view, notes) and PNG artwork, after checking the layout
(clearances and connectivity) in continuous geometry. Units are millimetres. Run: python3 make_pcb.py
"""
import math, os, sys

H = 53.3                       # board height; the ESP32 USB end is the bottom edge (width W is derived below)
ROW = float(os.environ.get("ROW_SPACING", "23.0"))   # distance between the two ESP32 socket rows (measure your board!)
PITCH = 2.54
XL, Y0 = 18.0, 3.0            # XL leaves room on the left for the horizontal 10 mm resistors
XR = XL + ROW
W = round(XR + 10.6 + 2.5 + 0.0, 1)   # board width (rectangle)
RPITCH = 10.0                  # hole spacing of the axial 220 ohm resistors
XC = XL + ROW / 2
Y = lambda i: round(Y0 + PITCH * i, 3)

# ESP32 NodeMCU-32S, view from the component side (antenna at the top, USB at the bottom)
LEFT = ["3V3", "EN", "SVP", "SVN", "P34", "P35", "P32", "P33", "P25", "P26", "P27", "P14", "P12", "GND", "P13", "SD2", "SD3", "CMD", "5V"]
RIGHT = ["GND", "P23", "P22", "TX", "RX", "P21", "GND", "P19", "P18", "P5", "P17", "P16", "P4", "P0", "P2", "P15", "SD1", "SD0", "CLK"]
NETOF = {("L", 0): "3V3", ("L", 6): "LEDG", ("L", 10): "BZA", ("L", 11): "BZB", ("L", 13): "GND", ("L", 14): "LEDR", ("L", 18): "5V",
         ("R", 5): "CHIPTX", ("R", 6): "GND", ("R", 10): "G17", ("R", 11): "G16"}

pads = []   # dict(name, x, y, d, net, drill)
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))

for i, n in enumerate(LEFT):
    pad(f"ESP.L{i}:{n}", XL, Y(i), NETOF.get(("L", i), f"NC.L{i}"))
for i, n in enumerate(RIGHT):
    pad(f"ESP.R{i}:{n}", XR, Y(i), NETOF.get(("R", i), f"NC.R{i}"))

# ---- chip reader 7941W: it has its own antenna coil, so it is NOT on this board. It sits at the box wall (hot glue) and three wires
# (3V3, TX, GND) go to this 1x3 header (3V3 comes from the ESP32 3V3 pin, so its TX never goes above 3.3 V).
XJ = XC
pad("JC.3V3", XJ, Y(4), "3V3"); pad("JC.TX", XJ, Y(5), "CHIPTX"); pad("JC.GND", XJ, Y(6), "GND")

# ---- left strip: LED + resistor chains (standing resistors), buzzer wire pads
XA1 = 5.0
XB1 = XA1 + RPITCH
LGX = 2.2                                      # GND rail on the far left
pad("R1.b", XB1, Y(6), "LEDG"); pad("R1.a", XA1, Y(6), "LEDGR"); pad("LEDG.A", XA1, Y(7), "LEDGR"); pad("LEDG.K", XA1, Y(8), "GND")
pad("BZ.A", XA1, Y(10), "BZA"); pad("BZ.B", XA1, Y(11), "BZB")
pad("R2.b", XB1, Y(14), "LEDR"); pad("R2.a", XA1, Y(14), "LEDRR"); pad("LEDR.A", XA1, Y(15), "LEDRR"); pad("LEDR.K", XA1, Y(16), "GND")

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

tr("LEDG", [(XL, Y(6)), (XB1, Y(6))])
tr("LEDGR", [(XA1, Y(6)), (XA1, Y(7))])
tr("BZA", [(XL, Y(10)), (XA1, Y(10))])
tr("BZB", [(XL, Y(11)), (XA1, Y(11))])
tr("LEDR", [(XL, Y(14)), (XB1, Y(14))])
tr("LEDRR", [(XA1, Y(14)), (XA1, Y(15))])
tr("GND", [(XA1, Y(8)), (LGX, Y(8)), (LGX, Y(16)), (XA1, Y(16))], RAIL)
tr("GND", [(XL, Y(13)), (LGX, Y(13))], RAIL)
# inside, between the ESP32 rows
tr("3V3", [(XL, Y(0)), (XJ, Y(0)), (XJ, Y(4))], RAIL)
tr("CHIPTX", [(XJ, Y(5)), (XR, Y(5))])
tr("GND", [(XJ, Y(6)), (XR, Y(6))], RAIL)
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
    text(PW / 2, 273, "NEZRKADLENE, na prenos tonera žehličkou (pri prenose sa obrázok otočí). Tlačte v mierke 100 % (Skutočná veľkosť), laserová tlačiareň.", 9, align="c")
    text(PW / 2, 268, "Toner patrí na medenú stranu. Rozmer dosky %.1f × %.1f mm. Jednostranná doska, len cesty (žiadne plochy medi)." % (W, H), 9, align="c")
    board_frame(ox, oy, False)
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
    # 7941W cable header
    for key, nm in [("JC.3V3", "3V3"), ("JC.TX", "TX"), ("JC.GND", "GND")]:
        pj = pad_of(key); text(fx(pj["x"]) + 1.6 * S, fy(pj["y"]) - 0.9, nm, 7.2, True, orange, "l", bg=True)
    pj = pad_of("JC.3V3")
    text(fx(pj["x"]) - 1.6 * S, fy(pj["y"]) - 0.9 + 1.3, "čítačka 7941W:", 7.2, True, orange, "r", bg=True)
    text(fx(pj["x"]) - 1.6 * S, fy(pj["y"]) - 0.9 - 2.2, "3 drôty z modulu", 6.6, False, orange, "r", bg=True)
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
        rbox((pa["x"] + pb["x"]) / 2, pa["y"], abs(pb["x"] - pa["x"]) - 2.6, 2.4)
        text(fx((pa["x"] + pb["x"]) / 2), fy(pa["y"]) - 0.9 - 2.2 * S, rn + " 220 Ω", 7, True, (0, 0, 0), "c", bg=True)
        c.setStrokeColorRGB(*col); c.setLineWidth(0.5 * mm)
        c.circle(fx(pla["x"]) * mm, fy((pla["y"] + plk["y"]) / 2) * mm, 1.9 * S * mm, stroke=1, fill=0)
        text(fx(pla["x"]) - 1.8 * S, fy((pla["y"] + plk["y"]) / 2) - 0.9, nm, 7, True, col, "r", bg=True)
        text(fx(pla["x"]) + 2.0, fy(pla["y"]) - 1.0, "+", 8, True, bg=True); text(fx(plk["x"]) + 2.0, fy(plk["y"]) - 1.0, "−", 8, True, bg=True)
    pa = pad_of("BZ.A")
    text(fx(pa["x"]) - 1.6 * S, fy(pa["y"]) - 0.9 + 1.2 * S, "bzučiak:", 7, True, (0, 0, 0), "r", bg=True)
    text(fx(pa["x"]) - 1.6 * S, fy(pa["y"]) - 0.9 - 0.2, "2 drôty na meď", 6.6, False, (0, 0, 0), "r", bg=True)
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
    bom = ["2× pätica 1×19 pinov 2,54 mm (ESP32, rozstup radov %.2f mm). Čítačka 7941W sa na dosku nesadá, pripojí sa tromi drôtmi." % ROW,
           "2× rezistor 220 Ω (R1, R2) s drôtovými vývodmi, ležiace, rozstup dier %.0f mm + LED 3 mm zelená a červená (dlhšia nôžka = +)." % RPITCH,
           "Lišty 2,54 mm: 1×4 (GM65), 1×3 (JC čítačka 7941W), 1×2 (J1 napájanie 5 V). Bzučiak pripojte drôtikmi na medenú stranu.",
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
        "P17 → RX čítačky GM65, P16 ← TX čítačky GM65, P21 ← TX čítačky čipov 7941W (pravý rad), 3V3 → napájanie 7941W (ľavý rad).",
        "Pred leptaním porovnajte popisy na svojej doske s týmto zoznamom (doska ESP32 môže mať iné poradie)."])
    para("Firmvér pre túto dosku", [
        "V bodyguard_reader.ino nastavte BOARD_PCB na 1. Potom platí: zelená LED GPIO32, červená LED GPIO13, čítačka čipov číta z GPIO21,",
        "bzučiak je medzi GPIO27 a GPIO14 (zapojenie v protifáze, hlasnejšie). GM65 ostáva na GPIO16 a GPIO17.",
        "Pozor: ak je bzučiak magnetický (odpor desiatky Ω), dajte k nemu do série rezistor 47 až 100 Ω alebo ho spínajte tranzistorom."])
    para("Čítačka čipov 7941W: ako sa pripája", [
        "Modul má vlastnú anténu (cievka na doske), preto sa na túto dosku nesadá. Prilepte ho tavnou pištoľou na stenu krabičky, ku ktorej sa",
        "prikladajú čipy (najďalej od skla), cievkou k stene, mimo kovu. Dosah je približne 3 až 5 cm.",
        "Na dosku idú len tri drôty, do lišty JC (1×3, zhora): 3V3 (napájanie modulu, pin 3.3-5V), TX (pin TX/D0), GND.",
        "RX a ostatné piny modulu (CST, RX/D1) nezapájajte. Pri zapájaní overte popis na module a multimetrom GND a napájanie.",
        "Modul je napájaný z pinu 3V3 ESP32, takže jeho TX nikdy neprekročí 3,3 V (merané 3,1 V). Žiadny delič netreba."])
    para("Rozstup radov pätíc ESP32 a koniec s USB", [
        "Zadaný rozstup radov je %.2f mm (stred pinu k stredu pinu). Overte ho na výtlačku, zmena je parameter ROW_SPACING v skripte." % ROW,
        "Dolná hrana dosky je %.1f mm pod posledným párom pinov (5V a CLK), USB konektor ESP32 má byť pri tejto hrane." % (H - Y(18)),
        "Ak je konektor ďalej alebo bližšie, napíšte mi vzdialenosť od posledného páru pinov po koniec konektora a hranu upravím."])
    para("Prenos tonera žehličkou (stručne)", [
        "1. Vytlačte stranu 1 laserovo na lesklý fotopapier alebo stranu z lesklého časopisu, bez šetrenia tonera, v mierke 100 %. Výtlačok NIE JE zrkadlový: pri prítlaku tonerom na meď sa otočí.",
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
