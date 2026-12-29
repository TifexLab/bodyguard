#!/usr/bin/env python3
"""KidGate classroom node board (single sided, through hole, traces only) for toner transfer.

One node = ESP32-C3 Super Mini (on female header strips, USB-C at the bottom edge) + CAN module SN65HVD230 + MP1584 12 V -> 5 V + screw terminals
for the bus cable (in and out), the 4 wire cable to the PN532 reader and nothing else. Generates a 1:1 PDF (copper artwork, assembly view, notes)
and PNG artwork after checking the layout (clearances and connectivity). Units are millimetres. Run: python3 make_node_pcb.py [--render]
The same conventions as make_pcb.py (the main reader board): not mirrored artwork for toner transfer, traces only, no copper fills.
"""
import math, os, sys

PITCH = 2.54
ROW = float(os.environ.get("ROW_SPACING", "15.24"))      # distance between the two rows of ESP32-C3 header holes (measure your board!)
PIN_FROM_USB = float(os.environ.get("PIN_FROM_USB", "2.7"))  # first pin hole to the tip of the USB-C connector (measured on the picture, check it)
USB_OVER = 0.5                                           # the USB-C tip sticks out of the board edge by this much
ESP_L, ESP_W = 22.5, 18.0                                # ESP32-C3 Super Mini size (USB at the bottom here)

XL = 7.0                                                 # left row of the ESP32 header holes
XR = XL + ROW                                            # right row
Y0 = 30.0                                                # first header hole row (top, antenna end)
Y = lambda i: round(Y0 + PITCH * i, 3)
H = round(Y(7) + PIN_FROM_USB - USB_OVER, 1)             # USB end of the ESP32 = bottom edge of the board

TYT = 5.0                                                # screw terminal pads (wire entry from the top edge)
XT0, POLE, BLK = 6.0, 5.08, 11.0                         # 2-pole blocks, 5.08 mm pole pitch, 11 mm between blocks
bx = lambda j, i: round(XT0 + BLK * j + POLE * i, 3)
W = round(bx(5, 1) + 1.15 + 3.0, 1)

SIG, RAIL, GAP = 1.0, 1.5, 0.6
HOLE_D, HOLE_KEEPOUT = 3.2, 2.75

pads = []
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))
traces = []
def tr(net, pts, w=SIG): traces.append(dict(net=net, w=w, pts=[(round(x, 3), round(y, 3)) for x, y in pts]))

# ---- ESP32-C3 Super Mini seen from the component side with the USB-C at the bottom (the picture of the board turned by 180 degrees)
LEFT = ["G21", "G20", "G10", "G9", "G8", "G7", "G6", "G5"]
RIGHT = ["G0", "G1", "G2", "G3", "G4", "3V3", "GND", "5V"]
NETOF = {("L", 2): "CANTX", ("L", 5): "CANRX", ("R", 3): "RDRX", ("R", 4): "RDTX", ("R", 5): "3V3", ("R", 6): "GND", ("R", 7): "5V"}
for i, n in enumerate(LEFT): pad(f"ESP.L{i}:{n}", XL, Y(i), NETOF.get(("L", i), f"NC.L{i}"))
for i, n in enumerate(RIGHT): pad(f"ESP.R{i}:{n}", XR, Y(i), NETOF.get(("R", i), f"NC.R{i}"))

# ---- CAN module SN65HVD230 (26.92 x 10.24 mm, four pins along the short edge, CANL/CANH header 17 mm from that edge), lying above the ESP32
CM_W, CM_H = 26.92, 10.24
CN_Y = [round(Y0 - 4 * PITCH + k * PITCH, 3) for k in range(4)]       # rows -4..-1: 3V3, GND, RX, TX
pad("CN.3V3", XL, CN_Y[0], "3V3"); pad("CN.GND", XL, CN_Y[1], "GND"); pad("CN.RX", XL, CN_Y[2], "CANRX"); pad("CN.TX", XL, CN_Y[3], "CANTX")
CM_X0, CM_Y0 = XL - 1.3, round((CN_Y[1] + CN_Y[2]) / 2 - CM_H / 2, 3)
CHX = CM_X0 + 17.0
CH_Y = ((CN_Y[1] + CN_Y[2]) / 2 - 1.27, (CN_Y[1] + CN_Y[2]) / 2 + 1.27)  # CANL (upper) and CANH (lower) header pins

