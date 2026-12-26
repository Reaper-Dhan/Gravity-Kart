"""Photographs the trackside crowd: MPFB people in outdoor clothes, four poses each, a colour and a normal render.
Usage: blender -b -P crowd.py -- <unpacked MakeHuman packs> <frame dir> [person index ...]"""
import bpy, bmesh, glob, json, math, os, random, sys
import numpy as np
from mathutils import Vector, Matrix, noise as mnoise
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, ONLY = args[0], args[1], [int(a) for a in args[2:]]
SYS = SRC + '/makehuman_system_assets/'
W, H, SPAN, FLOOR = 384, 612, 2.4, -.02          # frame pixels and the metres they cover

def srgb(c): return tuple(((v / 255 + .055) / 1.055) ** 2.4 if v > 10 else v / 255 / 12.92 for v in c)

# name: gender age muscle weight height race(asian, white, black) skin hair(style, colour) eyes top bottom shoes extras tags
P = lambda *a: a
JEANS, DENIM, BLACK, KHAKI, GREY, CHAR, BROWN = (52, 72, 104), (84, 108, 142), (30, 31, 34), (128, 112, 82), (96, 98, 102), (52, 54, 58), (82, 60, 44)
PEOPLE = [
    P(1, .50, .6, .55, .6, (0, 1, 0), 'middleage_caucasian_male', ('short04', (70, 46, 28)), 'brown', ('puffer', (30, 52, 92)), JEANS, 'shoes01', {}, ['any']),
    P(0, .45, .4, .50, .45, (0, 1, 0), 'young_caucasian_female', ('ponytail01', (168, 122, 62)), 'blue', ('rain', (196, 40, 38)), BLACK, 'shoes04', {}, ['rain', 'any']),
    P(1, .42, .5, .40, .55, (0, 0, 1), 'young_african_male', ('short01', (18, 14, 12)), 'brown', ('sweater', (176, 126, 40)), BLACK, 'shoes03', {'beanie': (40, 44, 50)}, ['any']),
    P(0, .65, .4, .70, .35, (1, 0, 0), 'middleage_asian_female', ('ponytail01', (22, 18, 18)), 'brown', ('puffer', (92, 32, 48)), CHAR, 'shoes02', {'scarf': (208, 196, 170)}, ['any']),
    P(1, .85, .3, .60, .45, (0, 1, 0), 'old_caucasian_male', ('short02', (170, 166, 160)), 'bluegreen', ('jacket', (78, 84, 58)), KHAKI, 'shoes05', {'hat': 'newsboy', 'glasses': 1}, ['any', 'sun']),
    P(0, .42, .5, .42, .60, (0, 0, 1), 'young_african_female', ('afro01', (24, 18, 14)), 'brown', ('tshirt', (222, 214, 196)), DENIM, 'shoes06', {}, ['sun', 'any']),
    P(1, .45, .7, .50, .70, (1, 0, 0), 'young_asian_male', ('short01', (16, 14, 14)), 'brown', ('rain', (214, 170, 24)), CHAR, 'shoes01', {'umbrella': (28, 30, 36)}, ['rain']),
    P(0, .60, .4, .62, .50, (0, 1, 0), 'middleage_caucasian_female', ('long01', (92, 52, 30)), 'brownlight', ('jacket', (28, 96, 104)), JEANS, 'shoes04', {'scarf': (168, 44, 40)}, ['any']),
    P(1, .55, .5, .85, .50, (0, 1, 0), 'middleage_caucasian_male', ('short01', (120, 100, 76)), 'blue', ('tshirt', (150, 40, 36)), KHAKI, 'shoes02', {'hat': 'cap'}, ['sun', 'any']),
    P(0, .80, .3, .55, .30, (0, 1, 0), 'old_caucasian_female', ('bob02', (186, 182, 176)), 'blue', ('puffer', (118, 106, 140)), BLACK, 'shoes05', {'hat': 'cloche', 'glasses': 1}, ['any']),
    P(1, .60, .5, .50, .55, (0, 0, 1), 'middleage_african_male', None, 'brown', ('jacket', (40, 40, 44)), DENIM, 'shoes03', {'hat': 'fedora', 'scarf': (190, 140, 50)}, ['any', 'sun']),
    P(0, .42, .5, .45, .55, (1, 0, 0), 'young_asian_female', ('long01', (20, 16, 18)), 'brown', ('rain', (30, 120, 190)), BLACK, 'shoes06', {}, ['rain']),
    P(1, .40, .6, .45, .50, (0, 1, 0), 'young_caucasian_male', ('short01', (150, 96, 46)), 'green', ('tshirt', (44, 74, 66)), DENIM, 'shoes01', {'hat': 'sun'}, ['sun']),
    P(0, .55, .5, .80, .45, (0, 0, 1), 'middleage_african_female', ('braid01', (26, 20, 16)), 'brown', ('sweater', (182, 70, 52)), JEANS, 'shoes02', {}, ['any']),
    P(1, .75, .4, .65, .40, (1, 0, 0), 'old_asian_male', ('short04', (130, 128, 124)), 'brown', ('puffer', (44, 62, 46)), CHAR, 'shoes05', {'beanie': (138, 36, 36)}, ['any']),
    P(0, .45, .5, .50, .65, (0, 1, 0), 'young_caucasian_female2', ('braid01', (196, 156, 92)), 'bluegreen', ('tshirt', (206, 120, 134)), KHAKI, 'shoes03', {'hat': 'sun'}, ['sun']),
    P(1, .50, .6, .55, .66, (.3, .4, .3), 'middleage_asian_male', ('short02', (30, 22, 18)), 'brown', ('rain', (52, 58, 66)), JEANS, 'shoes04', {'umbrella': (150, 30, 40)}, ['rain']),
    P(0, .65, .4, .55, .40, (.2, .4, .4), 'middleage_african_female', ('bob01', (44, 26, 18)), 'brown', ('rain', (92, 110, 64)), BLACK, 'shoes01', {'umbrella': (30, 70, 130)}, ['rain']),
    P(1, .43, .5, .35, .65, (0, 1, 0), 'young_caucasian_male2', ('short02', (44, 30, 20)), 'deepblue', ('sweater', (104, 108, 114)), BLACK, 'shoes06', {'glasses': 1, 'scarf': (36, 62, 96)}, ['any']),
    P(0, .50, .6, .45, .55, (.4, .3, .3), 'young_asian_female', ('ponytail01', (30, 20, 16)), 'brown', ('puffer', (206, 196, 180)), DENIM, 'shoes02', {'beanie': (30, 90, 96)}, ['any']),
]

