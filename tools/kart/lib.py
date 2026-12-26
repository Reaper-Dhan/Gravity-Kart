"""Mesh building blocks, ambient occlusion and a small quantised GLB writer for the kart models.
Everything is authored in game axes: +Y up, +Z forward, right is -X, ground at y = -0.36."""
import json, math, random, struct
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

PAINT, STEEL, ALU, POWDER, RUBBER, PLY, HARDWOOD, LEATHER, RUST, CARBON, CLOTH, BLACKLEATHER, BRASS, VISOR, BURLAP, PLASTIC = range(16)
TILE = [.6, .4, .5, .3, .25, .7, .6, .3, .8, .13, .28, .22, .3, .6, .2, .3]     # metres per texture repeat
GROUND = -.36
V = Vector

def v3(p): return p if isinstance(p, Vector) else Vector(p)

class Mesh:
    """Polygon soup with per-face material and uv, per-vertex edge wear, and a bone."""
    def __init__(self):
        self.verts, self.edge, self.bone, self.faces, self.mats, self.uvs = [], [], [], [], [], []

    def add(self, verts, faces, layer, tint=0, bone=0, edge=None, uvs=None, mats=None):
        base = len(self.verts)
        self.verts += [v3(p) for p in verts]
        self.edge += list(edge) if edge is not None else [0.0] * len(verts)
        self.bone += [bone] * len(verts)
        for i, f in enumerate(faces):
            self.faces.append([base + j for j in f])
            l, t = mats[i] if mats else (layer, tint)
            self.mats.append((l, t))
            if uvs is None:
                p = [self.verts[base + j] for j in f]
                n = Vector((0, 0, 0))
                for a, b in zip(p, p[1:] + p[:1]): n += a.cross(b)
                ax = max(range(3), key=lambda k: abs(n[k]))
                u, w = ((2, 1), (0, 2), (0, 1))[ax]
                self.uvs.append([(q[u] / TILE[l], q[w] / TILE[l]) for q in p])
            else:
                self.uvs.append([(a / TILE[l], b / TILE[l]) for a, b in uvs[i]])

    # ---------------------------------------------------------------- generators
    def box(self, size, at, layer, tint=0, bone=0, bevel=.008, seg=2, rot=None, cell=.14, shape=None):
        """Bevelled box. shape(x, y, z) -> point lets a caller taper or bend it (unit coords -.5..5 times size)."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        for ax in range(3):
            n = int(size[ax] / cell) if bevel > 0 else 0     # coarse levels need no grid
            if n:
                for k in range(1, n + 1):
                    co = [0, 0, 0]; no = [0, 0, 0]; co[ax] = -size[ax] / 2 + size[ax] * k / (n + 1); no[ax] = 1
                    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
        worn = set()
        if bevel > 0 and seg > 0:
            sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1]
            r = bmesh.ops.bevel(bm, geom=sharp, offset=min(bevel, min(size) * .45), segments=seg, affect='EDGES', profile=.5, clamp_overlap=True)
            bf = set(r['faces'])
            worn = {v for f in bf for v in f.verts if all(g in bf for g in v.link_faces)}
        M = Matrix.Translation(at) @ (rot.to_4x4() if rot else Matrix())
        bm.verts.index_update()
        verts, edge = [], []
        for v in bm.verts:
            p = v.co.copy()
            if shape: p = V(shape(*p))
            verts.append(M @ p); edge.append(1.0 if v in worn else 0.0)
        faces = [[v.index for v in f.verts] for f in bm.faces]
        bm.free()
        self.add(verts, faces, layer, tint, bone, edge)

    def tube(self, pts, r, layer, tint=0, bone=0, sides=8, bend=.05, caps=True, weld=None, bend_steps=4, closed=False):
        """Round bar along a polyline with filleted corners. weld=(a, b): weld bead a / b metres in from each end."""
        pts = [v3(p) for p in pts]
        path = [pts[0]] if not closed else []
        idx = range(len(pts)) if closed else range(1, len(pts) - 1)
        for i in idx:
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
            d = min(bend, (b - a).length * .5, (c - b).length * .5)
            if d <= 1e-4 or bend_steps < 1: path.append(b); continue
            p0, p2 = b + (a - b).normalized() * d, b + (c - b).normalized() * d
            for k in range(bend_steps + 1):
                t = k / bend_steps
                path.append(p0.lerp(b, t).lerp(b.lerp(p2, t), t))
        if not closed: path.append(pts[-1])
        clean = [path[0]]
        for p in path[1:]:
            if (p - clean[-1]).length > 1e-4: clean.append(p)
        path = clean
        n = len(path)
        tan = []
        for i in range(n):
            a = path[i - 1] if i > 0 or closed else path[0]
            b = path[(i + 1) % n] if i < n - 1 or closed else path[-1]
            tan.append((b - a).normalized())
        up = V((0, 1, 0)) if abs(tan[0].y) < .9 else V((1, 0, 0))
        side = tan[0].cross(up).normalized()
        verts, uvs_len, s = [], [], 0.0
        for i in range(n):
            if i:
                side = tan[i - 1].rotation_difference(tan[i]) @ side
                s += (path[i] - path[i - 1]).length
            side = (side - tan[i] * side.dot(tan[i])).normalized()
            other = tan[i].cross(side)
            rr = r(i / max(n - 1, 1)) if callable(r) else r
            for k in range(sides):
                a = 2 * math.pi * k / sides
                verts.append(path[i] + (side * math.cos(a) + other * math.sin(a)) * rr)
            uvs_len.append(s)
        faces, uvs = [], []
        rc = (r(0) if callable(r) else r) * 2 * math.pi
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            for k in range(sides):
                l = (k + 1) % sides
                faces.append([i * sides + k, i * sides + l, j * sides + l, j * sides + k])
                s0, s1 = uvs_len[i], uvs_len[j] if j else s
                uvs.append([(s0, rc * k / sides), (s0, rc * (k + 1) / sides), (s1, rc * (k + 1) / sides), (s1, rc * k / sides)])
        if caps and not closed:
            for ring, rev in ((0, True), (n - 1, False)):
                f = [ring * sides + k for k in range(sides)]
                faces.append(f[::-1] if rev else f)
                uvs.append([(0, 0)] * sides)
        self.add(verts, faces, layer, tint, bone, uvs=uvs)
        if weld:
            for end, d in zip((0, 1), weld):
                if d is None: continue
                p, q = (pts[0], pts[1]) if end == 0 else (pts[-1], pts[-2])
                axis = (q - p).normalized()
                self.weld(p + axis * d, axis, (r(0) if callable(r) else r) * 1.02, bone)

    def weld(self, at, axis, r, bone=0, segs=14, bead=.0048):
        """A lumpy fillet ring."""
        axis = v3(axis).normalized()
        a = axis.orthogonal().normalized(); b = axis.cross(a)
        rnd = random.Random(int((at[0] * 977 + at[1] * 331 + at[2] * 131) * 1000))
        verts, faces = [], []
        for i in range(segs):
            t = 2 * math.pi * i / segs
            d = a * math.cos(t) + b * math.sin(t)
            h = bead * rnd.uniform(.75, 1.35); shift = axis * rnd.uniform(-.0015, .0015)
            c = v3(at) + d * r + shift
            verts += [c - axis * h * 1.2, c + d * h * .9, c + axis * h * 1.2]
        for i in range(segs):
            j = (i + 1) % segs
            for k in range(2): faces.append([i * 3 + k, i * 3 + k + 1, j * 3 + k + 1, j * 3 + k])
        self.add(verts, faces, STEEL, 0, bone, [.3] * len(verts))

    def lathe(self, profile, at, axis, layer, tint=0, bone=0, segs=24, mats=None, radial=None, closed=False):
        """profile: (radius, height along axis) pairs. radial(angle, i) -> radius multiplier."""
        axis = v3(axis).normalized()
        a = axis.orthogonal().normalized(); b = axis.cross(a)
        n = len(profile)
        verts, faces, fm = [], [], []
        for k in range(segs):
            t = 2 * math.pi * k / segs
            d = a * math.cos(t) + b * math.sin(t)
            for i, (r, h) in enumerate(profile):
                rr = r * (radial(k, i) if radial else 1)
                verts.append(v3(at) + d * rr + axis * h)
        for k in range(segs):
            j = (k + 1) % segs
            for i in range(n if closed else n - 1):
                q = (i + 1) % n
                faces.append([k * n + i, j * n + i, j * n + q, k * n + q])
                fm.append(mats[i] if mats else (layer, tint))
        self.add(verts, faces, layer, tint, bone, mats=fm)

    def loft(self, rings, layer, tint=0, bone=0, mat=None, closed=True, cap=(False, False), flip=False):
        """Skin over rings of equal length. mat(i, k) -> (layer, tint) | None to leave a hole."""
        m = len(rings[0])
        verts = [p for ring in rings for p in ring]
        faces, fm = [], []
        for i in range(len(rings) - 1):
            for k in range(m if closed else m - 1):
                l = (k + 1) % m
                got = mat(i, k) if mat else (layer, tint)
                if got is None: continue
                f = [i * m + k, i * m + l, (i + 1) * m + l, (i + 1) * m + k]
                faces.append(f[::-1] if flip else f); fm.append(got)
        for end, want in zip((0, len(rings) - 1), cap):
            if want:
                f = [end * m + k for k in range(m)]
                faces.append(f[::-1] if end == 0 else f); fm.append((layer, tint) if want is True else want)
        self.add(verts, faces, layer, tint, bone, mats=fm)

    def prism(self, outline, depth, layer, tint=0, bone=0, bevel=.004, seg=1, to=None, cell=0):
        """Flat plate: outline in (u, v), extruded along w. to(u, v, w) -> point."""
        bm = bmesh.new()
        vs = [bm.verts.new((u, v, 0)) for u, v in outline]
        f = bm.faces.new(vs)
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(bm, vec=(0, 0, depth), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        worn = set()
        if bevel > 0 and seg > 0:
            sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .9]
            r = bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=seg, affect='EDGES', profile=.5, clamp_overlap=True)
            bf = set(r['faces'])
            worn = {v for f in bf for v in f.verts if all(g in bf for g in v.link_faces)} if seg > 1 else set()
        bm.verts.index_update()
        verts = [V(to(v.co.x, v.co.y, v.co.z - depth / 2)) for v in bm.verts]
        edge = [1.0 if v in worn else 0.0 for v in bm.verts]
        faces = [[v.index for v in f.verts] for f in bm.faces]
        bm.free()
        # a mirroring map turns the plate inside out
        o = V(to(0, 0, 0))
        if (V(to(1, 0, 0)) - o).cross(V(to(0, 1, 0)) - o).dot(V(to(0, 0, 1)) - o) < 0: faces = [f[::-1] for f in faces]
        self.add(verts, faces, layer, tint, bone, edge)

    def bolt(self, at, n, r=.009, bone=0, layer=STEEL, washer=True):
        n = v3(n).normalized()
        if washer: self.lathe([(r * 1.7, 0), (r * 1.6, r * .25), (r * .9, r * .28)], at, n, layer, 0, bone, segs=10)
        self.lathe([(r, r * .2), (r, r * .85), (r * .8, r), (0, r)], at, n, layer, 0, bone, segs=6)

    def rivet(self, at, n, r=.0075, layer=ALU, bone=0, tint=0):
        self.lathe([(r, -.001), (r * .7, r * .58), (0, r * .78)], at, v3(n), layer, tint, bone, segs=5)

    def transform(self, M, mirror=False):
        self.verts = [M @ p for p in self.verts]
        if mirror:
            self.faces = [f[::-1] for f in self.faces]; self.uvs = [u[::-1] for u in self.uvs]

    def merge(self, other):
        base = len(self.verts)
        self.verts += other.verts; self.edge += other.edge; self.bone += other.bone; self.mats += other.mats; self.uvs += other.uvs
        self.faces += [[base + j for j in f] for f in other.faces]

# -------------------------------------------------------------------- finishing
def finish(mesh, smooth_angle=48):
    """Triangles with area-weighted split normals, deduplicated corners -> dict of arrays."""
    cos = math.cos(math.radians(smooth_angle))
    fn = []
    for f in mesh.faces:
        p = [mesh.verts[i] for i in f]
        n = V((0, 0, 0))
        for a, b in zip(p, p[1:] + p[:1]): n += a.cross(b)
        fn.append(n)                      # length = twice the area
    weld = {}
    keys = [weld.setdefault((round(p.x, 5), round(p.y, 5), round(p.z, 5), b), len(weld)) for p, b in zip(mesh.verts, mesh.bone)]
    around = {}
    for fi, f in enumerate(mesh.faces):
        for i in f: around.setdefault(keys[i], []).append(fi)
    unit = [n.normalized() for n in fn]
    seen, P, N, UV, D, B, T = {}, [], [], [], [], [], []
    for fi, f in enumerate(mesh.faces):
        corner = []
        for ci, i in enumerate(f):
            nn = V((0, 0, 0))
            for other in around[keys[i]]:
                if unit[other].dot(unit[fi]) >= cos: nn += fn[other]
            nn = nn.normalized() if nn.length > 1e-12 else unit[fi]
            p = mesh.verts[i]; uv = mesh.uvs[fi][ci]; l, t = mesh.mats[fi]
            u = (round(uv[0] * 128), round(uv[1] * 128))
            key = (keys[i], round(nn.x * 40), round(nn.y * 40), round(nn.z * 40), u, l, t)
            j = seen.get(key)
            if j is None:
                j = seen[key] = len(P)
                P.append(p); N.append(nn); UV.append(uv); D.append([l, 255, int(mesh.edge[i] * 255), t]); B.append(mesh.bone[i])
            corner.append(j)
        if len(corner) == 4:
            a, b, c, d = corner
            if (P[a] - P[c]).length <= (P[b] - P[d]).length: T += [(a, b, c), (a, c, d)]
            else: T += [(a, b, d), (b, c, d)]
        elif len(corner) == 3: T.append(tuple(corner))
        else:
            from mathutils.geometry import tessellate_polygon
            flat = [[P[j] for j in corner]]
            for a, b, c in tessellate_polygon(flat):
                t = (corner[a], corner[b], corner[c])
                if (P[t[1]] - P[t[0]]).cross(P[t[2]] - P[t[0]]).dot(unit[fi]) < 0: t = t[::-1]
                T.append(t)
    T = [t for t in T if len(set(t)) == 3]
    uv = np.array(UV, np.float64).reshape(-1, 2)
    return dict(P=np.array([tuple(p) for p in P], np.float32).reshape(-1, 3), N=np.array([tuple(n) for n in N], np.float32).reshape(-1, 3),
                UV=uv, D=np.array(D, np.uint8).reshape(-1, 4), B=np.array(B, np.uint8), T=np.array(T, np.uint32).reshape(-1, 3))

def occlusion(parts, rays=28, reach=.32, floor=GROUND):
    """Bakes ambient occlusion of all parts together into D[:,1]."""
    verts, tris, base = [], [], 0
    for a in parts:
        verts += a['P'].tolist(); tris += (a['T'] + base).tolist(); base += len(a['P'])
    if floor is not None:
        verts += [[-3, floor, -3], [3, floor, -3], [3, floor, 3], [-3, floor, 3]]
        tris += [[base, base + 2, base + 1], [base, base + 3, base + 2]]
    tree = BVHTree.FromPolygons(verts, tris)
    rnd = random.Random(3)
    dirs = []
    for i in range(rays):
        u, t = (i + .5) / rays, i * 2.39996323
        r = math.sqrt(u)
        dirs.append((r * math.cos(t), r * math.sin(t), math.sqrt(1 - u)))
    cache = {}
    for a in parts:
        for i, (p, n) in enumerate(zip(a['P'].tolist(), a['N'].tolist())):
            key = (round(p[0], 3), round(p[1], 3), round(p[2], 3), round(n[0], 1), round(n[1], 1), round(n[2], 1))
            got = cache.get(key)
            if got is None:
                n = V(n); t = n.orthogonal().normalized(); b = n.cross(t)
                o = V(p) + n * .006
                hit = 0.0
                for x, y, z in dirs:
                    h = tree.ray_cast(o, t * x + b * y + n * z, reach)
                    if h[0] is not None: hit += 1 - (h[3] / reach) * .6
                got = cache[key] = int(255 * max(0.0, 1 - hit / rays))
            a['D'][i, 1] = got

# -------------------------------------------------------------------------- GLB
class Glb:
    def __init__(self):
        self.bin = bytearray()
        self.j = dict(asset={'version': '2.0'}, scene=0, scenes=[{'nodes': []}], nodes=[], meshes=[], accessors=[], bufferViews=[],
                      extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])

    def _acc(self, arr, ctype, type_, normalized=False, stride=None, target=34962, mm=False):
        while len(self.bin) % 4: self.bin.append(0)
        view = dict(buffer=0, byteOffset=len(self.bin), byteLength=arr.nbytes, target=target)
        if stride: view['byteStride'] = stride
        self.bin += arr.tobytes()
        self.j['bufferViews'].append(view)
        a = dict(bufferView=len(self.j['bufferViews']) - 1, componentType=ctype, count=len(arr) if arr.ndim > 1 or type_ != 'SCALAR' else arr.size, type=type_)
        if normalized: a['normalized'] = True
        if mm:
            a['min'] = (arr[:, :3].min(0) / 32767).tolist(); a['max'] = (arr[:, :3].max(0) / 32767).tolist()
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1

    def mesh(self, name, a, extra=None):
        """extra: more uint8x4 attributes, e.g. skin joints / weights."""
        n = len(a['P'])
        pos = np.zeros((n, 4), np.int16); pos[:, :3] = np.round(np.clip(a['P'] / 4, -1, 1) * 32767)
        nrm = np.zeros((n, 4), np.int8); nrm[:, :3] = np.round(a['N'] * 127)
        uv = np.round(np.clip(a['UV'] * 256, -32767, 32767)).astype(np.int16)
        at = dict(POSITION=self._acc(pos, 5122, 'VEC3', True, 8, mm=True), NORMAL=self._acc(nrm, 5120, 'VEC3', True, 4),
                  TEXCOORD_0=self._acc(uv, 5122, 'VEC2', False, 4), _DATA=self._acc(a['D'], 5121, 'VEC4', False, 4))
        for k, arr in (extra or {}).items(): at[k] = self._acc(arr, 5121, 'VEC4', False, 4)
        big = n > 65535
        idx = a['T'].astype(np.uint32 if big else np.uint16).ravel()
        ind = self._acc(idx, 5125 if big else 5123, 'SCALAR', target=34963)
        self.j['meshes'].append({'name': name, 'primitives': [{'attributes': at, 'indices': ind}]})
        self.j['nodes'].append({'name': name, 'mesh': len(self.j['meshes']) - 1})
        self.j['scenes'][0]['nodes'].append(len(self.j['nodes']) - 1)

    def save(self, path, extras):
        self.j['scenes'][0]['extras'] = extras
        while len(self.bin) % 4: self.bin.append(0)
        self.j['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(self.j, separators=(',', ':')).encode()
        js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(self.bin)))
            f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
            f.write(struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin))

def rigid(a):
    """One bone per vertex as skin attributes."""
    n = len(a['P'])
    j = np.zeros((n, 4), np.uint8); j[:, 0] = a['B']
    w = np.zeros((n, 4), np.uint8); w[:, 0] = 255
    return {'_JOINT': j, '_WEIGHT': w}

def rounded(v, nd=4): return [round(float(x), nd) for x in v]
