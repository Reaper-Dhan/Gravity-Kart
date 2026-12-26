"""Builds the driver: an MPFB (MakeHuman) body turned into a race suit, gloves, boots and a full-face helmet.
The rest pose is MakeHuman's A-pose with curled fingers; the game poses it with IK.
Usage: blender -b -P driver.py -- <out dir>"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, Matrix, noise as mnoise
from mathutils.kdtree import KDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

OUT = sys.argv[sys.argv.index('--') + 1]
KEEP = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'] + [f'{n}_{s}' for s in 'lr' for n in ('clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball')]
FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')
G = lambda p: Vector((p.x, p.z, -p.y))          # Blender -> game axes

def make():
    bpy.ops.wm.read_homefile(use_empty=True)
    body = HumanService.create_human(macro_detail_dict=dict(gender=1.0, age=.5, muscle=.6, weight=.45, proportions=.6, height=.5, cupsize=.5, firmness=.5, race=dict(asian=.33, caucasian=.34, african=.33)), feet_on_ground=True)
    TargetService.bake_targets(body)
    rig = HumanService.add_builtin_rig(body, 'game_engine')
    for m in list(body.modifiers):
        if m.type != 'ARMATURE': body.modifiers.remove(m)
    return body, rig

def curl(body, rig):
    """Close the hands round a bar and freeze that into the mesh. Returns grip frames in game axes."""
    bpy.context.view_layer.objects.active = rig
    head = lambda n: rig.data.bones[n].head_local.copy()
    grips = {}
    for s in 'lr':
        across = (head(f'index_01_{s}') - head(f'pinky_01_{s}')).normalized()
        along = (head(f'middle_01_{s}') - head(f'hand_{s}')).normalized()
        across = (across - along * across.dot(along)).normalized()
        palm = across.cross(along).normalized()
        if palm.dot(head(f'thumb_01_{s}') - head(f'hand_{s}')) < 0: palm = -palm
        grips[s] = dict(grip=rounded(G(head(f'middle_01_{s}') - along * .012 + palm * .033)), across=rounded(G(across)), along=rounded(G(along)), palm=rounded(G(palm)))
        for f in FINGERS:
            for k, deg in enumerate((18, 26, 30) if f == 'thumb' else (52, 72, 48), 1):
                bpy.context.view_layer.update()
                pb = rig.pose.bones[f'{f}_0{k}_{s}']
                axis = (pb.tail - pb.head).normalized().cross(palm).normalized()
                at = pb.head.copy()
                pb.matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-at) @ pb.matrix
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    posed = body.evaluated_get(dg).to_mesh()
    co = [v.co.copy() for v in posed.vertices]
    for v, c in zip(body.data.vertices, co): v.co = c
    for m in list(body.modifiers): body.modifiers.remove(m)
    return grips

def weights(body, rig):
    """Per vertex {exported bone index: weight}; fingers fold into the hand."""
    names = {g.index: g.name for g in body.vertex_groups}
    out = []
    for v in body.data.vertices:
        w = {}
        for g in v.groups:
            n = names[g.group]
            if n.split('_')[0] in FINGERS: n = 'hand_' + n[-1]
            if n in KEEP and g.weight > 0: w[KEEP.index(n)] = w.get(KEEP.index(n), 0) + g.weight
        out.append(w or {0: 1.0})
    return out

def skin_attrs(ws):
    j = np.zeros((len(ws), 4), np.uint8); w = np.zeros((len(ws), 4), np.uint8)
    for i, d in enumerate(ws):
        top = sorted(d.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(x for _, x in top)
        q = [int(round(x / tot * 255)) for _, x in top]
        q[0] += 255 - sum(q)
        for k, ((b, _), x) in enumerate(zip(top, q)): j[i, k] = b; w[i, k] = x
    return {'_JOINT': j, '_WEIGHT': w}

def sculpt(body, rig, ws):
    """Naked body -> loose coverall: smooth the anatomy away, subdivide, puff out, add creases."""
    groups = {g.index: g.name for g in body.vertex_groups}
    helper = {i for i, v in enumerate(body.data.vertices) if not any(groups[g.group] == 'body' and g.weight > 0 for g in v.groups)}
    head = lambda n: rig.data.bones[n].head_local.copy()
    neck_z = head('head').z - .035
    dom = [KEEP[max(w, key=w.get)] for w in ws]
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    gone = [v for v in bm.verts if v.index in helper or (v.co.z > neck_z and dom[v.index] in ('head', 'neck_01')) or dom[v.index][:4] in ('foot', 'ball') or v.co.z < .13]
    soft = [v for v in bm.verts if dom[v.index].split('_')[0] in ('pelvis', 'spine', 'thigh', 'clavicle')]
    for _ in range(9):
        bmesh.ops.smooth_vert(bm, verts=soft, factor=.55, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.delete(bm, geom=gone, context='VERTS')
    bm.to_mesh(body.data); bm.free()
    bpy.context.view_layer.objects.active = body
    m = body.modifiers.new('s', 'SUBSURF'); m.levels = 1; m.subdivision_type = 'CATMULL_CLARK'
    bpy.ops.object.modifier_apply(modifier='s')

    ws = weights(body, rig)
    me = body.data
    normals = [v.normal.copy() for v in me.vertices]
    puff = dict(pelvis=.016, spine=.019, neck=.006, clavicle=.016, upperarm=.015, lowerarm=.012, hand=.0028, thigh=.018, calf=.014)
    joints = [(head(f'{n}_{s}'), (head(f'{m}_{s}') - head(f'{n}_{s}')).normalized(), lam, amp, rad) for s in 'lr' for n, m, lam, amp, rad in
              (('lowerarm', 'hand', .030, .0065, .075), ('calf', 'foot', .042, .008, .10), ('upperarm', 'lowerarm', .036, .005, .08), ('thigh', 'calf', .05, .006, .10), ('foot', 'calf', .028, .006, .07))]
    joints.append((head('spine_01'), Vector((0, 0, 1)), .045, .0055, .13))
    for v, w, n in zip(me.vertices, ws, normals):
        off = sum(puff.get(KEEP[b].split('_')[0], 0) * x for b, x in w.items()) / sum(w.values())
        p = v.co
        if 'hand' not in KEEP[max(w, key=w.get)]:
            warp = mnoise.noise(p * 19) * 2.6
            for at, axis, lam, amp, rad in joints:
                d = (p - at).length
                if d < rad * 2: off += amp * math.exp(-(d / rad) ** 2) * math.sin((p - at).dot(axis) / lam * 2 * math.pi + warp * 1.6) * (1 + mnoise.noise(p * 31))
            off += .0035 * mnoise.noise(p * 14) + .0016 * mnoise.noise(p * 41)
        v.co = p + n * off
    me.update()
    return ws

def classify(body, rig, ws):
    """(layer, tint) per face, stored as material slots so decimation keeps them."""
    head = lambda n: rig.data.bones[n].head_local.copy()
    looks = []
    me = body.data
    def slot(look):
        if look not in looks: looks.append(look); me.materials.append(bpy.data.materials.new(f'{look[0]}_{look[1]}'))
        return looks.index(look)
    me.materials.clear()
    for f in me.polygons:
        c, n = f.center, f.normal
        w = ws[f.vertices[0]]
        bone = KEEP[max(w, key=w.get)]
        part = bone.split('_')[0]
        look = (CLOTH, 1)
        wrist = (c - head(f'hand_{"l" if c.x > 0 else "r"}')).length
        if part == 'hand' or (part == 'lowerarm' and wrist < .075): look = (BLACKLEATHER, 0)
        f.material_index = slot(look)
        f.use_smooth = True
    return looks

def body_mesh(obj, looks, rig, ws_full, tris):
    """Decimated copy as lib Mesh plus per-vertex weights (nearest original vertex)."""
    o = obj.copy(); o.data = obj.data.copy(); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    have = sum(len(p.vertices) - 2 for p in o.data.polygons)
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / have)
    bpy.ops.object.modifier_apply(modifier='d')
    mesh = Mesh()
    verts = [G(v.co) for v in o.data.vertices]
    mesh.add(verts, [list(p.vertices) for p in o.data.polygons], 0, mats=[looks[p.material_index] for p in o.data.polygons])
    bpy.data.objects.remove(o)
    return mesh

def markings(rig, p, bone):
    """0 = suit colour, past .35 = piping, past .65 = accent panel. p in Blender axes."""
    head = lambda n: rig.data.bones[n].head_local.copy()
    part = bone.split('_')[0]
    if part in ('upperarm', 'lowerarm', 'thigh', 'calf'):
        side = 1 if bone.endswith('_l') else -1
        a = head(bone)
        b = head({'upperarm': 'lowerarm', 'lowerarm': 'hand', 'thigh': 'calf', 'calf': 'foot'}[part] + bone[-2:])
        axis = (b - a).normalized()
        out = Vector((side, 0, 0 if part in ('thigh', 'calf') else 1)).normalized()
        out = (out - axis * out.dot(axis)).normalized()
        radial = (p - a) - axis * (p - a).dot(axis)
        return .65 + (radial.normalized().dot(out) - .92) * 2.6
    if part in ('spine', 'clavicle', 'neck'): return .65 + (p.z - 1.33) * 3.2
    return 0.0

# ------------------------------------------------------------ extras, game axes
def ring(c, rx, rz, y, n, power=2.0, front=None):
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        s, co = math.sin(a), math.cos(a)
        x = math.copysign(abs(s) ** (2 / power), s); z = math.copysign(abs(co) ** (2 / power), co)
        out.append(Vector((c[0] + rx * x, y, c[1] + rz * z)))
    return out

def boots(mesh, rig, lod):
    n = (20, 10, 6)[lod]
    for s in 'lr':
        ankle = G(rig.data.bones[f'foot_{s}'].head_local); ball = G(rig.data.bones[f'ball_{s}'].head_local)
        x = (ankle.x + ball.x) / 2
        foot = KEEP.index(f'foot_{s}'); toe = KEEP.index(f'ball_{s}')
        z0, z1 = ankle.z - .075, ball.z + .105
        def section(t, lift, h, w):
            z = z0 + (z1 - z0) * t
            pts = []
            for k in range(n):
                a = 2 * math.pi * k / n
                c, sn = math.cos(a), math.sin(a)
                px = math.copysign(abs(c) ** .75, c) * w
                py = lift + h / 2 + math.copysign(abs(sn) ** .75, sn) * h / 2
                pts.append(Vector((x + px, py, z)))
            return pts
        shape = [(0, .03, .06, .035), (.06, .022, .105, .055), (.25, .022, .125, .06), (.45, .022, .115, .057), (.65, .022, .082, .06), (.85, .022, .07, .06), (.96, .024, .055, .048), (1, .03, .035, .025)]
        if lod: shape = shape[::2] + [shape[-1]]
        upper = [section(t, l, h, w) for t, l, h, w in shape]
        sole = [section(t, 0, .026, w * 1.07 + .002) for t, l, h, w in shape]
        for rings, layer in (((upper, BLACKLEATHER), (sole, RUBBER)) if lod < 2 else ((upper, BLACKLEATHER),)):
            mesh.loft(rings, layer, bone=toe, mat=lambda i, k: (layer, 0), cap=(True, True))
        shaft = [ring((ankle.x, ankle.z + dz), rx, rz, y, n) for y, rx, rz, dz in ((.06, .056, .068, .004), (.12, .06, .065, 0), (.20, .066, .068, 0), (.235, .068, .07, 0), (.245, .058, .06, 0))]
        mesh.loft(shaft, BLACKLEATHER, bone=foot)
        for y, grow in ((.105, .006), (.185, .006)) if lod < 2 else ():      # straps with buckles
            strap = [ring((ankle.x, ankle.z), .061 + grow + (y - .1) * .06, .065 + grow, y + dy, n) for dy in (0, .022)]
            mesh.loft(strap, LEATHER if lod == 0 else BLACKLEATHER, bone=foot)
            if lod == 0:
                sx = 1 if s == 'l' else -1
                mesh.box((.008, .03, .026), (ankle.x + sx * (.072 + (y - .1) * .06), y + .011, ankle.z), STEEL, bone=foot, bevel=.002)
        for i in range(len(mesh.verts)):
            if mesh.bone[i] == toe and mesh.verts[i].z < ball.z - .02: mesh.bone[i] = foot

def helmet(mesh, rig, lod):
    b = KEEP.index('head')
    h = G(rig.data.bones['head'].head_local)
    cx, cy, cz = 0, h.y + .068, h.z + .022
    nlon, nlat = ((48, 30), (24, 16), (10, 8))[lod]
    def point(th, ph, lift=0):
        st, ct, sp, cp = math.sin(th), math.cos(th), math.sin(ph), math.cos(ph)
        soft = lambda v: math.copysign(abs(v) ** .9, v)
        front = max(cp, 0) ** 2
        low = max(-ct, 0)
        x = (.127 + lift) * soft(st * sp) * (1 - .12 * low ** 2 * (1 - front * .5))
        y = (.136 + lift) * soft(ct)
        z = (.146 + lift) * soft(st * cp) * (1 + .09 * front * low) - .010 * low * (1 - front)
        return Vector((cx + x, cy + max(y, -.112 - .012 * front), cz + z))
    def look(th, ph):
        d, a = math.degrees(th), abs(math.degrees(math.atan2(math.sin(ph), math.cos(ph))))
        top = math.sin(th) * abs(math.sin(ph))
        if d > 141: return (RUBBER, 0)
        if 63 < d < 101 and a < 74 - max(0, d - 90) * 1.6: return (VISOR, 0)
        if 57 < d < 107 and a < 81: return (RUBBER, 0)
        if 116 < d < 131 and a < 24 and lod == 0 and int((a + 3) / 6) % 2 == 0: return (PLASTIC, 0)
        if 104 < d < 112 and a > 80: return (PAINT, 2)
        return (PAINT, 1)
    ths = [.001] + [math.pi * .86 * (i / nlat) for i in range(1, nlat + 1)]
    rings = []
    for th in ths:
        row = []
        for k in range(nlon):
            ph = 2 * math.pi * k / nlon
            lift = .0035 if look(th, ph)[0] == VISOR else 0
            row.append(point(th, ph, lift))
        rings.append(row)
    mesh.loft(rings, PAINT, bone=b, flip=True, mat=lambda i, k: look((ths[i] + ths[i + 1]) / 2, 2 * math.pi * (k + .5) / nlon))
    if lod < 2:     # crown stripe, laid on as its own strip so that its edges stay straight
        rows = []
        for i in range(29):
            a = math.radians(-112 + i * 6.2)            # over the top, from behind to above the visor
            if a > math.radians(56): break
            th, ph = abs(a), 0 if a > 0 else math.pi
            flip = 1 if a > 0 else -1
            row = []
            for x in (-.024, .024):
                p = point(max(th, .001), ph, .0016)
                k = max(0.0, 1 - (x / (.127 * max(math.sin(th), .22))) ** 2) ** .5
                row.append(Vector((cx + x, cy + (p.y - cy) * (.985 + .015 * k) + .001, p.z)))
            rows.append(row)
        mesh.loft(rows, PAINT, 2, bone=b, closed=False, flip=True)
    inner = [point(ths[-1], 2 * math.pi * k / nlon, -.02) for k in range(nlon)]
    mesh.loft([rings[-1], inner], RUBBER, bone=b, flip=True)
    mesh.tube(rings[-1], .013, BLACKLEATHER, bone=b, sides=(8, 5, 3)[lod], closed=True, bend_steps=0, caps=False)
    if lod == 0:
        for sx in (-1, 1):     # visor pivots
            at = point(math.radians(86), math.radians(80) * sx, .006)
            n = (at - Vector((cx, cy, cz))).normalized()
            mesh.lathe([(.021, -.008), (.021, .002), (.015, .006), (0, .007)], at, n, PLASTIC, 0, b, segs=16)
            mesh.bolt(at + n * .006, n, .006, b, washer=False)
        for sx in (-.04, .04):     # crown vents
            at = point(math.radians(32), math.atan2(sx, .06), .002)
            mesh.box((.022, .008, .05), at, PLASTIC, bone=b, bevel=.003, rot=Matrix.Rotation(math.radians(28), 3, 'X'))

def straps(mesh, rig, bvh, lod):
    """Shoulder harness, lap belt buckle and zip laid onto the suit surface."""
    if lod == 2: return
    n = 16 if lod == 0 else 6
    def lay(x, y0, y1, width, lift, layer, tint=0):
        start = len(mesh.verts)
        rows = []
        for i in range(n + 1):
            y = y0 + (y1 - y0) * i / n
            row = []
            for dx in (-width / 2, width / 2):
                hit = bvh.ray_cast(Vector((x(i / n) + dx, y, .6)), Vector((0, 0, -1)))
                if hit[0] is None: hit = bvh.find_nearest(Vector((x(i / n) + dx, y, .1)))
                row += [hit[0] + Vector((0, 0, lift))]
            rows.append([row[0] - Vector((0, 0, lift)), row[0], row[1], row[1] - Vector((0, 0, lift))])
        mesh.loft(rows, layer, tint, closed=False)
    # belt and cuffs hide the joins between suit, gloves and collar
    waist = G(rig.data.bones['spine_01'].head_local)
    k_n = 28 if lod == 0 else 12
    band = []
    for dy, lift in ((-.03, -.002), (-.024, .009), (.024, .009), (.03, -.002)):
        row = []
        for k in range(k_n):
            a = 2 * math.pi * k / k_n
            d = Vector((math.sin(a), 0, math.cos(a)))
            start = Vector((waist.x, waist.y - .015 + dy, .02))
            hit = bvh.ray_cast(start + d * .5, -d)[0]
            row.append((hit if hit is not None else start + d * .14) + d * lift)
        band.append(row)
    mesh.loft(band, BLACKLEATHER)
    for s in 'lr':
        wrist = G(rig.data.bones[f'hand_{s}'].head_local); elbow = G(rig.data.bones[f'lowerarm_{s}'].head_local)
        d = (wrist - elbow).normalized()
        u = d.orthogonal().normalized(); v = d.cross(u)
        for off, r, thick in ((.072, .0375, .0065), (.01, .033, .0055)):
            at = wrist - d * off
            mesh.tube([at + (u * math.cos(2 * math.pi * k / 14) + v * math.sin(2 * math.pi * k / 14)) * r for k in range(14)], thick, BLACKLEATHER, sides=6 if lod == 0 else 3, closed=True, bend_steps=0, caps=False)
    neck = G(rig.data.bones['neck_01'].head_local)
    n_n = (24, 14, 8)[lod]
    around = lambda dy, r: [Vector((math.sin(2 * math.pi * k / n_n) * r, neck.y + dy, neck.z + .006 + math.cos(2 * math.pi * k / n_n) * r)) for k in range(n_n)]
    mesh.loft([around(dy, r) for dy, r in ((-.035, .098), (0, .08), (.03, .061), (.07, .056), (.11, .058))], BLACKLEATHER)
    mesh.tube(around(-.028, .092), .013, CLOTH, 1, sides=8 if lod == 0 else 4, closed=True, bend_steps=0, caps=False)
    for sx in (-1, 1):
        lay(lambda t: sx * (.055 + .05 * t), 1.08, 1.43, .042, .012, BLACKLEATHER)
    lay(lambda t: 0.0, 1.07, 1.44, .012, .007, STEEL)
    if lod == 0:
        hit = bvh.ray_cast(Vector((0, 1.035, .6)), Vector((0, 0, -1)))[0]
        mesh.box((.075, .052, .016), hit + Vector((0, 0, .012)), ALU, bevel=.004)
        for sx in (-1, 1):
            hit = bvh.ray_cast(Vector((sx * .085, 1.2, .6)), Vector((0, 0, -1)))[0]
            mesh.box((.05, .034, .01), hit + Vector((0, 0, .014)), STEEL, bevel=.003)

body, rig = make()
grips = curl(body, rig)
ws = weights(body, rig)
ws = sculpt(body, rig, ws)
looks = classify(body, rig, ws)
kd = KDTree(len(body.data.vertices))
for v in body.data.vertices: kd.insert(G(v.co), v.index)
kd.balance()
from mathutils.bvhtree import BVHTree
bvh = BVHTree.FromPolygons([G(v.co) for v in body.data.vertices], [list(p.vertices) for p in body.data.polygons])

glb = Glb()
for lod, tris in enumerate((8400, 2500, 380)):
    mesh = body_mesh(body, looks, rig, ws, tris)
    nbody = len(mesh.verts)
    straps(mesh, rig, bvh, lod)
    nstrap = len(mesh.verts)
    boots(mesh, rig, lod)
    helmet(mesh, rig, lod)
    # anything without an explicit bone takes the weights of the suit under it
    soft = {(round(p.x, 5), round(p.y, 5), round(p.z, 5)): ws[kd.find(p)[1]] for p in mesh.verts[:nstrap]}
    collar = {v for f, (l, _) in zip(mesh.faces, mesh.mats) if l == CLOTH for v in f if v >= nbody}
    for i in range(nstrap):
        if i in collar: mesh.edge[i] = 1.0; continue
        p = mesh.verts[i]; w = ws[kd.find(p)[1]]
        mesh.edge[i] = min(1.0, max(0.0, markings(rig, Vector((p.x, -p.z, p.y)), KEEP[max(w, key=w.get)])))
    a = finish(mesh, 62)
    vw = []
    for p, bone in zip(a['P'].tolist(), a['B'].tolist()):
        got = soft.get((round(p[0], 5), round(p[1], 5), round(p[2], 5))) if bone == 0 else None
        if got is None and bone == 0: got = ws[kd.find(p)[1]]
        vw.append(got or {bone: 1.0})
    occlusion([a], rays=24, reach=.14, floor=None)
    glb.mesh(f'driver{lod}', a, skin_attrs(vw))
    print('driver lod', lod, 'tris', len(a['T']), 'verts', len(a['P']))

bone = lambda n: rig.data.bones[n]
glb.save(os.path.join(OUT, 'driver.glb'), dict(
    bones=[dict(name=n, parent=bone(n).parent.name if bone(n).parent.name in KEEP else None, head=rounded(G(bone(n).head_local))) for n in KEEP],
    hands=grips))
