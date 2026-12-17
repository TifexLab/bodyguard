#!/usr/bin/env python3
"""BodyGuard reader carrier board (single sided, through hole, traces only) for toner transfer.

Generates a 1:1 PDF (mirrored copper artwork, assembly view, notes) and PNG artwork, after checking the layout
(clearances and connectivity) in continuous geometry. Units are millimetres. Run: python3 make_pcb.py
"""
import math, os, sys

W, H = 101.6, 66.04            # board size
ROW = float(os.environ.get("ROW_SPACING", "25.4"))   # distance between the two ESP32 socket rows (measure your board!)
PITCH = 2.54
XL, Y0 = 40.64, 7.62
XR = XL + ROW
Y = lambda i: round(Y0 + PITCH * i, 3)

# ESP32 NodeMCU-32S, view from the component side (antenna at the top, USB at the bottom)
LEFT = ["3V3", "EN", "SVP", "SVN", "P34", "P35", "P32", "P33", "P25", "P26", "P27", "P14", "P12", "GND", "P13", "SD2", "SD3", "CMD", "5V"]
RIGHT = ["GND", "P23", "P22", "TX", "RX", "P21", "GND", "P19", "P18", "P5", "P17", "P16", "P4", "P0", "P2", "P15", "SD1", "SD0", "CLK"]
NETOF = {("L", 8): "LEDG", ("L", 9): "LEDR", ("L", 10): "BZA", ("L", 11): "BZB", ("L", 13): "GND", ("L", 18): "5V",
         ("R", 0): "GND", ("R", 5): "RDMTX", ("R", 6): "GND", ("R", 10): "G17", ("R", 11): "G16"}

pads = []   # dict(name, x, y, d, net, drill)
def pad(name, x, y, net, d=1.9, drill=1.0):
    pads.append(dict(name=name, x=round(x, 3), y=round(y, 3), d=d, net=net, drill=drill))

for i, n in enumerate(LEFT):
    pad(f"ESP.L{i}:{n}", XL, Y(i), NETOF.get(("L", i), f"NC.L{i}"))
for i, n in enumerate(RIGHT):
    pad(f"ESP.R{i}:{n}", XR, Y(i), NETOF.get(("R", i), f"NC.R{i}"))

# left side
pad("R1.1", 22.86, 20.32, "LEDGR", 2.2); pad("R1.2", 33.02, 20.32, "LEDG", 2.2)       # 220 R, green LED
pad("R2.1", 22.86, 25.40, "LEDRR", 2.2); pad("R2.2", 33.02, 25.40, "LEDR", 2.2)       # 220 R, red LED
pad("LEDG.A", 12.7, 20.32, "LEDGR"); pad("LEDG.K", 12.7, 22.86, "GND")
pad("LEDR.A", 12.7, 25.40, "LEDRR"); pad("LEDR.K", 12.7, 27.94, "GND")
pad("BZ.A", 30.48, 33.02, "BZA"); pad("BZ.B", 30.48, 35.56, "BZB")
pad("C1.-", 30.48, 43.18, "GND", 2.2); pad("C1.+", 30.48, 48.26, "5V", 2.2)
pad("J1.GND", 5.08, 50.80, "GND"); pad("J1.5V", 5.08, 53.34, "5VIN")
pad("D1.A", 15.24, 53.34, "5VIN", 2.2); pad("D1.K", 25.40, 53.34, "5V", 2.2)
# right side
XH = 86.36
pad("JR.GND", XH, 10.16, "GND"); pad("JR.5V", XH, 12.70, "5V"); pad("JR.TX", XH, 15.24, "RDMTX")
pad("JG.GND", XH, 25.40, "GND"); pad("JG.RX", XH, 27.94, "G17"); pad("JG.TX", XH, 30.48, "G16"); pad("JG.VCC", XH, 33.02, "5V")

SIG, RAIL = 1.0, 1.5
traces = []   # dict(net, w, pts)
def tr(net, pts, w=SIG): traces.append(dict(net=net, w=w, pts=[(round(x, 3), round(y, 3)) for x, y in pts]))