# ---- screw terminals along the top edge: [H][L][reader TX/RX][reader VCC/GND][+12 V][GND]; the two poles of the bus blocks are bridged on the board
T = dict(d=2.3, drill=1.3)
pad("TH.in", bx(0, 0), TYT, "CANH", **T); pad("TH.out", bx(0, 1), TYT, "CANH", **T)
pad("TL.in", bx(1, 0), TYT, "CANL", **T); pad("TL.out", bx(1, 1), TYT, "CANL", **T)
pad("TR.TX", bx(2, 0), TYT, "RDRX", **T); pad("TR.RX", bx(2, 1), TYT, "RDTX", **T)
pad("TR.VCC", bx(3, 0), TYT, "3V3", **T); pad("TR.GND", bx(3, 1), TYT, "GND", **T)
pad("TV.in", bx(4, 0), TYT, "V12", **T); pad("TV.out", bx(4, 1), TYT, "V12", **T)
pad("TG.in", bx(5, 0), TYT, "GND", **T); pad("TG.out", bx(5, 1), TYT, "GND", **T)
tap = lambda j: round(bx(j, 0) + POLE / 2, 3)

# wire pads for the CANH / CANL wires going to the module header
JY = 14.0
pad("JH", tap(0), JY, "CANH"); pad("JL", tap(1), JY, "CANL")

# ---- MP1584 step-down module 22 x 17 mm, turned by 180 degrees (OUT on the left, IN on the right)
MP_X0, MP_Y0, MP_L, MP_W = 42.0, round(Y(7) - 15.0, 3), 22.0, 17.0
MPXL, MPXR = MP_X0 + 1.8, MP_X0 + MP_L - 1.8
MPY1, MPY2 = MP_Y0 + 2.0, MP_Y0 + MP_W - 2.0
pad("MP.OUT-", MPXL, MPY1, "GND"); pad("MP.OUT+", MPXL, MPY2, "5VIN")
pad("MP.IN-", MPXR, MPY1, "GND"); pad("MP.IN+", MPXR, MPY2, "V12")
# D1 1N5819 (cathode towards the ESP32), C1 470 uF, power LED with 1 kohm in its wire
D1K, D1A = 33.38, 33.38 + 7.62
pad("D1.K", D1K, Y(7), "5V"); pad("D1.A", D1A, Y(7), "5VIN")
pad("C1.+", 25.4, Y(7), "5V"); pad("C1.-", 27.8, Y(6), "GND")
pad("PL.+", 30.0, Y(7), "5V"); pad("PL.-", 32.5, Y(6), "GND")

# ---- traces
for j, net in ((0, "CANH"), (1, "CANL"), (4, "V12"), (5, "GND")):
    tr(net, [(bx(j, 0), TYT), (bx(j, 1), TYT)], RAIL)                 # bridge between the in pole and the out pole