# ------------------------------------------------------------------ materials
def image(path, data=False):
    im = bpy.data.images.load(path, check_existing=True)
    if data: im.colorspace_settings.name = 'Non-Color'
    return im

def material(name, colour=(.5, .5, .5), tex=None, dye=False, alpha=False, rough=.8, normal=None, weave=0.0, both=False):
    """dye: keep the texture's light and shade, replace its colour."""
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_fake_user = True     # MPFB purges orphans
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = .25
    link = nt.links.new
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(tex)
        out = t.outputs['Color']
        if dye:
            bw = nt.nodes.new('ShaderNodeRGBToBW'); link(out, bw.inputs[0])
            px = np.empty(len(t.image.pixels), np.float32); t.image.pixels.foreach_get(px); px = px.reshape(-1, 4)
            mean = float(np.median((px[:, :3] @ np.array([.21, .72, .07]))[px[:, 3] > .5][::17]))
            mix = nt.nodes.new('ShaderNodeVectorMath'); mix.operation = 'SCALE'
            mix.inputs[0].default_value = colour
            k = nt.nodes.new('ShaderNodeMapRange'); k.clamp = False
            k.inputs['From Max'].default_value = max(mean * 2.2, .02); k.inputs['To Min'].default_value = .35; k.inputs['To Max'].default_value = 1.75
            link(bw.outputs[0], k.inputs['Value']); link(k.outputs[0], mix.inputs['Scale'])
            out = mix.outputs[0]
        link(out, b.inputs['Base Color'])
        if alpha: link(t.outputs['Alpha'], b.inputs['Alpha'])
    elif weave:        # cloth that is not a flat plastic colour
        no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 90; no.inputs['Detail'].default_value = 3
        tc = nt.nodes.new('ShaderNodeNewGeometry'); link(tc.outputs['Position'], no.inputs['Vector'])
        k = nt.nodes.new('ShaderNodeMapRange'); k.inputs['To Min'].default_value = 1 - weave; k.inputs['To Max'].default_value = 1 + weave
        link(no.outputs['Fac'], k.inputs['Value'])
        sc = nt.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'; sc.inputs[0].default_value = colour
        link(k.outputs[0], sc.inputs['Scale']); link(sc.outputs[0], b.inputs['Base Color'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(normal, True)
        n = nt.nodes.new('ShaderNodeNormalMap'); link(t.outputs['Color'], n.inputs['Color']); link(n.outputs['Normal'], b.inputs['Normal'])
    return m

def one(pattern):
    found = sorted(glob.glob(pattern))
    return found[0] if found else None

# ------------------------------------------------------------------- the body
def aim(rig, name, want):
    bpy.context.view_layer.update()
    pb = rig.pose.bones[name]
    have = (pb.tail - pb.head).normalized()
    at = pb.head.copy()
    q = have.rotation_difference(Vector(want).normalized())
    pb.matrix = Matrix.Translation(at) @ q.to_matrix().to_4x4() @ Matrix.Translation(-at) @ pb.matrix

def reach(rig, s, target, pole):
    """Two-bone arm IK: hand (wrist) to target, elbow towards pole."""
    bpy.context.view_layer.update()
    A = rig.pose.bones[f'upperarm_{s}'].head.copy()
    l1 = rig.data.bones[f'upperarm_{s}'].length
    l2 = (rig.data.bones[f'hand_{s}'].head_local - rig.data.bones[f'lowerarm_{s}'].head_local).length
    d = Vector(target) - A
    L = max(abs(l1 - l2) + .01, min(d.length, l1 + l2 - .004)); d.normalize()
    along = (l1 * l1 + L * L - l2 * l2) / (2 * L); out = math.sqrt(max(0, l1 * l1 - along * along))
    pole = Vector(pole); side = (pole - d * pole.dot(d)).normalized()
    E = A + d * along + side * out
    aim(rig, f'upperarm_{s}', E - A)
    bpy.context.view_layer.update()
    E = rig.pose.bones[f'lowerarm_{s}'].head.copy()
    aim(rig, f'lowerarm_{s}', A + d * L - E)

def hand(rig, s, along, palm, curled):
    """Point the hand, roll its palm, close the fingers together and bend them."""
    aim(rig, f'hand_{s}', along)
    bpy.context.view_layer.update()
    def frame():
        h = rig.pose.bones[f'hand_{s}']
        d = (rig.pose.bones[f'middle_01_{s}'].head - h.head).normalized()
        across = (rig.pose.bones[f'index_01_{s}'].head - rig.pose.bones[f'pinky_01_{s}'].head).normalized()
        n = across.cross(d).normalized()
        if n.dot(rig.pose.bones[f'thumb_01_{s}'].head - h.head) < 0: n = -n
        return h, d, n
    h, d, n = frame()
    want = Vector(palm); want = (want - d * want.dot(d)).normalized(); n = (n - d * n.dot(d)).normalized()
    angle = math.atan2(n.cross(want).dot(d), n.dot(want))
    at = h.head.copy()
    h.matrix = Matrix.Translation(at) @ Matrix.Rotation(angle, 4, d) @ Matrix.Translation(-at) @ h.matrix
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        bpy.context.view_layer.update()
        h, d, n = frame()
        if f != 'thumb': aim(rig, f'{f}_01_{s}', d + (rig.pose.bones[f'{f}_01_{s}'].head - rig.pose.bones[f'middle_01_{s}'].head) * 1.2)
        for k in (1, 2, 3):
            bpy.context.view_layer.update()
            pb = rig.pose.bones[f'{f}_0{k}_{s}']
            axis = (pb.tail - pb.head).normalized().cross(n).normalized()
            at = pb.head.copy()
            pb.matrix = Matrix.Translation(at) @ Matrix.Rotation(curled * (.35 if f == 'thumb' else 1), 4, axis) @ Matrix.Translation(-at) @ pb.matrix

def turn(rig, name, angle):
    bpy.context.view_layer.update()
    pb = rig.pose.bones[name]
    at = pb.head.copy()
    pb.matrix = Matrix.Translation(at) @ Matrix.Rotation(angle, 4, 'Z') @ Matrix.Translation(-at) @ pb.matrix

def new_object(name, verts, faces, mat, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for p in me.polygons: p.use_smooth = smooth
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o

def follow(o, rig, bone):
    """Ride one bone rigidly."""
    g = o.vertex_groups.new(name=bone); g.add(range(len(o.data.vertices)), 1, 'REPLACE')
    o.modifiers.new('rig', 'ARMATURE').object = rig

def apply(o, kind, **kw):
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new('m', kind)
    for k, v in kw.items(): setattr(m, k, v)
    while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)

def shell(body, rig, mat, parts, puff, keep, soften=10, quilt=0.0, wrinkle=.004, name='shell', cuts=(), sleeve=None, loose=(), drape=0.0, trim=None, flare=None):
    """A garment grown from the skin: smooth the anatomy away, subdivide, puff out, crease, then cut clean hems.
    cuts: (lowest, highest) z. loose: {bone: (radius at its start, at its end)}. drape: how much the torso hides the body."""
    o = body.copy(); o.data = body.data.copy(); bpy.context.collection.objects.link(o); o.name = name
    while o.data.shape_keys: o.shape_key_clear()
    groups = {g.index: g.name for g in o.vertex_groups}
    bones = {b.name for b in rig.data.bones}
    def dom(v):
        best = max((g for g in v.groups if groups[g.group] in bones), key=lambda g: g.weight, default=None)
        return groups[best.group] if best else ''
    skin = {v.index for v in o.data.vertices if any(groups[g.group] == 'body' and g.weight > 0 for g in v.groups)}
    doms = [dom(v) for v in o.data.vertices]
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    gone = [v for v in bm.verts if v.index not in skin or doms[v.index].split('_')[0] not in parts or not keep(v.co)]
    for _ in range(soften): bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=.6, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.delete(bm, geom=gone, context='VERTS')
    bm.to_mesh(o.data); bm.free()
    for m in list(o.modifiers): o.modifiers.remove(m)
    apply(o, 'SUBSURF', levels=1)
    me = o.data
    doms = [dom(v) for v in me.vertices]
    normals = [v.normal.copy() for v in me.vertices]
    seed = Vector((random.random() * 9, random.random() * 9, 0))
    for v, n in zip(me.vertices, normals): v.co = v.co + n * puff
    if drape:
        torso = [v for v, d in zip(me.vertices, doms) if d.split('_')[0] in ('spine', 'pelvis', 'clavicle')]
        top = rig.data.bones['upperarm_l'].head_local.z - .07
        cy = rig.data.bones['spine_02'].head_local.y
        bins = {}
        for v in torso:
            k = int(v.co.z / .03); ax, ay = bins.get(k, (0, 0))
            bins[k] = (max(ax, abs(v.co.x)), max(ay, abs(v.co.y - cy)))
        for v in torso:
            if v.co.z > top: continue
            k = int(v.co.z / .03)
            near = [bins[q] for q in range(k - 4, k + 5) if q in bins]
            ax = sum(a for a, _ in near) / len(near); ay = sum(b for _, b in near) / len(near)
            norm = math.hypot(v.co.x / ax, (v.co.y - cy) / ay)
            if norm > .2:
                f = 1 + (max(norm, .96) / norm - 1) * drape * min(1, (top - v.co.z) / .08)
                v.co.x *= f; v.co.y = cy + (v.co.y - cy) * f
    ends = dict(thigh='calf', calf='foot', upperarm='lowerarm', lowerarm='hand')
    for v, d in zip(me.vertices, doms):
        part = d.split('_')[0]
        if part not in loose: continue
        a = rig.data.bones[d].head_local; b = rig.data.bones[ends[part] + d[-2:]].head_local
        axis = b - a; t = max(0, min(1, (v.co - a).dot(axis) / axis.length_squared))
        radial = v.co - (a + axis * t)
        want = loose[part][0] + (loose[part][1] - loose[part][0]) * t
        if part in ('thigh', 'upperarm'): want *= min(1, .55 + t * 2.2)      # no flaring at the hip or shoulder
        if 1e-4 < radial.length < want: v.co += radial.normalized() * (want - radial.length)
    # iron out where the two passes above meet, and whatever anatomy still shows
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    soft = [v for v in bm.verts if doms[v.index].split('_')[0] in loose or (drape and doms[v.index].split('_')[0] in ('spine', 'pelvis'))]
    for _ in range(14): bmesh.ops.smooth_vert(bm, verts=soft, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free()
    me.update()
    normals = [v.normal.copy() for v in me.vertices]
    for v, n in zip(me.vertices, normals):
        p = v.co
        off = wrinkle * (mnoise.noise(p * 13 + seed) + .5 * mnoise.noise(p * 37 + seed) + 1.1 * math.sin(p.z * 80 + mnoise.noise(p * 8 + seed) * 7) * max(0, mnoise.noise(p * 5 + seed)))
        if quilt: off += quilt * (abs(math.sin(p.z * math.pi / .095)) ** .35 - .7)
        v.co = p + n * off
    bm = bmesh.new(); bm.from_mesh(me)
    def cut(z_or_co, normal, faces):
        geom = list({x for f in faces for x in (f, *f.edges, *f.verts)})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=z_or_co, plane_no=normal, clear_outer=True)
    if cuts:
        cut((0, 0, cuts[0]), (0, 0, -1), bm.faces)
        cut((0, 0, cuts[1]), (0, 0, 1), bm.faces)
        if trim: bmesh.ops.bisect_plane(bm, geom=bm.faces[:] + bm.edges[:] + bm.verts[:], plane_co=(0, 0, trim), plane_no=(0, 0, 1))
    if sleeve:
        for side, sx in (('l', 1), ('r', -1)):
            a = rig.data.bones[f'upperarm_{side}'].head_local; b = rig.data.bones[f'lowerarm_{side}'].head_local
            axis = (b - a).normalized()
            arm = [f for f in bm.faces if (f.calc_center_median() - a).dot(axis) > .08 and f.calc_center_median().x * sx > abs(a.x)]
            cut(a.lerp(b, sleeve), axis, arm)
    # ragged openings left by dropping vertices are pulled straight
    rim = [v for v in bm.verts if v.is_boundary]
    for _ in range(6):
        move = {}
        for v in rim:
            near = [e.other_vert(v).co for e in v.link_edges if e.is_boundary]
            if len(near) == 2: move[v] = v.co.lerp((near[0] + near[1]) / 2, .6)
        for v, c in move.items(): v.co = c
    bm.to_mesh(me); bm.free()
    if flare is not None:          # a top hangs outside the waistband
        for v in me.vertices:
            if v.co.z < flare + .14 and abs(v.co.x) < .3:
                t = min(1, (flare + .14 - v.co.z) / .14)
                v.co.x *= 1 + .13 * t; v.co.y *= 1 + .1 * t
    me.materials.clear(); me.materials.append(mat)
    for f in me.polygons: f.material_index = 0; f.use_smooth = True
    o.modifiers.new('rig', 'ARMATURE').object = rig
    return o

def dress(body, rig, spec, rnd):
    gender, *_ , skin, hair, eyes, top, bottom, shoes, extra, tags = spec
    head = lambda n: rig.data.bones[n].head_local.copy()
    hip, neck, crown = head('pelvis').z, head('neck_01').z, max((v.co.z for v in body.data.vertices), default=1.8)
    worn = []
    def add(path, kind, mat):
        o = HumanService.add_mhclo_asset(one(path + '/*.mhclo'), body, asset_type=kind, subdiv_levels=0, material_type='NONE')
        o.data.materials.clear(); o.data.materials.append(mat)
        for f in o.data.polygons: f.use_smooth = True; f.material_index = 0
        for m in list(o.modifiers):
            if m.type != 'ARMATURE': o.modifiers.remove(m)
        if not any(m.type == 'ARMATURE' for m in o.modifiers): o.modifiers.new('rig', 'ARMATURE').object = rig
        worn.append(o)
        return o
    sdir = one(f'{SYS}skins/{skin}')
    add(SYS + 'eyes/high-poly', 'Eyes', material('eyes', tex=f'{SYS}eyes/materials/{eyes}_eye.png', alpha=True, rough=.2))
    add(SYS + 'eyebrows/eyebrow00%d' % rnd.choice((1, 4, 6, 9)), 'Eyebrows', material('brow', srgb(hair[1] if hair else (20, 16, 14)), one(f'{SYS}eyebrows/eyebrow001/*.png'), dye=True, alpha=True))
    add(SYS + 'eyelashes/eyelashes01', 'Eyelashes', material('lash', (.01, .008, .006), one(SYS + 'eyelashes/eyelashes01/*.png'), dye=True, alpha=True))
    hair_o = None
    if hair:
        hair_o = add(SYS + 'hair/' + hair[0], 'Hair', material('hair', srgb(hair[1]), one(f'{SYS}hair/{hair[0]}/*diffuse.png'), dye=True, alpha=True, rough=.55))
    add(SYS + 'clothes/' + shoes, 'Clothes', material('shoes', tex=one(f'{SYS}clothes/{shoes}/*diffuse.png'), rough=.55))

    kind, colour = top
    col = srgb(colour)
    # trousers: the casual suit's own mesh below the waist, dyed
    suit = ('male_casualsuit04' if gender else 'female_casualsuit02') if kind != 'tshirt' else ('male_casualsuit02' if gender else 'female_sportsuit01')
    d = f'{SYS}clothes/{suit}'
    wide = (spec[3] - .5) * .025
    trousers = shell(body, rig, material('trousers', srgb(bottom), weave=.2, rough=.85), ('pelvis', 'thigh', 'calf', 'spine'), .012,
                     lambda p: .02 < p.z < hip + .11, soften=7, wrinkle=.0055, name='trousers', cuts=(.05, hip + .035),
                     loose=dict(thigh=(.09 + wide, .074 + wide), calf=(.072 + wide, .066)))
    worn.append(trousers)
    waist = hip + .02
    if kind == 'tshirt':
        worn.append(shell(body, rig, material('tee', col, weave=.1), ('pelvis', 'spine', 'clavicle', 'upperarm', 'thigh'), .022,
                          lambda p: waist - .1 < p.z < neck + .03, soften=9, wrinkle=.0045, cuts=(waist - .05, neck - .012), sleeve=.62, drape=.8, flare=hip,
                          loose=dict(upperarm=(.055, .05))))
    else:
        puff = dict(puffer=.034, rain=.024, jacket=.019, sweater=.016)[kind]
        cloth = material(kind, col, weave=.05 if kind in ('rain', 'puffer') else .2, rough=dict(puffer=.55, rain=.34, jacket=.8, sweater=.95)[kind])
        low = hip - dict(puffer=.05, rain=.11, jacket=.08, sweater=.01)[kind]
        coat = shell(body, rig, cloth, ('pelvis', 'spine', 'clavicle', 'upperarm', 'lowerarm', 'neck', 'thigh'), puff,
                     lambda p: low - .08 < p.z < neck + .05, soften=14, quilt=.008 if kind == 'puffer' else 0, wrinkle=.0038 if kind == 'puffer' else .007,
                     cuts=(low, neck + .008), trim=low + .045, drape=1.0, flare=hip, loose=dict(upperarm=(.073, .062), lowerarm=(.062, .046)))
        worn.append(coat)
        dark = material('trim', tuple(c * .28 for c in col), weave=.1)
        coat.data.materials.append(dark)
        for f in coat.data.polygons:
            c = f.center
            front = f.normal.y < -.3 and abs(c.x) < .007 and kind != 'sweater'
            if front or c.z < low + .045 or (kind == 'sweater' and c.z > neck - .03 and abs(c.x) < .1): f.material_index = 1
        # collar
        n = 24
        verts, faces = [], []
        for z, r in ((neck - .03, .08), (neck + .005, .07), (neck + .038, .066), (neck + .033, .058)):
            verts += [(math.sin(2 * math.pi * k / n) * r, head('neck_01').y - .006 - math.cos(2 * math.pi * k / n) * r * 1.04, z) for k in range(n)]
        for i in range(3):
            faces += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)]
        collar = new_object('collar', verts, faces, cloth)
        follow(collar, rig, 'spine_03'); worn.append(collar)

    if 'scarf' in extra:
        m = material('scarf', srgb(extra['scarf']), weave=.3, rough=.95)
        h = head('neck_01')
        for dz, r, thick in ((-.01, .083, .03), (.03, .075, .027)):
            bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, major_segments=28, minor_segments=10, location=(0, h.y - .014, neck + dz))
            o = bpy.context.object; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            for v in o.data.vertices: v.co += v.normal * mnoise.noise(v.co * 40) * .008
            o.data.materials.append(m)
            for f in o.data.polygons: f.use_smooth = True
            follow(o, rig, 'spine_03'); worn.append(o)
        bvh_y = h.y - .155
        verts, faces = [], []
        for i in range(8):
            t = i / 7
            z = neck - .02 - t * .34
            y = bvh_y - .012 * math.sin(t * 2.2) - (.03 if t > .15 else 0)
            for k, x in enumerate((.02, .06, .1)):
                verts.append((x + .012 * math.sin(t * 9), y - (.008 if k == 1 else 0), z))
        for i in range(7):
            faces += [(i * 3 + k, (i + 1) * 3 + k, (i + 1) * 3 + k + 1, i * 3 + k + 1) for k in range(2)]
        o = new_object('tail', verts, faces, m); follow(o, rig, 'spine_02'); worn.append(o)

    hat = 'beanie' if 'beanie' in extra else extra.get('hat')
    top_z = max(v.co.z for v in (hair_o or body).data.vertices)
    brow = crown - .082
    if hat in ('beanie', 'cap', 'sun'):
        c = srgb(extra.get('beanie', (196, 170, 120) if hat == 'sun' else (34, 44, 70)))
        m = material('hat', c, weave=.35 if hat == 'beanie' else .15, rough=.9)
        line = brow + (.004 if hat == 'beanie' else .014)
        cap = shell(body, rig, m, ('head',), .02 if hat == 'beanie' else .016, lambda p: p.z > line + max(0, p.y - head('head').y) * -.35, soften=2, wrinkle=.002, name='cap')
        worn.append(cap)
        hy = head('head').y
        if hat == 'cap':
            verts, faces = [], []
            for i, (r, z) in enumerate(((0, line + .012), (.075, line - .006))):
                for k in range(11):
                    a = math.radians(-60 + k * 12)
                    verts.append((math.sin(a) * (.085 + r * .25), hy - .02 - math.cos(a) * (.095 + r), z - (math.sin(a) ** 2) * .012))
            faces = [(k, k + 11, k + 12, k + 1) for k in range(10)]
            o = new_object('brim', verts, faces, m); follow(o, rig, 'head'); apply(o, 'SOLIDIFY', thickness=.008); worn.append(o)
        if hat == 'sun':
            n, verts, faces = 36, [], []
            for r, z in ((.098, line + .012), (.14, line + .004), (.185, line - .022)):
                verts += [(math.sin(2 * math.pi * k / n) * r, hy - .005 + math.cos(2 * math.pi * k / n) * r * 1.05, z + mnoise.noise(Vector((k * .4, r * 9, 0))) * .006) for k in range(n)]
            for i in range(2):
                faces += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)]
            o = new_object('brim', verts, faces, m); follow(o, rig, 'head'); apply(o, 'SOLIDIFY', thickness=.009); worn.append(o)
        if hair_o:
            bm = bmesh.new(); bm.from_mesh(hair_o.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > line - .005], context='VERTS')
            bm.to_mesh(hair_o.data); bm.free()
    elif hat:
        path = {'fedora': SYS + 'clothes/fedora01', 'newsboy': SRC + '/hats01/clothes/jujube_newsboy_cap', 'cloche': SRC + '/hats01/clothes/aethelraed_unraed_cloche_hat'}[hat]
        tex = one(path + '/*diffuse.png') or one(path + '/*.png')
        hc = dict(fedora=(96, 70, 48), newsboy=(84, 80, 74), cloche=(58, 40, 66))[hat]
        o = add(path, 'Clothes', material('hat', srgb(hc), tex if hat != 'fedora' else None, dye=True, weave=.15))
        if hair_o:
            zs = sorted(v.co.z for v in o.data.vertices); brim = zs[int(len(zs) * .12)]
            bm = bmesh.new(); bm.from_mesh(hair_o.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > brim + .012], context='VERTS')
            bm.to_mesh(hair_o.data); bm.free()
    if extra.get('glasses'):
        add(SRC + '/glasses01/clothes/spamrakuen_tbm_glasses_frames_01', 'Clothes', material('frames', (.03, .022, .018), rough=.3))

    # skin: drop helpers and whatever a garment hides
    groups = {g.index: g.name for g in body.vertex_groups}
    bones = {b.name for b in rig.data.bones}
    hands_z = head('hand_l').z
    gone = []
    low_neck = neck - .09 if kind != 'tshirt' else neck - .15
    for v in body.data.vertices:
        names = [(groups[g.group], g.weight) for g in v.groups]
        d = max(((n, w) for n, w in names if n in bones), key=lambda t: t[1], default=('', 0))[0].split('_')[0]
        covered = d in ('pelvis', 'thigh', 'calf', 'foot', 'ball', 'spine', 'clavicle') and v.co.z < low_neck
        covered |= kind != 'tshirt' and d in ('upperarm', 'lowerarm')
        covered |= any(n.startswith('Delete.') and w > 0 for n, w in names)
        if covered or not any(n == 'body' and w > 0 for n, w in names): gone.append(v.index)
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context='VERTS')
    bm.to_mesh(body.data); bm.free()
    for m in list(body.modifiers):
        if m.type != 'ARMATURE': body.modifiers.remove(m)
    body.data.materials.clear()
    body.data.materials.append(material('skin', tex=one(sdir + '/*.png'), rough=.55))
    for f in body.data.polygons: f.use_smooth = True; f.material_index = 0
    return [body, *worn]

