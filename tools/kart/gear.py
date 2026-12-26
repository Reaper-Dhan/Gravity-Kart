"""What every kart shares: wheels, suspension, steering, brakes, pedals, plates, lamps and sandbag racks."""
import math, os, sys
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

# Must match the driver's pose and the contract's wheel positions.
SEAT = (0, -.15, -.42)
RECLINE = .5
WHEEL_C = V((0, .07, -.13)); WHEEL_N = V((0, .5, -.866)).normalized(); WHEEL_R = .15
FEET = [(.135, -.19, .35), (-.135, -.19, .35)]
CORNERS = [V((.55, -.12, .75)), V((-.55, -.12, .75)), V((.55, -.12, -.75)), V((-.55, -.12, -.75))]
PIVOT_X = .24
TIES = [dict(inner=(sx * .06, -.19, .60), outer=(sx * .455, -.14, .64)) for sx in (1, -1)]
ARM = lambda i: 2 + i * 3
HUB = lambda i: 3 + i * 3

# Handlebars instead of a wheel: the same bone, turning about a steeper column
BAR_C = V((0, .17, -.04)); BAR_N = V((0, .8, -.6)); BAR_R = .27; BAR_TURN = .5

def bones(steer=WHEEL_C):
    out = [dict(parent=-1, pos=[0, 0, 0]), dict(parent=0, pos=rounded(steer))]
    for c in CORNERS:
        out += [dict(parent=0, pos=[math.copysign(PIVOT_X, c.x), -.14, c.z]), dict(parent=-1, pos=rounded(c)), dict(parent=len(out) + 1, pos=rounded(c))]
    out += [dict(parent=0, pos=list(t['inner'])) for t in TIES]
    return out

def spring(m, a, b, r, lod, layer, bone):
    a, b = V(a), V(b)
    axis = (b - a).normalized(); u = axis.orthogonal().normalized(); w = axis.cross(u)
    m.tube([a, b], .009, STEEL, bone=bone, sides=8 if lod == 0 else 4, caps=False)
    m.tube([a, a.lerp(b, .5)], .017, POWDER, bone=bone, sides=10 if lod == 0 else 5)
    if lod == 0:
        n = 90
        pts = [a.lerp(b, .08 + .84 * i / n) + (u * math.cos(i / n * math.pi * 16) + w * math.sin(i / n * math.pi * 16)) * r for i in range(n + 1)]
        m.tube(pts, .0042, layer, bone=bone, sides=5, bend_steps=0)
    for p in (a, b):
        if lod < 2: m.lathe([(0, -.012), (.02, -.012), (.02, .012), (0, .012)], p, (0, 0, 1), STEEL, 0, bone, segs=10)

