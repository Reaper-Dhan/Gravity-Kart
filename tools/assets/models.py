#!/usr/bin/env python3
"""Fetch CC0 scanned models from Poly Haven and pack each into public/assets/props/<name>.glb
with two levels of detail (lod0, lod1) sharing one material. Needs Blender (decimate.py)."""
import json, os, pathlib, subprocess, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from fetch import ASSETS, CACHE, files, get

BLENDER = pathlib.Path.home() / '.cache/hollow-six-assets/blender/blender'
# name: (polyhaven id, lod0 triangles, lod1 triangles, texture size)
MODELS = {
    'boulder': ('boulder_01', 1400, 220, 1024),
    'boulder_desert': ('namaqualand_boulder_02', 1400, 220, 1024),
    'rock_slab': ('rock_07', 700, 140, 512),
    'rock_face': ('rock_face_01', 2200, 400, 1024),
    'rock_face_b': ('rock_face_02', 2200, 400, 1024),
    'cliff_desert': ('namaqualand_cliff_01', 3200, 600, 1024),
    'stump': ('tree_stump_01', 900, 200, 512),
    'log': ('dead_tree_trunk', 900, 200, 512),
    'barrel': ('Barrel_02', 600, 160, 512),
    'crate': ('wooden_crate_02', 300, 60, 512),
    'buoy': ('lateral_sea_marker', 900, 200, 512),
}


def source(asset):
    g = files(asset)['gltf']['1k']['gltf']
    base = CACHE / 'models' / asset
    main = get(g['url'], base / g['url'].rsplit('/', 1)[1])
    for rel, item in g.get('include', {}).items():
        get(item['url'], base / rel)
    return main


if __name__ == '__main__':
    out = ASSETS / 'props'
    out.mkdir(parents=True, exist_ok=True)
    want = sys.argv[1:] or [n for n in MODELS if not (out / f'{n}.glb').exists()]
    jobs = [{'src': str(source(MODELS[n][0])), 'out': str(out / f'{n}.glb'), 'lods': MODELS[n][1:3], 'tex': MODELS[n][3]} for n in want]
    if jobs:
        spec = CACHE / 'jobs.json'
        spec.write_text(json.dumps(jobs))
        subprocess.run(['flock', '/tmp/gravity-kart-blender.lock', str(BLENDER), '-b', '--factory-startup', '-P',
                        str(pathlib.Path(__file__).with_name('decimate.py')), '--', str(spec)], check=True, stdout=subprocess.DEVNULL)
    path = ASSETS / 'CREDITS.md'
    old = path.read_text()
    with path.open('a') as f:
        for n, m in MODELS.items():
            line = f'- props/{n}.glb — https://polyhaven.com/a/{m[0]} — CC0\n'
            if line not in old:
                f.write(line)
    for n in want:
        print(n, round(os.path.getsize(out / f'{n}.glb') / 1e3), 'kB')