def expressions(body, spec):
    """Shape keys for a grin and a shout, loaded before the helper geometry goes."""
    units = os.path.join(os.path.dirname(sys.modules['bl_ext.user_default.mpfb'].__file__), 'data', 'targets', 'expression', 'units', 'african' if spec[5][2] > .5 else 'asian' if spec[5][0] > .5 else 'caucasian')
    for name in ('mouth-open', 'mouth-corner-puller'):
        TargetService.load_target(body, os.path.join(units, name + '.target.gz'), weight=0, name=name)

def umbrella(rig, colour):
    """Canopy and shaft in the right fist; built round the origin, placed per pose."""
    n, verts, faces = 40, [(0, 0, .19)], []
    for r, z in ((.19, .165), (.36, .1), (.49, 0)):
        verts += [(math.sin(2 * math.pi * k / n) * r * (1 - (.035 if k % 5 else 0) * (r > .4)), math.cos(2 * math.pi * k / n) * r, z - (.03 * math.sin((k % 5) / 5 * math.pi) if r > .4 else 0)) for k in range(n)]
    faces += [(0, 1 + (k + 1) % n, 1 + k) for k in range(n)]
    for i in range(2):
        a, b = 1 + i * n, 1 + (i + 1) * n
        faces += [(a + k, a + (k + 1) % n, b + (k + 1) % n, b + k) for k in range(n)]
    canopy = new_object('canopy', verts, faces, material('umbrella', srgb(colour), weave=.05, rough=.45), smooth=False)
    bpy.ops.mesh.primitive_cylinder_add(radius=.009, depth=.86, location=(0, 0, -.22))
    shaft = bpy.context.object
    shaft.data.materials.append(material('shaft', (.25, .25, .26), rough=.3))
    return canopy, shaft

