"""blender --background --factory-startup --python scripts/prepare_model.py -- <G63 AMG.fbx> <out.glb> <ao.png>
Чистит исходник: оставляет внешний вид, сводит материалы к короткому списку, центрирует колёса, длина 4.87 м."""
import bpy, sys, re, os
from mathutils import Matrix, Vector

src, out, ao_png = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)

KEEP = re.compile(r'_wheel_|AMG_(front|rear)_?(wide|bam)|AMG_(grill|hood|logo|running|sparetire|tailgate|wheels)|brabus_front|brabus_tail'
                  r'|class_body_AMG|doorglass|(FL|FR)_door_AMG|(RL|RR)_door$|fender_[LR]_AMG|fendersignal|headlight|innerfender|mirror'
                  r'|quarterglass|sidepipe|signal_[LR]_AMG|sunroof_glass|tailgateglass|taillight|windshield|Object_4|plate|class_frame$|class_underbody$')
CABIN = re.compile(r'AMG_interior|AMG_driver_seat|AMG_passanger_seat|AMG_rear_seats|class_[FR][LR]_doorpanel$|steeringwheel_AMG|shifter|signalstalk')
WINDOW = re.compile(r'windshield|doorglass|quarterglass|tailgateglass|sunroof_glass')
RULES = [
    (CABIN.pattern, r'silver|carbon|chrome|badge|logo|symbols|belt|red', 'cabin_trim'),
    (CABIN.pattern, r'.', 'cabin'),
    (WINDOW.pattern, r'glass', 'window'),  # (объект, исходный материал) -> наш материал, первое совпадение
    (r'headlightglass', r'.', 'lens'),
    (r'taillightglass|stopglass', r'.', 'tail_glass'),
    (r'taillight', r'taillight_1|signal|lights_lod0', 'tail_light'),
    (r'.', r'chmsl', 'tail_light'),
    (r'rear_bamper', r'foglights', 'tail_light'),
    (r'headlight', r'lightled', 'led'),
    (r'headlight', r'class_headlight|lamp_alpha', 'reflector'),
    (r'Object_4', r'.', 'tire'),
    (r'_wheel_', r'PAINT_2|class_black', 'brake_a'),
    (r'_wheel_', r'gt_34', 'brake_b'),
    (r'_wheel_', r'gt_35', 'brake_c'),
    (r'innerfender|class_underbody|class_frame', r'.', 'under'),
    (r'AMG_wheels', r'.', 'rim'),
    (r'^plate', r'.', 'plate'),
    (r'.', r'hood_logo', 'badge'),
    (r'.', r'side_logo', 'side_logo'),
    (r'.', r'wangge', 'mesh'),
    (r'.', r'bodypaint', 'paint'),
    (r'AMG_grill|AMG_logo', r'silver', 'chrome'),
    (r'.', r'silver', 'trim'),
    (r'.', r'glass|signal|nlights|lights_lod0|class_mirror', 'glass'),
    (r'.', r'class_black|plastic5|sparetire_black|door_handles', 'gloss'),
    (r'.', r'.', 'plastic'),
]
texdir = os.path.dirname(src)
TEX = {'badge': 'mercedes_badge.png', 'side_logo': 'tc-setlogo03.png', 'mesh': 'g63_grill.dds'}
mats = {}
def canon(obj, mat):
    name = next(n for o, m, n in RULES if re.search(o, obj) and re.search(m, mat))
    if name not in mats:
        m = mats[name] = bpy.data.materials.new('g_' + name)
        m.use_nodes = True
        # метка: одинаковые материалы gltf-transform склеил бы в один
        next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Roughness'].default_value = len(mats) / 32
        if name in TEX:
            nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(texdir, TEX[name]))
            b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
            nt.links.new(t.outputs['Color'], b.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    return mats[name]

keep = [o for o in bpy.data.objects if o.type == 'MESH' and (KEEP.search(o.name) or CABIN.search(o.name)) and len(o.data.polygons)]
for o in list(bpy.data.objects):
    if o not in keep: bpy.data.objects.remove(o)

pts = [o.matrix_world @ Vector(c) for o in keep for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
ground = min((o.matrix_world @ Vector(c)).z for o in keep if 'Object_4' in o.name for c in o.bound_box)
s = 4.87 / (hi.y - lo.y)
norm = Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -ground)))

groups = {}
for o in keep:
    me = o.data = o.data.copy()
    names = [(sl.material.name if sl.material else '') for sl in o.material_slots]
    new = [canon(o.name, n) for n in names]
    idx = [p.material_index for p in me.polygons]
    uniq = []
    for i in idx:
        if new[i] not in uniq: uniq.append(new[i])
    me.materials.clear()
    for m in uniq: me.materials.append(m)
    for p, i in zip(me.polygons, idx): p.material_index = uniq.index(new[i])
    while len(me.uv_layers) > 1: me.uv_layers.remove(me.uv_layers[-1])
    if me.uv_layers: me.uv_layers[0].name = 'UVMap'
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    o.matrix_world = norm @ o.matrix_world
    bpy.context.view_layer.update()
    c = sum((o.matrix_world @ Vector(b) for b in o.bound_box), Vector()) / 8
    corner = ('F' if c.y < 0 else 'R') + ('L' if c.x > 0 else 'R')
    g = 'wheel_' + corner if re.search(r'Object_4|AMG_wheels', o.name) else 'brakes' if '_wheel_' in o.name else 'cabin' if CABIN.search(o.name) else 'glass' if WINDOW.search(o.name) or re.search(r'lightglass|stopglass', o.name) else 'body'
    groups.setdefault(g, []).append(o)

for g, objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = g
    if g.startswith('wheel'):
        v = [x.co for x in o.data.vertices]
        c = Vector([(min(p[i] for p in v) + max(p[i] for p in v)) / 2 for i in range(3)])
        o.data.transform(Matrix.Translation(-c)); o.location = c

# Затенение (AO) кузова: своя развёртка, запекание в Cycles вместе с колёсами и дорогой
body = bpy.data.objects['body']
bpy.data.objects['glass'].hide_render = True
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
uv = body.data.uv_layers.new(name='AO'); body.data.uv_layers.active = uv; uv.active_render = True
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.0008)
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_plane_add(size=30); road = bpy.context.active_object
img = bpy.data.images.new('ao', 2048, 2048)
for m in body.data.materials:
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'bake'; n.image = img; m.node_tree.nodes.active = n
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 96
if not sc.world: sc.world = bpy.data.worlds.new('w')
sc.world.light_settings.distance = .7
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
    for d in pr.devices: d.use = True
    sc.cycles.device = 'GPU'
except Exception: pass
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type='AO', margin=6)
img.filepath_raw = ao_png; img.file_format = 'PNG'; img.save()
for m in body.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.data.objects.remove(road)

bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True, export_animations=False, export_image_format='AUTO')
