"""Builds the six kart bodies. Usage: blender -b -P karts.py -- <out dir> [id ...]"""
import math, os, random, sys
import numpy as np
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from gear import *

args = sys.argv[sys.argv.index('--') + 1:]
OUT, ONLY = args[0], args[1:]
R = Matrix.Rotation
lerp = lambda a, b, t: a + (b - a) * t

def curve(table, z):
    """Piecewise linear lookup of (z, value) pairs."""
    if z <= table[0][0]: return table[0][1]
    for (a, va), (b, vb) in zip(table, table[1:]):
        if z <= b: return lerp(va, vb, (z - a) / (b - a))
    return table[-1][1]

def seat(m, lod, pad=BLACKLEATHER, back=POWDER):
    """Pan and low backrest: it has to stay under the driver's back when they lie into a tuck."""
    b = .02 if lod == 0 else 0
    m.box((.34, .035, .3), (0, -.268, -.4), pad, bevel=b, cell=1)
    rot = R(-.5, 3, 'X')
    m.box((.36, .26, .02), (0, -.155, -.595), back, rot=rot, bevel=.008 if lod == 0 else 0, cell=1)
    if lod == 2: return
    for k in (-1, 0, 1):
        m.box((.1, .22, .035), V((k * .108, -.152, -.578)), pad, rot=rot, bevel=.014 if lod == 0 else 0, cell=1)
    for sx in (-1, 1):
        m.tube([(sx * .17, -.265, -.55), (sx * .18, -.04, -.665)], .014, back, sides=8 if lod == 0 else 5)
        if lod == 0: m.bolt((sx * .15, -.07, -.66), (0, .48, -.88), .009)
    m.tube([(-.18, -.04, -.665), (.18, -.04, -.665)], .016, pad, sides=8 if lod == 0 else 5)

def screws(m, pts, n, layer=BRASS):
    for p in pts: m.bolt(p, n, .0062, layer=layer, washer=True)

# ======================================================================= bare tube frame
def wireframe(m, pm, lod):
    s = (12, 6, 4)[lod]
    tube = lambda pts, r=.022, **kw: m.tube(pts, r, PAINT, 1, sides=s, bend=.09, bend_steps=(5, 2, 1)[lod], **kw)
    weld = lambda at, axis, r=.022: m.weld(at, axis, r) if lod == 0 else None
    for sx in (-1, 1):
        tube([(sx * .1, -.17, 1.12), (sx * .23, -.265, .9), (sx * .25, -.275, -.6), (sx * .22, -.23, -.98), (sx * .16, -.04, -1.1)], .024)
        tube([(sx * .25, -.275, .42), (sx * .34, -.11, .3), (sx * .34, -.1, -.45), (sx * .25, -.275, -.6)], .02)
        tube([(sx * .24, -.27, .62), (sx * .2, -.03, .52), (sx * .12, -.02, .2)], .018)
        tube([(sx * .25, -.27, -.66), (sx * .24, -.02, -.72), (sx * .16, .0, -.95), (sx * .16, -.05, -1.1)], .02)
        tube([(sx * .34, -.1, -.1), (sx * .25, -.275, -.1)], .016)
        for z, y in ((.42, -.262), (-.6, -.262), (-.1, -.255)): weld((sx * .25, y, z), (sx * .45, 1, 0), .02)
        for z in (.62, -.66): weld((sx * .243, -.245, z), (0, 1, 0), .019)
    for pts in ([(-.1, -.17, 1.12), (.1, -.17, 1.12)], [(-.23, -.265, .9), (.23, -.265, .9)], [(-.25, -.275, .1), (.25, -.275, .1)], [(-.25, -.275, -.55), (.25, -.275, -.55)],
                [(-.12, -.02, .2), (.12, -.02, .2)], [(-.16, -.05, -1.1), (.16, -.05, -1.1)], [(-.24, -.02, -.72), (.24, -.02, -.72)]):
        tube(pts, .019)
        for p, q in ((pts[0], pts[1]), (pts[1], pts[0])): weld(V(p).lerp(V(q), .03 / (V(q) - V(p)).length), V(q) - V(p), .019)
    # chequer plate floor
    m.box((.46, .008, 1.22), (0, -.284, .09), ALU, bevel=.002 if lod == 0 else 0, cell=.2)
    if lod == 0:
        for i in range(17):
            for j in range(6):
                m.box((.038, .004, .009), (-.17 + j * .068, -.278, -.46 + i * .068), ALU, rot=R(.7 if (i + j) % 2 else -.7, 3, 'Y'), bevel=.0015, seg=1, cell=1)
    for sx in (-1, 1):
        for z, w in ((.42, .1), (-.45, .1), (.9, .07)):   # gussets
            if lod < 2:
                m.prism([(0, 0), (w, 0), (0, w)], .006, STEEL, bevel=.0015 if lod == 0 else 0, to=lambda u, v, t, sx=sx, z=z: (sx * .25 + t, -.265 + v, z - u))
                if lod == 0: m.bolt((sx * .254, -.245, z - .025), (sx, 0, 0), .007)
    # nose panel and lamp
    m.prism([(-.17, 0), (.17, 0), (.1, .21), (-.1, .21)], .008, PAINT, 1, bevel=.003 if lod == 0 else 0, to=lambda u, v, w: (u, -.2 + v * .8, 1.02 - v * .55 + w))
    lamps = [lamp(m, (0, -.215, 1.11), lod)]
    seat(m, lod)
    plate(pm, m, (0, -.108, .962), (0, .57, .82), (0, 1, 0), .14, .14, 'number', lod)
    for sx in (-1, 1):
        m.box((.008, .1, .36), (sx * .362, -.115, -.1), PAINT, 1, bevel=.002 if lod == 0 else 0, cell=1)
        plate(pm, m, (sx * .37, -.115, -.1), (sx, 0, 0), (0, 1, 0), .28, .08, 'name', lod)
    m.box((.3, .19, .008), (0, -.135, -1.115), PAINT, 1, bevel=.002 if lod == 0 else 0, cell=1)
    plate(pm, m, (0, -.13, -1.125), (0, 0, -1), (0, 1, 0), .15, .15, 'number', lod)
    gear(m, lod, POWDER, BRASS, BLACKLEATHER)
    return dict(bags=racks(m, lod, ALU, (0, .018, -.93)), lamps=lamps, wheels='wire')