# ------------------------------------------------------------------- the poses
def pose(rig, frame, spec, rnd, hand_parts):
    for pb in rig.pose.bones: pb.matrix_basis.identity()
    bpy.context.view_layer.update()
    extra = spec[-2]
    j = lambda s=.03: rnd.uniform(-s, s)
    # weight on one leg, a tilted head: nobody stands like a mannequin
    lean = rnd.choice((-1, 1))
    aim(rig, 'spine_01', (lean * .03, .01, 1))
    aim(rig, 'spine_03', (-lean * .02, -.02 if frame == 1 else .02, 1))
    aim(rig, 'head', (j(.1) + (.0), (-.12 if frame == 1 else (.14 if frame > 1 else 0)) + j(.05), 1))
    for s, sx in (('l', 1), ('r', -1)):
        aim(rig, f'thigh_{s}', (sx * (.02 + (.05 if sx == lean else 0)) + j(.02), j(.03), -1))
        aim(rig, f'calf_{s}', (sx * .015, .03, -1))
        aim(rig, f'foot_{s}', (sx * .18, -1, -.55))
    turn(rig, 'spine_02', j(.16))
    turn(rig, 'head', j(.3))
    bpy.context.view_layer.update()
    sh = {s: rig.pose.bones[f'upperarm_{s}'].head.copy() for s in 'lr'}
    holds = 'umbrella' in extra
    style = rnd.random()
    front = (0, -1, 0)
    for s, sx in (('l', 1), ('r', -1)):
        S = sh[s]
        inward = (-sx, 0, 0)
        if holds and s == 'r':
            reach(rig, s, (-.2, S.y - .2, S.z - .2), (-1, .5, -.6))
            hand(rig, s, (.55, -.75, .25), (.7, .6, 0), 1.35)
        elif frame == 0:
            if style < .2 and not holds:          # hands clasped in front
                reach(rig, s, (sx * .035, S.y - .22, S.z - .42 + (.02 if s == 'l' else 0)), (sx, .2, -.3))
                hand(rig, s, (-sx * .7, -.2, -.55), (-sx * .2, 1, .2), .7)
            elif style < .45 and sx == lean:      # hand on hip
                reach(rig, s, (sx * .25, S.y + .02, rig.data.bones['pelvis'].head_local.z + .08), (sx, .3, 0))
                hand(rig, s, (-sx * .35, -.45, -.8), inward, .45)
            else:
                reach(rig, s, (S.x + sx * (.085 + j()), S.y - .04 + j(), S.z - .53), (sx * .4, 1, 0))
                hand(rig, s, (sx * .04, -.12, -1), inward, .35)
        elif frame == 1:
            if holds:                             # waves with the free hand instead
                reach(rig, s, (S.x + sx * .3, S.y - .14, S.z + .02), (sx, .2, -.8))
                hand(rig, s, (sx * .15, -.1, 1), front, .12)
            else:                                 # clapping: palms together, fingers up and away
                reach(rig, s, (sx * .045, S.y - .28, S.z - .2), (sx, .15, -.8))
                hand(rig, s, (-sx * .22, -.45, .86), inward, .06)
        elif frame == 2:
            out = .4 if holds else .17 + j(.08)
            reach(rig, s, (S.x + sx * out, S.y - .12 + j(), S.z + (.28 if holds else .47) + j()), (sx, .1, -.2))
            hand(rig, s, (sx * .1 + j(.1), -.1, 1), front, .15 if style < .6 else 1.15)
        else:
            if holds or s == ('l' if lean > 0 else 'r'):
                reach(rig, s, (S.x + sx * (.34 if holds else .06), S.y - .18, S.z + (.34 if holds else .5)), (sx, .2, -.2))
                hand(rig, s, (j(.2), -.2, 1), front, 1.25)
            else:
                reach(rig, s, (S.x + sx * .24, S.y - .22, S.z + .06), (sx * .7, .3, -1))
                hand(rig, s, (sx * .2, -.35, 1), front, .9)
    bpy.context.view_layer.update()
    if holds:
        h = rig.pose.bones['hand_r']
        grip = h.head + (h.tail - h.head).normalized() * .075
        head = rig.pose.bones['head'].tail
        canopy, shaft = hand_parts
        top = Vector((-.13, grip.y + .06, head.z + .17))
        axis = (top - grip).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(axis).to_matrix().to_4x4()
        canopy.matrix_world = Matrix.Translation(top - axis * .05) @ rot
        shaft.matrix_world = Matrix.Translation(grip + axis * ((top - grip).length - .02 - .43 + .22)) @ rot
        shaft.scale = (1, 1, max(1.0, ((top - grip).length + .12) / .86))