def gear(m, lod, arm_layer=POWDER, spring_layer=BRASS, rim_layer=LEATHER, spoke_layer=ALU, bars=False):
    sides = (10, 6, 4)[lod]
    for i, c in enumerate(CORNERS):
        sx = math.copysign(1, c.x); z = c.z
        ab, hb = ARM(i), HUB(i)
        end = V((sx * .448, -.135, z))
        for dz in (-.11, .11):
            start = V((sx * PIVOT_X, -.14, z + dz))
            m.tube([start, end], .014, arm_layer, bone=ab, sides=sides)
            if lod == 0:
                m.lathe([(0, -.028), (.024, -.028), (.024, .028), (0, .028)], start, (0, 0, 1), STEEL, 0, ab, segs=12)
                m.bolt(start + V((0, 0, .028 if dz > 0 else -.028)), (0, 0, math.copysign(1, dz)), .009, ab)
                m.weld(end.lerp(start, .07), end - start, .0145, ab)
        if lod < 2:
            m.tube([(sx * .345, -.14, z - .058), (sx * .345, -.14, z + .058)], .01, arm_layer, bone=ab, sides=sides)
            spring(m, (sx * .375, -.125, z), (sx * .25, .015, z), .024, lod, spring_layer, ab)
        # upright, stub axle and caliper
        m.box((.038, .15, .05), (sx * .455, -.12, z), STEEL, bone=hb, bevel=.008 if lod == 0 else 0, cell=1)
        m.tube([(sx * .44, c.y, z), (sx * .56, c.y, z)], .018, STEEL, bone=hb, sides=sides)
        if lod < 2:
            m.box((.042, .055, .085), (sx * .497, c.y + .075, z - .035), POWDER, bone=hb, bevel=.012 if lod == 0 else 0, cell=1)
        if lod == 0:
            for dy in (-.062, .062):
                m.bolt((sx * .436, c.y + dy, z), (-sx, 0, 0), .0085, hb)
            for dz in (-.06, -.012):
                m.bolt((sx * .475, c.y + .088, z + dz), (-sx, 0, 0), .006, hb)
            m.tube([(sx * .49, c.y + .1, z - .06), (sx * .45, .02, z - .09), (sx * .3, -.06, z - (.1 if z > 0 else -.12)), (sx * .2, -.22, z - (.2 if z > 0 else -.2))], .0045, RUBBER, bone=0, sides=5, bend=.08)
        if i < 2:   # steering arm and tie rod
            t = TIES[i]
            m.tube([(sx * .455, -.14, z), t['outer']], .009, STEEL, bone=hb, sides=sides)
            m.tube([t['inner'], t['outer']], .0085, ALU, bone=14 + i, sides=sides)
            if lod == 0:
                for p in (t['inner'], t['outer']):
                    m.lathe([(0, -.016), (.014, -.011), (.017, 0), (.014, .011), (0, .016)], p, (0, 1, 0), STEEL, 0, 14 + i, segs=10)
    # axle beams
    for z in (.75, -.75):
        m.tube([(-.26, -.14, z), (.26, -.14, z)], .026, arm_layer, sides=sides)
        if lod < 2: m.tube([(-.25, .015, z), (.25, .015, z)], .017, arm_layer, sides=sides)
        for sx in (-1, 1):
            m.tube([(sx * .23, -.27, z), (sx * .23, .015, z)], .017, arm_layer, sides=sides)
            if lod == 0: m.weld((sx * .23, -.02, z), (0, 1, 0), .017)

    if bars: handlebars(m, lod)
    else: steering(m, lod, rim_layer, spoke_layer)

    # pedals and the hand brake
    for sx in (-1, 1):
        rot = Matrix.Rotation(-.72, 3, 'X')
        m.box((.11, .15, .012), (sx * .135, -.185, .485), ALU, rot=rot, bevel=.003 if lod == 0 else 0, cell=1)
        m.tube([(sx * .135, -.275, .50), (sx * .135, -.19, .50)], .011, STEEL, sides=sides)
        if lod == 0:
            for k in range(4):
                m.box((.1, .008, .008), V((sx * .135, -.185, .485)) + rot @ V((0, -.05 + k * .033, -.009)), ALU, rot=rot, bevel=.002, cell=1)
    if bars: return
    m.tube([(-.3, -.25, -.12), (-.31, -.02, -.02)], .012, STEEL, sides=sides)
    m.tube([(-.31, -.02, -.02), (-.312, .05, .01)], .019, BLACKLEATHER, sides=sides)
    if lod == 0:
        m.box((.05, .05, .09), (-.3, -.245, -.12), POWDER, bevel=.01, cell=1)
        m.tube([(-.308, -.01, -.005), (-.318, .03, -.035), (-.314, -.02, -.04)], .0045, STEEL, sides=5, bend=.02)
        m.tube([(-.3, -.24, -.12), (-.24, -.26, -.4), (-.2, -.24, -.62)], .0045, RUBBER, sides=5, bend=.1)