tr("CANH", [(tap(0), TYT), (tap(0), JY)]); tr("CANL", [(tap(1), TYT), (tap(1), JY)])
tr("RDRX", [(bx(2, 0), TYT), (bx(2, 0), Y(3)), (XR, Y(3))])           # reader TX -> ESP RX (GPIO3)
tr("RDTX", [(bx(2, 1), TYT), (bx(2, 1), Y(4)), (XR, Y(4))])           # ESP TX (GPIO4) -> reader RX
tr("3V3", [(bx(3, 0), TYT), (bx(3, 0), Y(5)), (XR, Y(5))])            # reader supply 3.3 V
tr("GND", [(bx(3, 1), TYT), (bx(3, 1), MPY1), (MPXL, MPY1)], RAIL)     # reader GND down to the MP1584 OUT-
tr("V12", [(tap(4), TYT), (tap(4), MPY2), (MPXR, MPY2)], RAIL)
tr("GND", [(tap(5), TYT), (tap(5), MPY1), (MPXR, MPY1)], RAIL)
tr("5VIN", [(MPXL, MPY2), (D1A, MPY2)], RAIL)
tr("5V", [(D1K, Y(7)), (XR, Y(7))], RAIL)
tr("GND", [(XR, Y(6)), (41.0, Y(6)), (41.0, MPY1), (MPXL, MPY1)], RAIL)
# the CAN module gets 3V3 and GND from the inner region between the two header rows, up and into its pins
tr("3V3", [(XR, Y(5)), (18.5, Y(5)), (18.5, CN_Y[0]), (XL, CN_Y[0])], RAIL)
tr("GND", [(XR, Y(6)), (15.0, Y(6)), (15.0, CN_Y[1]), (XL, CN_Y[1])], RAIL)
# CAN signals go round the left side of the header row (RX on the outer lane, TX on the inner lane: they do not cross)
tr("CANRX", [(XL, CN_Y[2]), (1.8, CN_Y[2]), (1.8, Y(5)), (XL, Y(5))])
tr("CANTX", [(XL, CN_Y[3]), (4.4, CN_Y[3]), (4.4, Y(2)), (XL, Y(2))])
HOLES = [(3.0, 12.0), (W - 3.0, 12.0), (3.0, H - 3.0), (W - 3.0, H - 3.0)]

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
            # the GND pins of the ESP32 and the four pads of the MP1584 are common inside those modules, so each GND island needs one of them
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
    ox, oy = (PW - W * S) / 2, 297 - 38 - H * S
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
    blue, orange, green, red, purple, yel = (0.1, 0.35, 0.7), (0.85, 0.4, 0.0), (0, 0.5, 0.1), (0.8, 0, 0), (0.55, 0.1, 0.75), (0.75, 0.6, 0.0)
    ink = (0.1, 0.1, 0.1)
    def outline(x0_, y0_, w_, h_, col, dash=(3, 2), lw=0.5):
        c.setStrokeColorRGB(*col); c.setLineWidth(lw * mm); c.setDash(*dash) if dash else c.setDash()
        c.rect(fx(x0_) * mm, fy(y0_ + h_) * mm, w_ * S * mm, h_ * S * mm, stroke=1, fill=0); c.setDash()
    # ESP32-C3 on its header strips (USB-C tip sticks out of the bottom edge)
    ex0 = (XL + XR) / 2 - ESP_W / 2
    outline(ex0, H + USB_OVER - ESP_L, ESP_W, ESP_L, blue)
    text(fx((XL + XR) / 2), fy(Y(3.4)) - 1, "ESP32-C3", 8, True, blue, "c", bg=True)
    text(fx((XL + XR) / 2), fy(Y(3.4)) - 4.6, "Super Mini", 7, False, blue, "c", bg=True)
    text(fx((XL + XR) / 2), fy(H - 1.2) + 0.2, "USB-C ▼", 6.5, True, blue, "c", bg=True)
    for key, nm in (("ESP.L2:G10", "G10 CAN TX"), ("ESP.L5:G7", "G7 CAN RX")):
        text(fx(XL) + 1.7 * S, fy(pad_of(key)["y"]) - 0.9, nm, 5.2, True, blue, "l", bg=True)
    for key, nm in (("ESP.R3:G3", "G3 RX"), ("ESP.R4:G4", "G4 TX"), ("ESP.R5:3V3", "3V3"), ("ESP.R6:GND", "GND"), ("ESP.R7:5V", "5V")):
        text(fx(XR) - 1.7 * S, fy(pad_of(key)["y"]) - 0.9, nm, 5.2, True, blue, "r", bg=True)
    # CAN module and its two wires
    outline(CM_X0, CM_Y0, CM_W, CM_H, ink, dash=None, lw=0.4)
    text(fx(CM_X0 + CM_W) - 1.0, fy(CM_Y0 + CM_H) + 0.9 * S + 1.0, "CAN modul SN65HVD230", 5.8, True, (0.1, 0.25, 0.6), "r", bg=True)
    for key, nm in (("CN.3V3", "3.3V"), ("CN.GND", "GND"), ("CN.RX", "CAN RX"), ("CN.TX", "CAN TX")):
        text(fx(XL) + 1.6 * S, fy(pad_of(key)["y"]) - 0.9, nm, 5.6, True, ink, "l")
    for yy, nm, jn in ((CH_Y[0], "CANL", "JL"), (CH_Y[1], "CANH", "JH")):
        c.setFillColorRGB(*yel); c.circle(fx(CHX) * mm, fy(yy) * mm, 0.9 * S * mm, stroke=0, fill=1)
        text(fx(CHX) + 1.6 * S, fy(yy) - 0.9, nm, 5.6, True, yel, "l")
        c.setStrokeColorRGB(*yel); c.setLineWidth(0.35 * mm); c.setDash(1.2, 1.2)
        c.line(fx(CHX) * mm, fy(yy) * mm, fx(pad_of(jn)["x"]) * mm, fy(pad_of(jn)["y"]) * mm); c.setDash()
    text(fx(pad_of("JH")["x"]), fy(JY) - 2.2 * S, "JH → CANH", 5.6, True, yel, "c", bg=True)
    text(fx(pad_of("JL")["x"]), fy(JY) - 2.2 * S, "JL → CANL", 5.6, True, yel, "c", bg=True)
    # MP1584 turned by 180 degrees
    outline(MP_X0, MP_Y0, MP_L, MP_W, purple)
    text(fx(MP_X0 + MP_L / 2), fy(MP_Y0 + MP_W / 2) - 1, "MP1584", 8, True, purple, "c", bg=True)
    text(fx(MP_X0 + MP_L / 2), fy(MP_Y0 + MP_W / 2) - 4.4, "5,0–5,2 V, otočený: OUT vľavo", 5.4, False, purple, "c", bg=True)
    for key, nm, al in (("MP.OUT-", "OUT−", "r"), ("MP.OUT+", "OUT+", "r"), ("MP.IN-", "IN−", "l"), ("MP.IN+", "IN+", "l")):
        pp = pad_of(key); text(fx(pp["x"]) + (-1.7 if al == "r" else 1.7) * S, fy(pp["y"]) - 0.9, nm, 5.4, True, purple, al, bg=True)
    # D1, C1, LED
    text(fx((D1K + D1A) / 2), fy(Y(7)) - 4.2, "D1 1N5819 (prúžok K doľava)", 5.4, True, ink, "c", bg=True)
    text(fx(D1K), fy(Y(7)) + 1.3 * S, "K", 5.8, True, ink, "c"); text(fx(D1A), fy(Y(7)) + 1.3 * S, "A", 5.8, True, ink, "c")
    text(fx(26.6), fy(Y(7)) + 2.0 * S + 0.5, "C1 470 µF", 5.4, True, ink, "c", bg=True)
    text(fx(31.2), fy(Y(7)) + 2.0 * S + 0.5, "LED + 1 kΩ", 5.4, True, ink, "c", bg=True)
    # terminals
    for j, nm, sub in ((0, "CAN H", "z uzla / do uzla"), (1, "CAN L", "z uzla / do uzla"), (2, "TX čít. | RX čít.", "PN532"), (3, "3V3 | GND", "PN532"), (4, "+12 V", "z uzla / do uzla"), (5, "GND", "z uzla / do uzla")):
        cx = (bx(j, 0) + bx(j, 1)) / 2
        outline(bx(j, 0) - 2.6, TYT - 4.2, POLE + 5.2, 7.6, green, dash=None, lw=0.4)
        text(fx(cx), fy(TYT) + 3.4 * S + 3.2, nm, 6.2, True, green, "c")
        text(fx(cx), fy(TYT) + 3.4 * S - 0.1, sub, 4.6, False, green, "c")
    text(fx(bx(0, 0)), fy(TYT) - 2.9 * S - 3.5, "ľavý pól = z predošlého uzla / z vrátnice", 5.0, False, green, "l")
    text(fx(bx(5, 1)), fy(TYT) - 2.9 * S - 3.5, "pravý pól = do ďalšieho uzla", 5.0, False, green, "r")
    c.showPage()

    # ---- page 3: notes
    y = 280.0
    from reportlab.lib.utils import simpleSplit
    def para(s, size=9.0, bold=False, gap=5.2):
        nonlocal y
        indent = 3.0 if s.startswith("  ") else 0.0
        font = "DVB" if bold else "DV"
        for k, ln in enumerate(simpleSplit(s.strip(), font, size, (PW - 30 - indent - (2.5 if k_cont(s) else 0)) * mm)):
            text(15 + indent + (2.5 if k > 0 and k_cont(s) else 0), y, ln, size, bold); y -= gap * 0.95 if k < 0 else gap
    def k_cont(s): return s.lstrip().startswith(("•", "1.", "2.", "3.", "4.", "5.", "6."))
    text(PW / 2, y, "KidGate uzol triedy: poznámky k zostave", 15, True, align="c"); y -= 12
    for s in ("Čo uzol robí: ESP32-C3 načíta číslo čipu z čítačky PN532 (malá krabička pri dverách) a pošle ho po zbernici CAN",
              "s číslom uzla na hlavné ESP32 pri vrátnici. Jeden kábel zbernice (CAN H, CAN L, +12 V, GND) prechádza celou chodbou.",
              "Doska je určená pre jednu triedu: hlavnú dosku (čítačka na vrátnici) to nenahrádza."):
        para(s)
    y -= 3; para("Svorky 5,08 mm (2-pólové, diery 1,3 mm)", 10, True)
    for s in ("• CAN H, CAN L, +12 V a GND: každý blok má dva póly prepojené cestou na doske. Ľavý pól = kábel z predošlého uzla, pravý = kábel do ďalšieho.",
              "  Posledný uzol má obsadený len ľavý pól. Káble sa tak zapájajú v rovnakom poradí farieb.",
              "• Čítačka PN532 (4 drôty): „TX čít.“ = TX čítačky (ide na GPIO3 ESP32), „RX čít.“ = RX čítačky (z GPIO4), 3V3 = napájanie čítačky 3,3 V, GND.",
              "  Čítačka sa napája z 3,3 V ESP32-C3 (to je to isté zapojenie ako v README prototypu). DIP prepínače PN532 do polohy UART (HSU).",
              "  Ak by tvoj modul PN532 potreboval 5 V, odpojte 3V3 a spojte svorku s pádom 5V drôtom."):
        para(s)
    y -= 3; para("Súčiastky a poradie osadzovania", 10, True)
    for s in ("1. Svorky (6 blokov), zbernica a čítačka: najprv overte spojitosť medzi ľavým a pravým pólom každého bloku.",
              "2. MP1584: osadený otočený (OUT vľavo, IN vpravo). Pred osadením ESP nastavte výstup trimrom na 5,0–5,2 V a skontrolujte nameraním.",
              "3. D1 1N5819: prúžok (katóda K) doľava k ESP32, anóda A doprava k MP1584. C1 470 µF/10 V: + (dlhšia nôžka) na ľavý dolný pad C1+ (lišta 5V), − (pruh na puzdre) na pravý horný pad C1− (lišta GND).",
              "   LED kontrolka s rezistorom 1 kΩ v drôte: + na pad PL+ (dole), − na pad PL− (na lište GND).",
              "4. Dutinkové lišty 1×8 (2 kusy) pre ESP32-C3: rozstup radov %.2f mm (zmerajte svoju dosku). USB-C musí vyčnievať cez spodný okraj dosky." % ROW,
              "   Dutinkové lišty spájkujte vo vodorovnej polohe (zasuňte do nich ESP32-C3 a až potom spájkujte).",
              "5. CAN modul SN65HVD230: 4 piny do padov 3.3V, GND, CAN RX, CAN TX (modul leží nad ESP32). Poradie pinov podľa potlače modulu: skontrolujte.",
              "   Drôty z hlavičky CANL na pad JL a z hlavičky CANH na pad JH (žlté čiary). Pri koncovom uzle nechajte rezistor 120 Ω medzi CAN H a CAN L, inde ho odpojte.",
              "6. Hotový uzol skúšajte najprv len s 12 V zo zdroja, bez ESP32 a bez CAN modulu: na MP1584 OUT je 5,0–5,2 V, na lište 5V okolo 4,8 V."):
        para(s)
    y -= 3; para("Piny ESP32-C3 (firmvér firmware/can_prototype/can_node, NODE_PCB 1)", 10, True)
    for s in ("CAN TX = GPIO10, CAN RX = GPIO7. PN532: ESP RX = GPIO3 (z TX čítačky), ESP TX = GPIO4 (do RX čítačky). Číslo uzla NODE_ID nastavte v kóde.",
              "GPIO20 a GPIO21 sa zámerne nepoužívajú pre CAN TX: pri štarte tam ESP32 vypisuje a vysielal by na zbernicu."):
        para(s)
    y -= 3; para("Meranie pred prvým zapnutím", 10, True)
    for s in ("• GND zbernice (svorka GND) a GND ESP32 majú byť spojené len cez MP1584 (IN− a OUT− sú v module spojené): zmerajte spojitosť pri osadenom module.",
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