# ------------------------------------------------------------------- the camera
def studio():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.8, .83, .86, 1); bg.inputs[1].default_value = .75
    sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 1.7; sun.angle = math.radians(40); sun.color = (1, .97, .93)
    o = bpy.data.objects.new('s', sun); sc.collection.objects.link(o); o.rotation_euler = (math.radians(48), 0, math.radians(-25))
    dist = 9.0
    cam = bpy.data.cameras.new('c'); c = bpy.data.objects.new('c', cam); sc.collection.objects.link(c); sc.camera = c
    eye = 1.42
    c.location = (0, -dist, eye); c.rotation_euler = (math.radians(90), 0, 0)
    cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24
    cam.lens = 24 * dist / SPAN
    cam.shift_y = (FLOOR + SPAN / 2 - eye) / SPAN

def normal_materials(objs):
    """Same silhouettes, but every surface shines its camera-space normal."""
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        bsdf = nt.nodes.get('Principled BSDF')
        if bsdf is None: continue
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        src = bsdf.inputs['Normal'].links[0].from_socket if bsdf.inputs['Normal'].links else geo.outputs['Normal']
        # the camera looks along +Y, so: right = X, up = Z, towards the viewer = -Y
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(src, sep.inputs[0])
        neg = nt.nodes.new('ShaderNodeMath'); neg.operation = 'MULTIPLY'; neg.inputs[1].default_value = -1; nt.links.new(sep.outputs['Y'], neg.inputs[0])
        com = nt.nodes.new('ShaderNodeCombineXYZ')
        nt.links.new(sep.outputs['X'], com.inputs['X']); nt.links.new(sep.outputs['Z'], com.inputs['Y']); nt.links.new(neg.outputs[0], com.inputs['Z'])
        enc = nt.nodes.new('ShaderNodeVectorMath'); enc.operation = 'MULTIPLY_ADD'
        enc.inputs[1].default_value = (.5, .5, .5); enc.inputs[2].default_value = (.5, .5, .5)
        nt.links.new(com.outputs[0], enc.inputs[0])
        em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(enc.outputs[0], em.inputs['Color'])
        shader = em.outputs[0]
        if bsdf.inputs['Alpha'].links:
            tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
            nt.links.new(bsdf.inputs['Alpha'].links[0].from_socket, mix.inputs[0])
            nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(shader, mix.inputs[2])
            shader = mix.outputs[0]
        nt.links.new(shader, out.inputs['Surface'])