tr("LEDG", [(XL, 27.94), (36.83, 27.94), (36.83, 20.32), (33.02, 20.32)])
tr("LEDGR", [(22.86, 20.32), (12.7, 20.32)])
tr("LEDR", [(XL, 30.48), (33.02, 30.48), (33.02, 25.40)])
tr("LEDRR", [(22.86, 25.40), (12.7, 25.40)])
tr("GND", [(12.7, 22.86), (5.08, 22.86)], RAIL)
tr("GND", [(12.7, 27.94), (5.08, 27.94)], RAIL)
tr("GND", [(5.08, 22.86), (5.08, 50.80)], RAIL)
tr("GND", [(5.08, 40.64), (XL, 40.64)], RAIL)
tr("GND", [(30.48, 43.18), (30.48, 40.64)], RAIL)
tr("BZA", [(XL, 33.02), (30.48, 33.02)])
tr("BZB", [(XL, 35.56), (30.48, 35.56)])
tr("5VIN", [(5.08, 53.34), (15.24, 53.34)], RAIL)
tr("5V", [(25.40, 53.34), (XL, 53.34)], RAIL)
tr("5V", [(30.48, 48.26), (30.48, 53.34)], RAIL)
tr("5V", [(XL, 53.34), (XL, 60.96), (93.98, 60.96), (93.98, 12.70)], RAIL)
tr("5V", [(XH, 12.70), (93.98, 12.70)], RAIL)
tr("5V", [(XH, 33.02), (93.98, 33.02)], RAIL)
tr("GND", [(XR, 7.62), (83.82, 7.62), (XH, 10.16)], RAIL)
tr("RDMTX", [(XR, 20.32), (81.28, 20.32), (XH, 15.24)])
tr("GND", [(XR, 22.86), (83.82, 22.86), (XH, 25.40)], RAIL)
tr("G17", [(XR, 33.02), (71.12, 33.02), (76.2, 27.94), (XH, 27.94)])
tr("G16", [(XR, 35.56), (76.2, 35.56), (81.28, 30.48), (XH, 30.48)])
HOLES = [(3.81, 3.81), (97.79, 3.81), (3.81, 62.23), (97.79, 62.23)]   # M3 mounting holes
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

    def board_frame(ox, oy, mirrored, grey=False, labels=False):
        # returns functions mapping board coordinates to page mm
        fx = (lambda x: ox + (W - x)) if mirrored else (lambda x: ox + x)
        fy = lambda y: oy + (H - y)
        col = (0.55, 0.55, 0.55) if grey else (0, 0, 0)
        c.setLineCap(1); c.setLineJoin(1)
        for t in traces:
            c.setStrokeColorRGB(*col); c.setLineWidth(t["w"] * mm)
            p = c.beginPath(); p.moveTo(fx(t["pts"][0][0]) * mm, fy(t["pts"][0][1]) * mm)
            for x, y in t["pts"][1:]: p.lineTo(fx(x) * mm, fy(y) * mm)
            c.drawPath(p, stroke=1, fill=0)
        for pd in pads:
            c.setFillColorRGB(*col); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, pd["d"] / 2 * mm, stroke=0, fill=1)
            c.setFillColorRGB(1, 1, 1); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, 0.25 * mm, stroke=0, fill=1)
        return fx, fy

    # ---- page 1: copper artwork, mirrored (for toner transfer)
    ox, oy = (PW - W) / 2, 150.0
    text(PW / 2, 280, "BodyGuard čítačka: cesty na plošný spoj", 15, True, align="c")
    text(PW / 2, 273, "ZRKADLOVO, na prenos tonera žehličkou. Tlačte v mierke 100 % (Skutočná veľkosť), laserová tlačiareň.", 9, align="c")
    text(PW / 2, 268, "Toner patrí na medenú stranu. Rozmer dosky %.1f × %.1f mm. Jednostranná doska, len cesty (žiadne plochy medi)." % (W, H), 9, align="c")
    board_frame(ox, oy, True)
    c.setLineWidth(0.15 * mm); c.setStrokeColorRGB(0, 0, 0)
    for cx, cy, sx, sy in [(0, 0, -1, -1), (W, 0, 1, -1), (0, H, -1, 1), (W, H, 1, 1)]:
        x0 = ox + (W - cx); y0 = oy + (H - cy)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 3.0) * mm, (y0 - sy * 0.6) * mm)
        c.line((x0 + sx * 0.6) * mm, (y0 - sy * 0.6) * mm, (x0 + sx * 0.6) * mm, (y0 - sy * 3.0) * mm)
    # scale check (only to verify the print size, cut it away before the transfer)
    c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(0.3 * mm)
    c.line(55 * mm, 125 * mm, 155 * mm, 125 * mm); c.line(55 * mm, 123 * mm, 55 * mm, 127 * mm); c.line(155 * mm, 123 * mm, 155 * mm, 127 * mm)
    text(PW / 2, 128, "Kontrola mierky: táto čiara musí mať presne 100 mm (a nepoužívajte „prispôsobiť stránke“).", 8.5, align="c")
    text(PW / 2, 112, "Pred leptaním: po vytlačení priložte vodivé nožičky (ESP32 pätice, hlavičky) k papieru a overte rozstup.", 9, align="c")
    text(PW / 2, 106, "Rozstup radov pätíc ESP32 je %.2f mm (zmerajte svoju dosku, pozri strana 3)." % ROW, 9, align="c")
    c.showPage()

    # ---- page 2: assembly (component side, normal view, copper shown through the board), drawn 1.75x for readability
    S = 1.75
    ox, oy = (PW - W * S) / 2, 297 - 40 - H * S
    text(PW / 2, 282, "Osadenie (pohľad zhora, strana súčiastok)", 15, True, align="c")
    text(PW / 2, 275.5, "Šedé cesty sú na spodnej strane dosky (zväčšené %.1f×, nie na tlač). Zapájkujte zo spodnej strany." % S, 9, align="c")
    fx = lambda x: ox + x * S
    fy = lambda y: oy + (H - y) * S
    c.setStrokeColorRGB(0.2, 0.2, 0.2); c.setLineWidth(0.4 * mm); c.rect(ox * mm, oy * mm, W * S * mm, H * S * mm, stroke=1, fill=0)
    c.setLineCap(1); c.setLineJoin(1)
    for t in traces:
        c.setStrokeColorRGB(0.62, 0.62, 0.62); c.setLineWidth(t["w"] * S * mm)
        p = c.beginPath(); p.moveTo(fx(t["pts"][0][0]) * mm, fy(t["pts"][0][1]) * mm)
        for x, y in t["pts"][1:]: p.lineTo(fx(x) * mm, fy(y) * mm)
        c.drawPath(p, stroke=1, fill=0)
    for pd in pads:
        c.setFillColorRGB(0.62, 0.62, 0.62); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, pd["d"] / 2 * S * mm, stroke=0, fill=1)
        c.setFillColorRGB(1, 1, 1); c.circle(fx(pd["x"]) * mm, fy(pd["y"]) * mm, 0.3 * S * mm, stroke=0, fill=1)
    for hx, hy in HOLES:
        c.setStrokeColorRGB(0.2, 0.2, 0.2); c.setLineWidth(0.25 * mm); c.circle(fx(hx) * mm, fy(hy) * mm, HOLE_D / 2 * S * mm, stroke=1, fill=0)
    blue = (0.1, 0.35, 0.7)
    c.setStrokeColorRGB(*blue); c.setLineWidth(0.4 * mm); c.setDash(3, 2)
    c.rect(fx(XL - 2.2) * mm, fy(Y(18) + 4.5) * mm, (ROW + 4.4) * S * mm, (Y(18) - Y(0) + 9.5) * S * mm, stroke=1, fill=0)
    c.setDash()
    text(fx((XL + XR) / 2), fy(Y(3)), "ESP32 DevKit", 10, True, blue, "c", bg=True)
    text(fx((XL + XR) / 2), fy(Y(3)) - 4.6, "anténa hore, USB dole", 8, False, blue, "c", bg=True)
    text(fx((XL + XR) / 2), fy(Y(0) - 2.4), "(päty zasuňte do pätíc)", 7, False, blue, "c", bg=True)
    # pin labels (inside, between the sockets)
    for (side, i), net in NETOF.items():
        nm = (LEFT if side == "L" else RIGHT)[i]
        if side == "L": text(fx(XL) + 2.6, fy(Y(i)) - 0.9, nm, 7.5, False, (0, 0, 0), "l", bg=True)
        else: text(fx(XR) - 2.6, fy(Y(i)) - 0.9, nm, 7.5, False, (0, 0, 0), "r", bg=True)
    def box(xc, yc, w, h, label=None, col=(0, 0, 0)):
        c.setStrokeColorRGB(*col); c.setLineWidth(0.4 * mm); c.rect((fx(xc) - w * S / 2) * mm, (fy(yc) - h * S / 2) * mm, w * S * mm, h * S * mm, stroke=1, fill=0)
        if label: text(fx(xc), fy(yc) + h * S / 2 + 1.6, label, 7.5, True, col, "c", bg=True)
    box(27.94, 20.32, 6.5, 2.6, "R1 220 Ω"); box(27.94, 25.40, 6.5, 2.6, "R2 220 Ω")
    for (nm, y, col) in [("zelená LED", 21.59, (0, 0.5, 0.1)), ("červená LED", 26.67, (0.8, 0, 0))]:
        c.setStrokeColorRGB(*col); c.setLineWidth(0.4 * mm); c.circle(fx(12.7) * mm, fy(y) * mm, 3.2 * S * mm, stroke=1, fill=0)
        text(fx(12.7) - 3.2 * S - 1.5, fy(y) - 0.9, nm, 8, True, col, "r", bg=True)
    for y, s_ in [(20.32, "+"), (22.86, "−"), (25.40, "+"), (27.94, "−")]: text(fx(12.7) + 3.0, fy(y) - 1.0, s_, 9, True, bg=True)
    text(fx(30.48) - 2.6, fy(34.29) - 0.9, "Bzučiak (pasívny)", 8, True, (0, 0, 0), "r", bg=True)
    text(fx(30.48) + 2.6, fy(33.02) - 0.9, "G27", 7, False, (0, 0, 0), "l", bg=True)
    text(fx(30.48) + 2.6, fy(35.56) - 0.9, "G14", 7, False, (0, 0, 0), "l", bg=True)
    c.setStrokeColorRGB(0, 0, 0); c.setLineWidth(0.4 * mm); c.circle(fx(30.48) * mm, fy(45.72) * mm, 4.6 * S * mm, stroke=1, fill=0)
    text(fx(30.48) - 4.6 * S - 1.5, fy(45.72) + 0.8, "C1 470–1000 µF", 8, True, (0, 0, 0), "r", bg=True)
    text(fx(30.48) - 4.6 * S - 1.5, fy(45.72) - 3.4, "dlhšia nôžka = +", 7, False, (0, 0, 0), "r", bg=True)
    text(fx(30.48) + 2.8, fy(43.18) - 1.0, "−", 10, True, bg=True)
    text(fx(30.48) + 2.8, fy(48.26) - 1.0, "+", 10, True, bg=True)
    box(20.32, 53.34, 10.0, 3.2, "D1 1N5819", (0, 0, 0)); c.setFillColorRGB(0, 0, 0); c.rect((fx(23.1)) * mm, (fy(53.34) - 1.6 * S) * mm, 0.9 * mm, 3.2 * S * mm, stroke=0, fill=1)
    text(fx(20.32), fy(53.34) - 3.2 * S / 2 - 6.0, "prúžok = katóda → ESP32", 7, False, (0, 0, 0), "c", bg=True)
    text(fx(5.08) + 3.0, fy(50.80) - 0.9, "J1  GND", 8, True, bg=True)
    text(fx(5.08) - 1.0, fy(53.34) - 6.2, "J1  5V IN", 8, True, bg=True)
    for (nm, y) in [("GND", 10.16), ("5V", 12.70), ("TX", 15.24)]: text(fx(94.9), fy(y) - 0.9, "RDM6300 " + nm, 8, True)
    for (nm, y) in [("GND", 25.40), ("RX", 27.94), ("TX", 30.48), ("VCC", 33.02)]: text(fx(94.9), fy(y) - 0.9, "GM65 " + nm, 8, True)
    text(fx(94.9), fy(36.4), "vodiče podľa názvu", 7, False, (0.35, 0.35, 0.35))
    text(PW / 2, oy - 8, "Súčiastky (všetko cez otvor, zapájkované zo spodnej strany):", 10, True, align="c", bg=True)
    bom = ["2× pätica 1×19 pinov 2,54 mm (na ESP32, rozstup radov %.2f mm)" % ROW, "2× rezistor 220 Ω (R1, R2) + LED 5 mm zelená a červená",
           "1× pasívny bzučiak, 1× kondenzátor 470–1000 µF/10 V (polarita!), 1× dióda 1N5819 (alebo iná Schottky)",
           "Lišty 2,54 mm: 1×4 (GM65), 1×3 (RDM6300), 1×2 (J1 napájanie), 1×2 (bzučiak, alebo ho zapájkujte priamo)",
           "J1: 5 V zo zdroja. Ak napájate cez USB ESP32, J1 nepripájajte. Dióda D1 bráni spätnému prúdu medzi dvoma zdrojmi.",
           "Ak diódu nechcete, nahraďte ju drôtovou prepojkou, no dva zdroje súčasne potom nepripájajte."]
    for i, l in enumerate(bom): text(PW / 2, oy - 15 - 5.2 * i, l, 8.3, align="c", bg=True)
    c.showPage()

    # ---- page 3: notes
    y = 282
    def wrap(line, width_mm=166.0, size=8.8):
        words, cur, out = line.split(" "), "", []
        for w in words:
            t = (cur + " " + w).strip() if cur else w
            if pdfmetrics.stringWidth(t, "DV", size) / mm <= width_mm: cur = t
            else: out.append(cur); cur = "   " + w
        out.append(cur)
        return out
    def para(title, lines):
        nonlocal y
        text(20, y, title, 11, True); y -= 6
        for l in lines:
            for part in wrap(l): text(22, y, part, 8.8); y -= 4.8
        y -= 3
    para("Zapojenie pinov ESP32 (pohľad zhora, anténa hore)", [
        "Ľavý rad zhora: 3V3, EN, SVP, SVN, P34, P35, P32, P33, P25, P26, P27, P14, P12, GND, P13, SD2, SD3, CMD, 5V",
        "Pravý rad zhora: GND, P23, P22, TX, RX, P21, GND, P19, P18, P5, P17, P16, P4, P0, P2, P15, SD1, SD0, CLK",
        "Používané piny: P25 zelená LED, P26 červená LED, P27 a P14 bzučiak, 5V a GND napájanie,",
        "P17 → RX čítačky GM65, P16 ← TX čítačky GM65, P21 ← TX čítačky RDM6300 (pravý rad).",
        "Pred leptaním porovnajte popisy na svojej doske s týmto zoznamom (doska ESP32 môže mať iné poradie)."])
    para("Nastavenie firmvéru pre túto dosku", [
        "V bodyguard_reader.ino nastavte BOARD_PCB na 1: RDM6300 číta z GPIO21 a bzučiak je medzi GPIO27 a GPIO14.",
        "Vo variante na nepájivom poli (BOARD_PCB 0) ostáva GPIO32 pre RDM6300 a GPIO33 pre bzučiak."])
    para("Rozstup radov pätíc ESP32", [
        "Zmerajte vzdialenosť medzi stredmi radov pinov na svojej doske (zvyčajne 25,4 mm, niektoré dosky 22,9 mm).",
        "Ak sa líši, napíšte mi hodnotu a doska sa prepočíta. Zmena sa robí parametrom ROW_SPACING v skripte."])
    para("Prenos tonera žehličkou (stručne)", [
        "1. Vytlačte stranu 1 laserovo na lesklý fotopapier alebo stranu z lesklého časopisu, bez šetrenia tonera, v mierke 100 %.",
        "2. Medenú dosku očistite jemným brúsnym papierom a odmastite acetónom. Nedotýkajte sa medi prstami.",
        "3. Papier položte tonerom na med, zafixujte páskou. Žehlite pri maximálnej teplote bez pary 3 až 5 minút, silno pritláčajte rohmi žehličky, potom ešte pár minút celou plochou.",
        "4. Nechajte vychladnúť a ponorte do vody, papier opatrne zrolujte preč. Chyby prekreslite lakom na nechty alebo permanentkou.",
        "5. Leptajte (chlorid železitý alebo persíran sodný), opláchnite, toner zmyte acetónom, navŕtajte otvory.",
        "Otvory: päty ESP32 a lišty 1,0 mm, rezistory, LED, dióda, kondenzátor, bzučiak 1,0 mm, montážne otvory 3,2 mm.",
        "Leptanie a chemikálie robte vo vetranom priestore a v rukaviciach a okuliaroch."])
    para("Návrh a kontrola", [
        "Šírka ciest 1,0 mm (signály) a 1,5 mm (napájanie), medzera medzi meďou aspoň 0,6 mm, pad 1,9 až 2,2 mm.",
        "Skript make_pcb.py skontroloval medzery a skraty v presnej geometrii. Doska sa nevyrobila, výtlačok nebol overený na reálnom spoji.",
        "GND piny ESP32 sú vnútri dosky spojené, preto sú vľavo a vpravo samostatné GND cesty."])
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
