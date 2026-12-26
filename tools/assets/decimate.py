# Runs inside Blender: import a glTF, join it, make two decimated copies, export one compact GLB.
import json, sys
import bpy

for job in json.load(open(sys.argv[-1])):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=job['src'])
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = world
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    base = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # weld scan seams so decimation does not tear them
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode='OBJECT')
    # stand it on the ground, centred
    co = [v.co for v in base.data.vertices]
    lo = [min(c[i] for c in co) for i in range(3)]
    hi = [max(c[i] for c in co) for i in range(3)]
    for v in base.data.vertices:
        v.co.x -= (lo[0] + hi[0]) / 2
        v.co.y -= (lo[1] + hi[1]) / 2
        v.co.z -= lo[2]
    for img in bpy.data.images:
        if img.size[0] > job['tex']:
            img.scale(job['tex'], job['tex'] * img.size[1] // img.size[0])
    made = []
    for i, target in enumerate(job['lods']):
        o = base.copy()
        o.data = base.data.copy()
        bpy.context.collection.objects.link(o)
        o.name = f'lod{i}'
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if tris > target:
            m = o.modifiers.new('d', 'DECIMATE')
            m.ratio = target / tris
            m.use_collapse_triangulate = True
        made.append(o)
    bpy.data.objects.remove(base)
    bpy.ops.export_scene.gltf(filepath=job['out'], export_format='GLB', export_apply=True,
                              export_image_format='WEBP', export_image_quality=80, export_materials='EXPORT')