def person(i):
    spec = PEOPLE[i]
    gender, age, muscle, weight, height, race = spec[:6]
    rnd = random.Random(100 + i); random.seed(100 + i)
    bpy.ops.wm.read_homefile(use_empty=True)
    body = HumanService.create_human(macro_detail_dict=dict(gender=float(gender), age=age, muscle=muscle, weight=weight, proportions=rnd.uniform(.4, .7), height=height, cupsize=.5, firmness=.5,
                                                            race=dict(asian=race[0], caucasian=race[1], african=race[2])), feet_on_ground=True)
    TargetService.bake_targets(body)
    rig = HumanService.add_builtin_rig(body, 'game_engine')
    bpy.context.view_layer.objects.active = body
    expressions(body, spec)
    dress(body, rig, spec, rnd)
    held = umbrella(rig, spec[-2]['umbrella']) if 'umbrella' in spec[-2] else None
    studio()
    sc = bpy.context.scene
    states, faces = [], []
    for f in range(4):
        pose(rig, f, spec, random.Random(200 + i), held)
        faces.append(((0, .35), (0, .1), (.3, .85), (.45, .6))[f])
        states.append(({pb.name: pb.matrix_basis.copy() for pb in rig.pose.bones}, [o.matrix_world.copy() for o in held] if held else None, held[1].scale.copy() if held else None))
    for kind in ('colour', 'normal'):
        if kind == 'normal':
            normal_materials(sc.objects)
            sc.view_settings.view_transform = 'Raw'; sc.cycles.samples = 8; sc.cycles.use_denoising = False
        else:
            sc.view_settings.view_transform = 'Standard'; sc.cycles.samples = 20
        for f, (bones, mats, scale) in enumerate(states):
            for n, m in bones.items(): rig.pose.bones[n].matrix_basis = m
            keys = body.data.shape_keys.key_blocks
            keys['mouth-open'].value, keys['mouth-corner-puller'].value = faces[f]
            if held:
                for o, m in zip(held, mats): o.matrix_world = m
            sc.render.filepath = f'{OUT}/{i:02d}_{f}_{kind}.png'
            bpy.ops.render.render(write_still=True)
    with open(f'{OUT}/{i:02d}.json', 'w') as fh: json.dump(dict(tags=spec[-1]), fh)
    print('person', i, 'done')

for i in (ONLY or range(len(PEOPLE))): person(i)