def handlebars(m, lod):
    """Two bent chrome tubes rising from the floor between the knees, a brace across, rubber grips and a brake lever."""
    sides = (12, 7, 4)[lod]
    u = V((1, 0, 0)); w = BAR_N.cross(u).normalized()
    if w.y < 0: w = -w
    at = lambda a, b, c: BAR_C + u * a + w * b + BAR_N * c
    m.lathe([(.05, -.02), (.05, 0), (.03, .03), (.02, .05), (.02, .1)], at(0, 0, -.52), BAR_N, RUBBER, segs=(18, 9, 5)[lod])
    m.tube([at(0, 0, -.51), at(0, 0, -.2)], .014, STEEL, sides=sides)
    if lod == 0: m.bolt(at(0, 0, -.2), BAR_N, .014, 1)
    for sx in (-1, 1):
        d = u * (sx * math.cos(.18)) + w * math.sin(.18); hand = BAR_C + d * BAR_R
        m.tube([at(sx * .012, 0, -.25), at(sx * .02, .0, -.12), at(sx * .085, .055, .02), hand - d * .1, hand + d * .02], .0115, ALU, bone=1, sides=sides, bend=.07, bend_steps=(6, 3, 1)[lod])
        m.tube([hand - d * .065, hand + d * .075], .0175, RUBBER, bone=1, sides=sides)
        if lod == 0:
            for k in range(7): m.lathe([(.0176, -.003), (.0192, 0), (.0176, .003)], hand + d * (-.055 + k * .019), d, RUBBER, 0, 1, segs=12)
            m.lathe([(0, 0), (.02, 0), (.02, .006), (0, .008)], hand + d * .073, d, RUBBER, 0, 1, segs=12)
    m.tube([at(-.088, .057, .024), at(0, .075, .045), at(.088, .057, .024)], .008, ALU, bone=1, sides=sides, bend=.03)
    d = u * -math.cos(.18) + w * math.sin(.18); hand = BAR_C + d * BAR_R     # brake on the right
    m.tube([hand - d * .085, hand - d * .075 + w * .035, hand + d * .035 + w * .042], .0055, STEEL, bone=1, sides=max(4, sides // 2), bend=.02)
    if lod == 0:
        m.box((.03, .03, .03), hand - d * .085, POWDER, bone=1, bevel=.006, cell=1)
        m.tube([hand - d * .085, at(-.1, .13, .05), at(-.03, .06, -.1), at(0, .03, -.45)], .0035, RUBBER, sides=5, bend=.06)

def steering(m, lod, rim_layer, spoke_layer):
    sides = (10, 6, 4)[lod]
    # column, box, and the wheel on its own bone
    foot = WHEEL_C - WHEEL_N * .56
    m.tube([WHEEL_C - WHEEL_N * .035, foot], .014, STEEL, sides=sides)
    m.box((.14, .06, .07), (foot.x, foot.y - .005, foot.z + .02), POWDER, bevel=.01 if lod == 0 else 0, cell=1)
    m.tube([(0, foot.y - .02, foot.z + .02), (0, -.19, .60)], .011, STEEL, sides=sides)
    m.box((.16, .032, .045), (0, -.19, .60), ALU, bevel=.008 if lod == 0 else 0, cell=1)
    if lod == 0:
        m.lathe([(.018, -.02), (.03, -.012), (.03, .012), (.018, .02)], WHEEL_C - WHEEL_N * .16, WHEEL_N, POWDER, segs=14)
        for sx in (-.045, .045): m.bolt((sx, foot.y + .027, foot.z + .02), (0, 1, 0), .008)
    u = V((1, 0, 0)); w = WHEEL_N.cross(u).normalized()
    if w.y < 0: w = -w
    n = (36, 14, 8)[lod]
    ring = [WHEEL_C + (u * math.cos(2 * math.pi * k / n) + w * math.sin(2 * math.pi * k / n)) * WHEEL_R for k in range(n)]
    m.tube(ring, .0165, rim_layer, bone=1, sides=sides, closed=True, bend_steps=0, caps=False)
    for a in (0, math.pi, -math.pi / 2):
        d = u * math.cos(a) + w * math.sin(a)
        m.tube([WHEEL_C - WHEEL_N * .03, WHEEL_C + d * (WHEEL_R - .012)], .0095, spoke_layer, bone=1, sides=sides)
    m.lathe([(.042, -.045), (.042, -.02), (.03, -.012), (0, -.01)], WHEEL_C, WHEEL_N, ALU, 0, 1, segs=(20, 10, 6)[lod])
    if lod == 0:
        for k in range(5):
            a = 2 * math.pi * k / 5
            m.bolt(WHEEL_C - WHEEL_N * .014 + (u * math.cos(a) + w * math.sin(a)) * .027, WHEEL_N, .0045, 1, washer=False)
        for a in (.18, math.pi - .18):      # thicker wraps where the hands go
            pts = [WHEEL_C + (u * math.cos(a + t) + w * math.sin(a + t)) * WHEEL_R for t in (-.32, -.16, 0, .16, .32)]
            m.tube(pts, .019, BLACKLEATHER, bone=1, sides=10, bend_steps=0)

def racks(m, lod, layer=STEEL, tail=(0, -.04, -.93)):
    """Shelves beside the cockpit and on the tail for the sandbags; returns where bags sit."""
    spots = []
    sides = (8, 5, 4)[lod]
    for z in (-.27, .14):
        for sx in (1, -1):
            spots.append(dict(p=[sx * .395, -.205, z], yaw=round(math.pi / 2 + sx * (.04 if z < 0 else -.05), 3), roll=round(sx * .06, 3)))
    for sx in (-1, 1):
        if lod < 2:
            m.box((.18, .012, .78), (sx * .39, -.213, -.065), layer, bevel=.003 if lod == 0 else 0, cell=.2)
            m.tube([(sx * .25, -.222, -.44), (sx * .47, -.222, -.44), (sx * .47, -.17, -.44), (sx * .47, -.17, .31), (sx * .47, -.222, .31), (sx * .25, -.222, .31)], .009, POWDER, sides=sides, bend=.025, bend_steps=2)
        else:
            m.box((.18, .03, .78), (sx * .39, -.21, -.065), layer, bevel=0, cell=2)
    order = [spots[0], spots[1], spots[2], spots[3], dict(p=list(tail), yaw=.05)]
    if lod < 2:
        m.box((.34, .012, .2), (tail[0], tail[1] - .008, tail[2]), layer, bevel=.003 if lod == 0 else 0, cell=1)
    return order

def plate(pm, body, at, n, up, w, h, kind, lod):
    """A canvas-textured number or name plate, with a backing sheet and bolts on the body."""
    n = V(n).normalized(); up = V(up)
    up = (up - n * up.dot(n)).normalized(); right = up.cross(n)     # to the reader's right
    at = V(at)
    u0, u1, v0, v1 = (0, .5, 0, 1) if kind == 'number' else (.5, 1, 0, .36)
    corners = [at + right * sx * w / 2 + up * sy * h / 2 + n * .004 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    uvs = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
    pm.add(corners, [[0, 1, 2, 3]], PAINT, uvs=[[(a * TILE[PAINT], b * TILE[PAINT]) for a, b in uvs]])
    rot = Matrix((right, up, n)).transposed()
    body.box((w + .016, h + .016, .007), at, ALU, rot=rot, bevel=.002 if lod == 0 else 0, cell=1)
    if lod == 0:
        for sx in (-1, 1):
            for sy in (-1, 1):
                body.bolt(at + right * sx * (w / 2 - .012) + up * sy * (h / 2 - .012) + n * .004, n, .0048, washer=False)

def lamp(m, at, lod, r=.055, shell=ALU):
    """Housing round a lens; the glowing lens and beam are added at runtime."""
    at = V(at)
    m.lathe([(0, -.075), (r * .55, -.062), (r * .95, -.03), (r, .006), (r * .86, .008), (r * .76, -.004), (0, -.012)], at, (0, 0, 1), shell, segs=(20, 10, 6)[lod],
            mats=[(shell, 0), (shell, 0), (shell, 0), (BRASS, 0), (ALU, 0), (ALU, 0)])
    return [at.x, at.y, at.z - .006]

# ------------------------------------------------------------------- wheels
def wheel(lod, style):
    """One wheel at the origin, axle along x, outer face towards +x."""
    m = Mesh()
    segs = (56, 18, 10)[lod]
    x = (1, 0, 0)
    if lod == 0:
        prof = [(.168, -.05), (.19, -.066), (.212, -.07), (.229, -.063), (.237, -.053), (.2405, -.042), (.2405, -.027), (.2405, -.021), (.2405, -.005), (.2405, .005), (.2405, .021), (.2405, .027), (.2405, .042), (.237, .053), (.229, .063), (.212, .07), (.19, .066), (.168, .05)]
        crown = range(5, 13)
        def radial(k, i):
            if i not in crown: return 1
            shift = abs(i - 8.5)                        # chevron sipes plus two ring grooves
            if i in (7, 10): return 1 - .012 * (1 if (k + int(shift)) % 4 else 1.9)
            return 1 - .022 if (k + int(shift)) % 4 == 0 else 1
    else:
        prof = [(.168, -.05), (.215, -.07), (.24, -.045), (.24, .045), (.215, .07), (.168, .05)] if lod == 1 else [(.168, -.05), (.24, -.05), (.24, .05), (.168, .05)]
        radial = None
    m.lathe(prof, (0, 0, 0), x, RUBBER, segs=segs, radial=radial)
    if lod == 0:
        for sx in (-1, 1):      # raised sidewall ring
            m.lathe([(.196, sx * .068), (.2, sx * .072), (.204, sx * .069)][::sx], (0, 0, 0), x, RUBBER, segs=segs)
        m.tube([(.04, 0, .15), (.052, 0, .118)], .005, BRASS, sides=6)
    rim = BLACKLEATHER
    if style == 'carbon': rim_prof, rim = [(.172, -.05), (.155, -.048), (.118, -.012), (.118, .012), (.155, .048), (.172, .05)], CARBON
    elif style in ('steel', 'plastic'): rim_prof, rim = [(.174, -.052), (.158, -.05), (.14, -.032), (.14, .032), (.158, .05), (.174, .052)], RUST if style == 'steel' else PLASTIC
    else: rim_prof, rim = [(.175, -.05), (.162, -.052), (.156, -.042), (.142, -.02), (.142, .02), (.156, .042), (.162, .052), (.175, .05)], ALU
    if lod == 2: rim_prof = [rim_prof[0], rim_prof[2], rim_prof[-3], rim_prof[-1]]
    m.lathe(rim_prof[::-1], (0, 0, 0), x, rim, segs=(48, 16, 8)[lod])
    hub_r = .05 if style != 'steel' else .062
    m.lathe([(0, -.062), (hub_r * .7, -.062), (hub_r, -.045), (hub_r * .55, -.03), (hub_r * .55, .03), (hub_r, .045), (hub_r * .7, .06), (.018, .064), (.016, .078), (0, .08)], (0, 0, 0), x,
            STEEL if style == 'steel' else ALU, segs=(20, 10, 6)[lod])
    if lod < 2:     # brake disc behind the wheel
        m.lathe([(.03, -.064), (.105, -.064), (.105, -.056), (.03, -.056)], (0, 0, 0), x, STEEL, segs=(32, 12, 8)[lod])
    ry = lambda a, r, ax=0.0: V((ax, math.cos(a) * r, math.sin(a) * r))
    if style in ('wire', 'brass'):
        n = 28 if lod == 0 else (8 if lod == 1 else 0)
        for k in range(n):
            a = 2 * math.pi * k / n
            side = .045 if k % 2 else -.045
            lead = .75 if (k // 2) % 2 else -.75
            m.tube([ry(a + lead, .046, side), ry(a, .145, side * .12)], .0032 if lod == 0 else .006, BRASS if style == 'brass' else ALU, sides=4 if lod < 2 else 3, caps=False, bend_steps=0)
    elif style == 'carbon':
        for k in range(5 if lod < 2 else 3):
            a = 2 * math.pi * k / (5 if lod < 2 else 3)
            outline = [(.03, -.03), (.085, -.016), (.128, -.028), (.128, .028), (.085, .016), (.03, .03)]
            m.prism(outline, .022, CARBON, bevel=.008 if lod == 0 else 0, seg=2, to=lambda u, v, w, a=a: ry(a, u) + ry(a + math.pi / 2, v) + V((w, 0, 0)))
    elif style == 'disc':
        m.lathe([(.152, .012), (.11, .032), (.06, .05), (.04, .058)], (0, 0, 0), x, ALU, segs=(48, 16, 8)[lod])
        m.lathe([(.04, -.05), (.11, -.03), (.152, -.012)], (0, 0, 0), x, ALU, segs=(48, 16, 8)[lod])
        if lod == 0:
            for k in range(20):
                a = 2 * math.pi * k / 20
                m.rivet(ry(a, .136, .019), (1, 0, 0))
    else:
        for k in range(6):
            a = 2 * math.pi * k / 6
            outline = [(.04, -.022), (.146, -.042), (.146, .042), (.04, .022)]
            m.prism(outline, .014, rim, bevel=.004 if lod == 0 else 0, seg=2, to=lambda u, v, w, a=a: ry(a, u) + ry(a + math.pi / 2, v) + V((w + .018, 0, 0)))
            if lod == 0:
                m.bolt(ry(a + .52, .04, .064), (1, 0, 0), .0085, washer=True)
                m.bolt(ry(a, .128, .026), (1, 0, 0), .007)
    return m