# ======================================================================= wooden soapbox
def orchard(m, pm, lod):
    s = (10, 6, 4)[lod]
    b = .006 if lod == 0 else 0
    rnd = random.Random(5)
    for k in range(4):     # floor boards
        m.box((.155, .026, 1.98), (-.24 + k * .16, -.291 + rnd.uniform(-.001, .001), -.03), PLY if k % 2 else HARDWOOD, bevel=b, cell=.25)
    for sx in (-1, 1):
        for k, (y, z0, z1, mat) in enumerate(((-.222, -1.02, .62, (PLY, 0)), (-.112, -1.02, .24, (PAINT, 1)))):
            if lod == 2 and k == 0: y, mat = -.17, (PLY, 0)
            shape = lambda x, yy, z, k=k, d=z1 - z0: (x, yy - (.06 * max(0, (z / d - .25) * 2) ** 2 if k else 0), z)
            m.box((.022, .105, z1 - z0), (sx * .322, y, (z0 + z1) / 2), mat[0], mat[1], bevel=b, cell=.16, shape=shape)
            if lod == 0:
                screws(m, [(sx * .334, y + dy, z) for z in (z0 + .045, z0 + .42, z1 - .32, z1 - .05) for dy in (-.03, .025)], (sx, 0, 0))
        m.box((.045, .2, .05), (sx * .298, -.17, -.96), HARDWOOD, bevel=b, cell=1)
        m.box((.04, .042, 1.3), (sx * .322, -.043, -.37), HARDWOOD, bevel=.012 if lod == 0 else 0, cell=.3)
    # bonnet: bent plywood, painted
    top = [(.14, -.005), (.42, .032), (.75, -.02), (1.0, -.1), (1.11, -.155)]
    half = [(.14, .3), (.45, .285), (.75, .245), (1.11, .19)]
    zs = [.14, .26, .38, .5, .62, .74, .86, .98, 1.11] if lod < 2 else [.14, .5, .8, 1.11]
    na = (16, 8, 4)[lod]
    def arch(z, inset=0):
        w, h = curve(half, z) - inset, curve(top, z) - inset
        base = -.2
        return [V((-w * math.cos(math.pi * k / na) if 0 < k < na else (-w if k == 0 else w), base + (h - base) * math.sin(math.pi * k / na) ** .55, z)) for k in range(na + 1)]
    stripe = lambda i, k: (PAINT, 2) if na // 2 - 2 <= k < na // 2 + 2 and lod < 2 else (PAINT, 1)
    m.loft([arch(z) for z in zs], PAINT, 1, mat=stripe, closed=False, flip=True)
    if lod == 0:
        m.loft([arch(z, .014) for z in zs], PLY, closed=False, mat=lambda i, k: (PLY, 0))
        for z in (zs[0], zs[-1]):
            m.loft([arch(z), arch(z, .014)], PLY, closed=False, flip=z == zs[-1])
        m.tube(arch(.14, .004), .011, HARDWOOD, sides=8, bend=0)
    for sx in (-1, 1):
        for z in (.2, .46, .72, .98):
            if lod == 0: screws(m, [(sx * (curve(half, z) + .002), -.188, z)], (sx, 0, 0))
        m.box((.025, .085, .84), (sx * .262, -.235, .72), HARDWOOD, bevel=b, cell=.2, shape=lambda x, y, z, sx=sx: (x - sx * z * .11, y, z))
    m.box((.37, .15, .09), (0, -.225, 1.12), HARDWOOD, bevel=.035 if lod == 0 else 0, cell=.12, shape=lambda x, y, z: (x * (1 - max(z, 0) * 2.5), y, z))
    if lod < 2:
        for z in (.33, .83):    # leather straps with brass buckles over the bonnet
            def band(dz, lift, z=z):
                return [p + V((p.x * .02, lift, 0)) + V((math.copysign(lift, p.x) if abs(p.x) > .15 else 0, 0, dz)) for p in arch(z)]
            m.loft([band(-.026, .002), band(-.022, .009), band(.022, .009), band(.026, .002)], LEATHER, closed=False, flip=True)
            for sx in (-1, 1):
                at = V((sx * (curve(half, z) + .012), -.13, z))
                m.box((.012, .06, .062), at, BRASS, bevel=.004 if lod == 0 else 0, cell=1)
                if lod == 0:
                    m.box((.016, .03, .034), at + V((sx * .002, 0, 0)), LEATHER, bevel=.003, cell=1)
                    screws(m, [at + V((sx * .006, -.048, 0))], (sx, 0, 0))
        # rope on the nose
        m.tube([(-.1, -.235, 1.17), (-.05, -.29, 1.19), (.05, -.29, 1.19), (.1, -.235, 1.17)], .012, BURLAP, sides=s, bend=.05)
    # tail box
    back = [(-1.08, -.02), (-.98, .015), (-.82, .012), (-.68, -.055)]
    m.prism([(-1.08, -.27), (-.68, -.27), (-.68, -.055), (-.82, .012), (-.98, .015), (-1.08, -.02)], .6, PAINT, 1, bevel=.014 if lod == 0 else 0, seg=2, to=lambda u, v, w: (w, v, u))
    for sx in (-1, 1):
        if lod < 2:
            m.tube([(sx * .29, curve(back, z) + .006, z) for z in (-1.08, -.98, -.82, -.69)], .012, HARDWOOD, sides=s, bend=.03)
        if lod == 0:
            screws(m, [(sx * .25, curve(back, z) + .006, z) for z in (-1.04, -.9, -.76)], (0, 1, 0))
    seat(m, lod, LEATHER, HARDWOOD)
    lamps = [lamp(m, (0, -.075, 1.075), lod, .062, BRASS)]
    m.tube([(0, -.075, 1.0), (0, -.14, 1.04)], .014, BRASS, sides=s)
    plate(pm, m, (0, -.012, .875), (0, .94, .34), (0, .34, -.94), .16, .16, 'number', lod) if lod < 2 else None
    for sx in (-1, 1):
        plate(pm, m, (sx * .34, -.11, -.4), (sx, 0, 0), (0, 1, 0), .3, .085, 'name', lod)
    plate(pm, m, (0, -.14, -1.09), (0, 0, -1), (0, 1, 0), .18, .18, 'number', lod)
    gear(m, lod, POWDER, STEEL, HARDWOOD, BRASS)
    return dict(bags=racks(m, lod, HARDWOOD, (0, .03, -.9)), lamps=lamps, wheels='brass')

