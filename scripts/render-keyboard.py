"""Run with blender -b --factory-startup --python-exit-code 1 -P scripts/render-keyboard.py.

One Blender unit is a key pitch. Render blank caps for nine-slicing in
keyboard.css. The application supplies the legends, contact shadows and
per-platform layout, so the textures don't depend on the key count or locale.
"""

from math import cos, pi, radians, sin
from pathlib import Path

import bpy
from mathutils import Vector


OUTPUT = Path(__file__).resolve().parents[1] / "src/assets/keyboard"
OUTPUT.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 96
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.82, .89, 1, 1)
scene.world.node_tree.nodes["Background"].inputs[1].default_value = .48


def place(data, position):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (-Vector(position)).to_track_quat("-Z", "Y").to_euler()
    return obj


def softbox(name, position, size, power, color):
    light = bpy.data.lights.new(name, "AREA")
    light.shape = "RECTANGLE"
    light.size, light.size_y = size
    light.energy = power
    light.color = color
    place(light, position)


softbox("Key", (-5, 4, 10), (9, 6), 1150, (1, .95, .89))
softbox("Fill", (6, -4, 8), (7, 5), 370, (.83, .90, 1))
softbox("Rim", (2, 7, 4), (10, 1.6), 280, (.8, .9, 1))
camera = bpy.data.cameras.new("Product")
camera.type = "ORTHO"
angle = radians(15)
scene.camera = place(camera, (0, -20 * sin(angle), 20 * cos(angle)))


def finish(hex_color, metallic=0):
    mat = bpy.data.materials.new(hex_color)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    rgb = [((v / 255 + .055) / 1.055) ** 2.4 for v in bytes.fromhex(hex_color)]
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = .35 if metallic else .52
    return mat


def shell(name, width, depth, radius, profile, material):
    """Loft rounded rectangles along a list of (height, inset) bevel rings."""
    vertices, faces = [], []
    corners = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    count = 36
    for z, inset in profile:
        r = radius - inset * .42
        for corner, (x, y) in enumerate(corners):
            for step in range(9):
                a = (corner + step / 8) * pi / 2
                vertices.append(((width / 2 - inset - r) * x + r * cos(a),
                                 (depth / 2 - inset - r) * y + r * sin(a), z))
    for row in range(len(profile) - 1):
        for j in range(count):
            a = row * count + j
            b = row * count + (j + 1) % count
            faces.append((a, b, b + count, a + count))
    faces.append(tuple(reversed(range(count))))
    faces.append(tuple(range(len(vertices) - count, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = face.index < len(faces) - 2
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def render(name, width, height, scale, objects):
    camera.ortho_scale = scale
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.filepath = str(OUTPUT / (name + ".webp"))
    bpy.ops.render.render(write_still=True)
    for obj in objects:
        bpy.data.objects.remove(obj, do_unlink=True)


# Center each profile on the optical axis. A pressed cap exposes less sidewall.
classic = [(0, .02), (.04, 0), (.08, 0), (.34, .07), (.38, .09),
           (.4, .116), (.405, .144)]
slim = [(0, .018), (.025, 0), (.095, .004), (.126, .011), (.146, .03), (.15, .052)]
for style, case, plate, alpha, modifier, escape in [
    ("classic", "bdc9da", "727f94", "fffdf6", "c2d2eb", "f67e50"),
    ("night", "444c5a", "131927", "545e72", "343c50", "f67e50"),
    ("slim", "b4becb", "121722", "303440", "1e222d", "88d5c5"),
]:
    low = style == "slim"
    h = .10 if low else .16
    base = shell("Chassis", 15.58, 7.36, .43,
                 [(-h, .08), (-h + .04, .01), (0, 0), (h - .06, 0),
                  (h - .015, .025), (h, .07)], finish(case, .62 if low else .12))
    bed = shell("Plate", 15.13, 6.91, .22,
                [(h - .01, 0), (h + .02, .01), (h + .03, .04)], finish(plate))
    render(style + "-case", 1248, 576, 15.6, [base, bed])

    for kind, color in [("key", alpha), ("mod", modifier), ("esc", escape),
                        ("down", "275bc2")]:
        if style == "night" and kind in ("esc", "down"):
            continue  # Same geometry and finish as light Classic.
        rings = slim if low else classic
        scale = .54 if kind == "down" else 1
        profile = [((z - rings[-1][0] / 2) * scale, inset) for z, inset in rings]
        cap = shell(kind, .98, .98, .17 if low else .19, profile, finish(color))
        render(style + "-" + kind, 120, 126, 1, [cap])