# ======================================================================= aluminium streamliner
def comet(m, pm, lod):
    s = (10, 6, 4)[lod]
    top = [(-1.16, -.15), (-1.04, -.055), (-.9, .0), (-.76, -.005), (-.66, -.03), (.1, -.025), (.22, .04), (.45, .035), (.75, -.02), (1.0, -.085), (1.12, -.15), (1.17, -.18)]
    half = [(-1.16, .045), (-1.0, .17), (-.75, .275), (-.45, .33), (.1, .33), (.5, .3), (.8, .25), (1.05, .15), (1.17, .05)]
    bottom = [(-1.16, -.19), (-.95, -.285), (-.6, -.305), (.6, -.305), (.95, -.27), (1.17, -.2)]
    zs = [-1.16, -1.1, -1.0, -.9, -.8, -.7, -.64, -.5, -.35, -.2, -.05, .1, .16, .25, .36, .48, .6, .72, .82, .92, 1.0, 1.08, 1.13, 1.17]
    if lod == 1: zs = [-1.16, -1.0, -.84, -.66, -.4, -.1, .1, .25, .5, .75, .92, 1.08, 1.17]
    if lod == 2: zs = [-1.16, -.9, -.66, .1, .45, .9, 1.17]
    n = (40, 20, 12)[lod]
    def ring(z, inset=0.0):
        w, hi, lo = curve(half, z) - inset, curve(top, z) - inset, curve(bottom, z) + inset
        mid, hh = (hi + lo) / 2, (hi - lo) / 2
        out = []
        for k in range(n):
            a = 2 * math.pi * k / n - math.pi / 2                       # k = 0 is the belly
            c, sn = math.cos(a), math.sin(a)
            out.append(V((math.copysign(abs(c) ** .72, c) * w, mid + math.copysign(abs(sn) ** .72, sn) * hh, z)))
        return out
    def mat(i, k):
        z = (zs[i] + zs[i + 1]) / 2
        up = math.sin(2 * math.pi * (k + .5) / n - math.pi / 2)
        side = abs(math.cos(2 * math.pi * (k + .5) / n - math.pi / 2))
        if -.66 < z < .12 and up > .5: return None                      # cockpit
        if z > .92: return (PAINT, 1)
        if z > .82: return (PAINT, 2)
        if .0 < up < .42 and side > .8 and z > -1.05: return (PAINT, 1)
        if up > .93 and (z > .12 or z < -.66): return (PAINT, 1)
        return (ALU, 0)
    m.loft([ring(z) for z in zs], ALU, mat=mat, cap=(True, True))
    if lod == 0:
        inner = [ring(z, .012) for z in zs]
        m.loft(inner, POWDER, flip=True, mat=lambda i, k: None if mat(i, k) is None or abs((zs[i] + zs[i + 1]) / 2 + .27) > .55 else (POWDER, 0))
    # leather roll round the cockpit opening
    edge = {}
    for sx in (1, -1):
        pts = []
        for z in zs:
            if not -.67 <= z <= .13: continue
            r = ring(z)
            open_k = [k for k in range(n) if math.sin(2 * math.pi * k / n - math.pi / 2) > .5 and math.copysign(1, r[k].x) == sx]
            pts.append(min((r[k] for k in open_k), key=lambda p: p.y) if open_k else r[0])
        edge[sx] = pts
    if lod < 2:
        loop = edge[1] + edge[-1][::-1]
        m.tube(loop, .022, LEATHER, sides=s, closed=True, bend=.05, bend_steps=2, caps=False)
    else:
        for sx in (1, -1): m.tube(edge[sx], .02, LEATHER, sides=4, bend=0)
    if lod == 0:
        for z in (-1.02, -.7, .15, .8, .945, 1.06):       # seam rivets
            r = ring(z); c = V((0, (curve(top, z) + curve(bottom, z)) / 2, z))
            per = sum((r[(k + 1) % n] - r[k]).length for k in range(n))
            step, acc = .064, 0
            for k in range(n):
                a, bb = r[k], r[(k + 1) % n]
                L = (bb - a).length
                while acc < L:
                    p = a.lerp(bb, acc / L)
                    if p.y > -.29: m.rivet(p, (p - c).normalized())
                    acc += step
                acc -= L
        for k in (n // 4 - 3, n // 4, n - n // 4 + 3, n - n // 4, n // 2 - 4, n // 2 + 4):     # longitudinal rows
            z = -1.0
            while z < 1.05:
                if not (-.66 < z < .12 and k in (n // 2 - 4, n // 2 + 4)):
                    p = ring(z)[k]; m.rivet(p, (p - V((0, -.14, z))).normalized())
                z += .072
        for i in range(7):      # louvres on the bonnet
            for sx in (-1, 1):
                z = .3 + i * .055
                m.box((.085, .007, .016), (sx * .13, curve(top, z) - .001, z), ALU, rot=R(-sx * .28, 3, 'Z') @ R(.45, 3, 'X'), bevel=.003, cell=1)
    # tail fin
    m.prism([(-1.15, -.1), (-1.2, .2), (-1.12, .215), (-.8, -.02), (-.95, -.05)], .022, PAINT, 1, bevel=.008 if lod == 0 else 0, seg=2, to=lambda u, v, w: (w, v, u))
    if lod == 0:
        for k in range(7):
            m.rivet((.013, -.055 + k * .033, -1.14 - k * .007), (1, 0, 0)); m.rivet((-.013, -.055 + k * .033, -1.14 - k * .007), (-1, 0, 0))
        for sx in (-1, 1):     # exhaust-style side pipes for looks
            m.tube([(sx * .31, -.24, .45), (sx * .345, -.25, .3), (sx * .345, -.25, -.5)], .026, ALU, sides=12, bend=.08)
    seat(m, lod, LEATHER, ALU)
    lamps = [lamp(m, (0, -.168, 1.19), lod, .05)]
    plate(pm, m, (0, .046, .42), (0, 1, .02), (0, 0, -1), .17, .17, 'number', lod)
    for sx in (-1, 1):
        plate(pm, m, (sx * .333, -.145, -.28), (sx, 0, 0), (0, 1, 0), .3, .085, 'name', lod)
        plate(pm, m, (sx * .2, -.085, -.93), (sx * .8, .32, -.5), (0, 1, 0), .12, .12, 'number', lod)
    gear(m, lod, ALU, POWDER, LEATHER)
    return dict(bags=racks(m, lod, ALU, (0, .012, -.82)), lamps=lamps, wheels='disc')

# ======================================================================= carbon gravity bike-car
def kestrel(m, pm, lod):
    s = (10, 6, 4)[lod]
    half = [(-1.02, .12), (-.75, .24), (-.45, .3), (.2, .3), (.55, .27), (.85, .2), (1.08, .11), (1.19, .02)]
    bottom = [(-1.02, -.2), (-.8, -.3), (.8, -.3), (1.0, -.27), (1.19, -.19)]
    belt = [(-1.02, -.14), (-.8, -.15), (.1, -.16), (.6, -.14), (1.19, -.175)]
    top = [(.1, .045), (.28, .065), (.5, .035), (.75, -.035), (1.0, -.11), (1.19, -.17)]
    zs = [-1.02, -.9, -.75, -.6, -.4, -.2, 0, .2, .4, .55, .7, .85, .97, 1.08, 1.19] if lod < 2 else [-1.02, -.6, .1, .7, 1.19]
    n = (14, 8, 4)[lod]
    def tub(z, inset=0):      # open-topped lower shell
        w, lo, hi = curve(half, z) - inset, curve(bottom, z) + inset, curve(belt, z)
        out = []
        for k in range(n * 2 + 1):
            a = math.pi * (k / (n * 2)) - math.pi / 2
            c, sn = math.cos(a), math.sin(a)
            out.append(V((math.copysign(abs(sn) ** .6, sn) * w, hi - (hi - lo) * abs(c) ** .45, z)))
        return out
    m.loft([tub(z) for z in zs], CARBON, closed=False)
    if lod == 0:
        m.loft([tub(z, .012) for z in zs], CARBON, closed=False, mat=lambda i, k: (POWDER, 0))
    m.loft([tub(-1.02), [V((0, -.17, -1.02))] * (n * 2 + 1)], CARBON, closed=False, flip=True)
    fz = [.1, .2, .3, .42, .54, .66, .78, .9, 1.02, 1.11, 1.19] if lod < 2 else [.1, .4, .8, 1.19]
    def nose(z, inset=0):
        w, lo, hi = curve(half, z) - inset, curve(belt, z) - .004, curve(top, z) - inset
        return [V((-math.cos(math.pi * k / (n * 2)) * w, lo + (hi - lo) * math.sin(math.pi * k / (n * 2)) ** .7, z)) for k in range(n * 2 + 1)]
    def paint(i, k):
        d = abs(k + .5 - n) / n
        if d < .16 and lod < 2: return (PAINT, 2)
        if d < .24 and lod == 0: return (CARBON, 0)
        return (PAINT, 1)
    m.loft([nose(z) for z in fz], PAINT, 1, mat=paint, closed=False, flip=True)
    if lod == 0:
        m.loft([nose(z, .01) for z in fz], CARBON, closed=False)
        m.loft([nose(.1), nose(.1, .01)], CARBON, closed=False)
        m.tube(nose(.1, .002), .0085, RUBBER, sides=8, bend=0)
    if lod < 2:    # smoked windscreen
        lower = [p + V((0, .002, .03)) for p in nose(.1)][n // 2:n * 2 - n // 2 + 1]
        upper = [V((p.x * .84, p.y + .075 * max(0, 1 - (p.x / .26) ** 2) + .008, p.z - .075)) for p in lower]
        mid = [(a + b) / 2 + V((0, .006, .012)) for a, b in zip(lower, upper)]
        for back in (False, True):
            m.loft([lower, mid, upper], VISOR, closed=False, flip=back)
        m.tube(upper, .007, CARBON, sides=s, bend=0)
    for sx in (-1, 1):
        if lod < 2:
            m.tube([(sx * curve(half, z), curve(belt, z) + .006, z) for z in (-1.02, -.75, -.45, .1)], .019, CARBON, sides=s, bend=.1)
        m.box((.07, .055, .72), (sx * .33, -.262, -.05), PAINT, 1, bevel=.024 if lod == 0 else 0, seg=3, cell=.2)
        if lod == 0:
            for z in (-.9, -.55, .0, .45, .8):
                m.bolt((sx * (curve(half, z) * .985), curve(belt, z) - .035, z), (sx, 0, 0), .0065, layer=ALU)
    # tail cone below the driver's shoulders
    tz = [-1.18, -1.1, -1.0, -.88, -.76, -.68]
    tw = [(-1.18, .012), (-1.0, .15), (-.68, .23)]; th = [(-1.18, -.05), (-1.0, .012), (-.86, .025), (-.68, -.06)]
    def tail(z):
        w, hi = curve(tw, z), curve(th, z)
        return [V((-math.cos(math.pi * k / (n * 2)) * w, -.16 + (hi + .16) * math.sin(math.pi * k / (n * 2)) ** .6, z)) for k in range(n * 2 + 1)]
    zs2 = tz if lod < 2 else [-1.18, -1.0, -.68]
    m.loft([tail(z) for z in zs2], PAINT, 1, mat=lambda i, k: (PAINT, 2) if abs(k + .5 - n) / n < .16 and lod < 2 else (PAINT, 1), closed=False, flip=True)
    m.loft([tail(-.68), [V((0, -.16, -.68))] * (n * 2 + 1)], CARBON, closed=False, flip=True)
    seat(m, lod, BLACKLEATHER, CARBON)
    lamps = []
    for sx in (-1, 1):
        lamps.append(lamp(m, (sx * .085, -.19, 1.075), lod, .031, CARBON))
    plate(pm, m, (0, .05, .42), (0, .99, .13), (0, .13, -.99), .15, .15, 'number', lod)
    for sx in (-1, 1):
        plate(pm, m, (sx * .308, -.2, -.22), (sx, 0, 0), (0, 1, 0), .3, .075, 'name', lod)
        plate(pm, m, (sx * .14, -.065, -.985), (sx * .65, .55, -.5), (0, 1, 0), .11, .11, 'number', lod)
    gear(m, lod, CARBON, PAINT, BLACKLEATHER, CARBON)
    return dict(bags=racks(m, lod, CARBON, (0, .033, -.86)), lamps=lamps, wheels='carbon')

# ======================================================================= welded quarry tub
def bead(m, a, b, lod):
    if lod: return
    a, b = V(a), V(b); n = max(2, int((b - a).length / .032))
    rnd = random.Random(int(abs(a.x * 977 + a.z * 131 + b.y * 53) * 1000))
    pts = [a.lerp(b, i / n) + V((rnd.uniform(-.0018, .0018), rnd.uniform(-.0018, .0018), rnd.uniform(-.0018, .0018))) for i in range(n + 1)]
    m.tube(pts, lambda t: .0062 * (.75 + .5 * abs(math.sin(t * n * 1.9))), RUST, sides=5, bend_steps=0)

def orehound(m, pm, lod):
    s = (10, 6, 4)[lod]
    b = .004 if lod == 0 else 0
    def stud(p, n):
        if lod == 0: m.rivet(p, n, .012, RUST)
    m.box((.6, .022, 1.98), (0, -.29, -.02), RUST, bevel=b, cell=.22)
    for sx in (-1, 1):
        x = lambda v: sx * (.29 + (v + .29) * .2)          # walls flare outwards
        wall = [(-1.06, -.29), (.5, -.29), (.62, -.07), (-1.02, -.035)]
        m.prism(wall, .016, RUST, bevel=b, to=lambda u, v, w, sx=sx: (x(v) + sx * w, v, u))
        m.prism([(.5, -.29), (1.05, -.27), (1.02, -.17), (.62, -.07)], .014, RUST, bevel=b, to=lambda u, v, w, sx=sx: (x(v) - sx * max(0, u - .55) * .2 + sx * w, v, u))
        rim = [(x(-.035) + sx * .006, -.032, -1.03), (x(-.07) + sx * .006, -.066, .62), (x(-.17) - sx * .09, -.165, 1.03)]
        m.tube(rim, .02, STEEL, sides=s, bend=.04)
        m.tube([(x(-.29) + sx * .01, -.285, -1.07), (x(-.29) + sx * .01, -.285, .52), (sx * .2, -.27, 1.08)], .017, RUST, sides=s, bend=.05)
        for z in (-1.02, -.55, .1, .54):
            m.box((.014, .25, .05), (x(-.17) + sx * .016, -.17, z), STEEL, rot=R(-sx * .197, 3, 'Z'), bevel=b, cell=1)
            for y in (-.26, -.19, -.11, -.06): stud((x(y) + sx * .025, y, z), (sx, -.2 * sx, 0))
        # painted patches bolted over the holes
        def patch(z, y, w, h, tilt, sx=sx):
            if lod == 2: w, h = w * 1.05, h
            m.box((.012, h, w), (x(y) + sx * .015, y, z), PAINT, 1, rot=R(-sx * .197, 3, 'Z') @ R(tilt, 3, 'X'), bevel=b, cell=.18)
            for dz in (-w / 2 + .025, w / 2 - .025):
                for dy in (-h / 2 + .022, h / 2 - .022): stud((x(y + dy) + sx * .022, y + dy, z + dz), (sx, -.2 * sx, 0))
        patch(-.79, -.15, .38, .17, sx * .03)
        patch(.33, -.17, .34, .15, -sx * .05)
        patch(-.25, -.14, .46, .12, 0)
        bead(m, (x(-.285) + sx * .012, -.285, -1.0), (x(-.285) + sx * .012, -.285, .48), lod)
        bead(m, (x(-.28) + sx * .01, -.28, -1.06), (x(-.04) + sx * .01, -.04, -1.025), lod)
        plate(pm, m, (x(-.138) + sx * .027, -.138, -.25), (sx, -.2, 0), (0, 1, 0), .3, .085, 'name', lod)
    # tail gate, rear deck and nose
    m.prism([(-.29, -.29), (.29, -.29), (.34, -.035), (-.34, -.035)], .018, RUST, bevel=b, to=lambda u, v, w: (u, v, -1.055 - (v + .29) * -.14 + w))
    m.box((.68, .018, .3), (0, -.04, -.9), RUST, bevel=b, cell=.14)
    m.tube([(-.34, -.03, -1.05), (.34, -.03, -1.05)], .022, STEEL, sides=s)
    for k in range(5): stud((-.26 + k * .13, -.031, -.77), (0, 1, 0))
    m.prism([(-.19, -.29), (.19, -.29), (.19, -.15), (-.19, -.15)], .02, RUST, bevel=b, to=lambda u, v, w: (u, v, 1.06 + w))
    bonnet = [(.3, .002), (.62, -.018), (1.04, -.14)]
    for (za, ya), (zb, yb) in zip(bonnet, bonnet[1:]):
        L = math.hypot(zb - za, yb - ya)
        half = lambda z: curve([(.3, .29), (.62, .28), (1.04, .2)], z)
        m.prism([(-half(za), za), (half(za), za), (half(zb), zb), (-half(zb), zb)], .016, PAINT, 1, bevel=b,
                to=lambda u, v, w, za=za, zb=zb, ya=ya, yb=yb: (u, lerp(ya, yb, (v - za) / (zb - za)) + w, v))
        if lod == 0:
            for sx in (-1, 1):
                for t in (.1, .5, .9): stud((sx * (half(lerp(za, zb, t)) - .025), lerp(ya, yb, t) + .009, lerp(za, zb, t)), (0, 1, .1))
    bead(m, (-.27, -.01, .622), (.27, -.01, .622), lod)
    m.tube([(-.3, -.2, 1.02), (-.26, -.215, 1.15), (.26, -.215, 1.15), (.3, -.2, 1.02)], .03, STEEL, sides=s, bend=.07)
    if lod < 2:     # chain slung across the nose
        links = 22 if lod == 0 else 12
        for i in range(links):
            t = i / (links - 1)
            at = V((-.25 + .5 * t, -.215 - math.sin(math.pi * t) * .06 - .02, 1.185))
            a = math.atan(-math.cos(math.pi * t) * .06 * math.pi / .5)
            u = R(a, 3, 'Z') @ V((1, 0, 0)); v = V((0, 0, 1)) if i % 2 else R(a, 3, 'Z') @ V((0, 1, 0))
            k = 8 if lod == 0 else 5
            m.tube([at + u * math.cos(2 * math.pi * j / k) * .017 + v * math.sin(2 * math.pi * j / k) * .01 for j in range(k)], .0036, RUST, sides=4 if lod == 0 else 3, closed=True, bend_steps=0, caps=False)
    seat(m, lod, LEATHER, RUST)
    lamps = []
    for sx in (-1, 1):     # lanterns on posts
        m.tube([(sx * .25, -.14, .93), (sx * .28, -.02, .95)], .012, STEEL, sides=s)
        lamps.append(lamp(m, (sx * .28, .0, .99), lod, .046, RUST))
        if lod == 0:
            for dx, dy in ((-1, 0), (1, 0), (0, 1)):
                m.tube([(sx * .28 + dx * .052, dy * .052, .915), (sx * .28 + dx * .052, dy * .052, 1.0)], .004, STEEL, sides=5)
    plate(pm, m, (0, -.042, .84), (0, .97, .25), (0, .25, -.97), .17, .17, 'number', lod)
    plate(pm, m, (0, -.15, -1.092), (0, 0, -1), (0, 1, 0), .18, .18, 'number', lod)
    gear(m, lod, STEEL, RUST, LEATHER, STEEL)
    return dict(bags=racks(m, lod, RUST, (0, -.03, -.9)), lamps=lamps, wheels='steel')

# ======================================================================= moulded plastic tub with handlebars
def skytub(m, pm, lod):
    # along the kart: half width, height of the rim, height of the tray inside (level with the rim: closed over)
    HALF = [(-1.09, .3), (-1.05, .38), (-.98, .43), (-.72, .435), (-.55, .4), (-.36, .345), (0, .325), (.4, .335), (.62, .345), (.8, .33), (.95, .29), (1.05, .225), (1.1, .15)]
    RIM = [(-1.09, -.03), (-1.05, .035), (-.98, .06), (-.72, .06), (-.55, .03), (-.36, -.045), (0, -.06), (.3, -.045), (.55, .02), (.7, .055), (.85, .05), (.98, .005), (1.05, -.05), (1.1, -.11)]
    TRAY = [(-1.09, .3), (-.71, .3), (-.655, -.05), (-.62, -.262), (.53, -.262), (.6, -.12), (.66, .3), (1.1, .3)]
    def smooth(table, z, w=.045): return sum(curve(table, z + w * k) for k in (-1, -.5, 0, .5, 1)) / 5
    def ring(z):
        W, top = smooth(HALF, z), smooth(RIM, z)
        tray = min(curve(TRAY, z), top + .004); low = -.3 + max(0, z - .75) * .2 + max(0, -z - .8) * .2
        half = [(W * .72, low), (W * .9, low + .02), (W - .008, low + .07), (W, lerp(low, top, .55)), (W + .006, top - .045), (W + .016, top - .03), (W + .018, top - .012), (W + .008, top), (W - .012, top + .005),
                (W - .032, top), (W - .042, top - .016), (W - .05, top - .05), (W - .062, tray + .05), (W - .078, tray + .016), (W - .105, tray), (W * .3, tray)]
        if lod == 2: half = [half[k] for k in (0, 2, 6, 8, 10, 13, 15)]
        elif lod == 1: half = [half[k] for k in (0, 1, 3, 5, 7, 9, 11, 13, 14, 15)]
        half = [(x, max(y, tray) if k > len(half) // 2 else y) for k, (x, y) in enumerate(half)]
        return [V((x, y, z)) for x, y in half] + [V((-x, y, z)) for x, y in reversed(half)]
    n = (64, 24, 12)[lod]
    m.loft([ring(-1.09 + 2.19 * i / n) for i in range(n + 1)], PAINT, 1, cap=(True, True))
    # arches over the back wheels, moulded on
    a = (20, 9, 5)[lod]
    for sx in (-1, 1):
        rows = []
        for k in range(a + 1):
            t = math.radians(-2 + 178 * k / a)
            sec = [(.4, .3), (.6, .3), (.632, .288), (.645, .255), (.633, .255), (.622, .278), (.6, .287), (.4, .287)]
            rows.append([V((sx * x, -.12 + r * math.sin(t), -.75 + r * math.cos(t))) for x, r in sec])
        m.loft(rows, PAINT, 1, cap=(True, True), flip=sx < 0)
    if lod < 2:   # ribs in the tray, bumper strip, drain bolts
        for x in (-.2, -.1, 0, .1, .2): m.box((.022, .012, .42), (x, -.258, .2), PAINT, 1, bevel=.004 if lod == 0 else 0, cell=1)
        for z in (-.98, .97):
            w = smooth(HALF, z) * .8
            m.box((w * 2, .05, .05), (0, -.2, z + math.copysign(.075, z)), PLASTIC, bevel=.012 if lod == 0 else 0, cell=.2)
    if lod == 0:
        for sx in (-1, 1):
            for z in (-.4, .0, .36): m.bolt((sx * .23, -.262, z), (0, 1, 0), .009)
    # the hump the bars come out of
    m.box((.13, .1, .3), (0, -.235, .13), PAINT, 1, bevel=.035 if lod == 0 else 0, seg=3, cell=1)
    b = .014 if lod == 0 else 0
    m.box((.36, .03, .32), (0, -.262, -.42), BLACKLEATHER, bevel=b, cell=1)
    m.box((.36, .3, .03), (0, -.12, -.625), BLACKLEATHER, rot=R(-.32, 3, 'X'), bevel=b, cell=1)
    for sx in (-1, 1):
        plate(pm, m, (sx * .345, -.15, .02), (sx, 0, 0), (0, 1, 0), .3, .08, 'name', lod)
    plate(pm, m, (0, -.09, -1.1), (0, 0, -1), (0, 1, 0), .24, .15, 'number', lod)
    plate(pm, m, (0, .035, .93), (0, .93, .36), (0, .36, -.93), .16, .13, 'number', lod)
    lamps = [lamp(m, (sx * .17, -.09, 1.075), lod, .038, PLASTIC) for sx in (-1, 1)]
    gear(m, lod, POWDER, STEEL, bars=True)
    return dict(bags=racks(m, lod, PLASTIC, (0, .075, -.88)), lamps=lamps, wheels='plastic', bars=True)

# ======================================================================= build
BUILD = dict(skytub=skytub, wireframe=wireframe, orchard=orchard, comet=comet, kestrel=kestrel, orehound=orehound)

def subset(mesh, keep):
    out = Mesh()
    used = {}
    for i, f in enumerate(mesh.faces):
        if not keep(mesh.mats[i]): continue
        face = []
        for v in f:
            j = used.get(v)
            if j is None:
                j = used[v] = len(out.verts)
                out.verts.append(mesh.verts[v]); out.edge.append(mesh.edge[v]); out.bone.append(mesh.bone[v])
            face.append(j)
        out.faces.append(face); out.mats.append(mesh.mats[i]); out.uvs.append(mesh.uvs[i])
    return out

for name in (ONLY or BUILD):
    glb = Glb()
    info = None
    for lod in range(3):
        m, pm = Mesh(), Mesh()
        got = BUILD[name](m, pm, lod)
        w = wheel(lod, got['wheels'])
        parts = {'body': finish(subset(m, lambda k: k[0] != PAINT)), 'paint': finish(subset(m, lambda k: k[0] == PAINT))}
        wa = finish(w, 52)
        # shade the body with its wheels in place, the wheel with just itself
        stand = []
        for c in CORNERS:
            a = dict(wa); P = wa['P'].copy(); N = wa['N'].copy()
            if c.x < 0: P[:, 0] *= -1; P[:, 2] *= -1; N[:, 0] *= -1; N[:, 2] *= -1
            a['P'] = P + np.array(c, np.float32); a['N'] = N; a['D'] = wa['D'].copy()
            stand.append(a)
        rays = (26, 16, 10)[lod]
        occlusion([parts['body'], parts['paint'], *stand], rays=rays)
        occlusion([wa], rays=rays, reach=.09, floor=None)
        for key, a in parts.items(): glb.mesh(f'{key}{lod}', a, rigid(a))
        glb.mesh(f'wheel{lod}', wa)
        if lod == 0:
            pa = finish(pm, 30)
            glb.mesh('plate', pa, rigid(pa))
            info = dict(bags=got['bags'], lamps=[rounded(p) for p in got['lamps']])
        print(name, 'lod', lod, 'tris', len(parts['body']['T']) + len(parts['paint']['T']) + 4 * len(wa['T']), 'body', len(parts['body']['T']), 'paint', len(parts['paint']['T']), 'wheel', len(wa['T']))
    steer = dict(c=rounded(BAR_C), n=rounded(BAR_N), r=BAR_R, turn=BAR_TURN, bars=True) if got.get('bars') else dict(c=rounded(WHEEL_C), n=rounded(WHEEL_N), r=WHEEL_R)
    info.update(bones=bones(steer['c']), seat=list(SEAT), recline=RECLINE, wheel=steer, feet=[list(f) for f in FEET], ties=[dict(inner=list(t['inner']), outer=list(t['outer'])) for t in TIES])
    glb.save(os.path.join(OUT, f'{name}.glb'), info)
