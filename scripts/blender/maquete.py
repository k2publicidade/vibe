"""Maquete ilustrativa dos ambientes da Vibe, modelada a partir dos vídeos da sede.

Roda sem abrir a interface:
  blender --background --factory-startup --python scripts/blender/maquete.py -- [ambientes] [--previa]

Para cada ambiente gera em public/media/maquete/:
  <ambiente>.glb    modelo com a iluminação assada em uma textura
  <ambiente>.png    imagem estática (convertida para WebP por npm run maquete)
  cameras.json      enquadramento usado na imagem e no site
As medidas e posições são aproximadas; não é um levantamento da planta.
"""
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "media" / "maquete"
LOGO = json.loads((Path(__file__).parent / "logo-contours.json").read_text(encoding="utf-8"))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = "--previa" in ARGS  # imagem rápida, sem modelo
# --interior: imagem de conferência da vista de dentro (use com --previa)
# --so-modelo: assa o modelo sem refazer a imagem estática
BAKE_SIZE = 2048  # por atlas: um para a arquitetura, outro para os móveis
BAKE_SAMPLES = 40

random.seed(7)
MATERIALS = {}
EYE = 1.55  # altura dos olhos no modo de caminhada
# grupo do que está sendo construído: "base" (piso e duas paredes), "fechamento"
# (frente, direita e teto, escondidos na vista externa) ou "moveis"
STATE = {"group": "moveis", "ceiling": 99.0}


# ---------------------------------------------------------------- materiais
def linear(hex_color):
    h = hex_color.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def mat(color, rough=0.65, metal=0.0, emit=None, strength=0.0, name=None):
    key = name or f"{color}-{rough}-{metal}-{emit}-{strength}"
    if key in MATERIALS:
        return MATERIALS[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    p = principled(m)
    p.inputs["Base Color"].default_value = linear(color)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emit:
        p.inputs["Emission Color"].default_value = linear(emit)
        p.inputs["Emission Strength"].default_value = strength
    MATERIALS[key] = m
    return m


def textured(name, dark, light, scale, rough=0.8, detail=4.0, spread=(0.38, 0.66)):
    """Ruído em coordenadas do mundo: cimento, carpete, veios."""
    if name in MATERIALS:
        return MATERIALS[name]
    m = mat(dark, rough, name=name)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    geometry = nodes.new("ShaderNodeNewGeometry")
    mapping = nodes.new("ShaderNodeMapping")
    noise = nodes.new("ShaderNodeTexNoise")
    ramp = nodes.new("ShaderNodeValToRGB")
    if isinstance(scale, (tuple, list)):
        mapping.inputs["Scale"].default_value = scale
        noise.inputs["Scale"].default_value = 1.0
    else:
        noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = spread
    ramp.color_ramp.elements[0].color = linear(dark)
    ramp.color_ramp.elements[1].color = linear(light)
    links.new(geometry.outputs["Position"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], principled(m).inputs["Base Color"])
    return m


# ---------------------------------------------------------------- geometria
def link(obj):
    obj["grupo"] = STATE["group"]
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_object(name, bm, material, location=(0, 0, 0), rotation=(0, 0, 0), smooth=False):
    data = bpy.data.meshes.new(name)
    bm.to_mesh(data)
    bm.free()
    if smooth:
        for polygon in data.polygons:
            polygon.use_smooth = True
        data.set_sharp_from_angle(angle=math.radians(40))
    data.materials.append(material)
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    obj.rotation_euler = rotation
    return link(obj)


def box(size, location, material, bevel=0.008, rotation=(0, 0, 0), segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    obj = mesh_object("box", bm, material, location, rotation, smooth=bevel > 0)
    if bevel:
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width = min(bevel, min(size) * 0.45)
        mod.segments = segments
        mod.limit_method = "ANGLE"
    return obj


def cyl(radius, depth, location, material, rotation=(0, 0, 0), segments=20, top=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius,
                          radius2=radius if top is None else top, depth=depth)
    return mesh_object("cyl", bm, material, location, rotation, smooth=True)


def ball(radius, location, material, scale=(1, 1, 1), segments=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(6, segments - 3), radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    return mesh_object("ball", bm, material, location, smooth=True)


def bar(start, end, radius, material, segments=8):
    a, b = Vector(start), Vector(end)
    direction = b - a
    rotation = direction.to_track_quat("Z", "Y").to_euler()
    return cyl(radius, direction.length, (a + b) / 2, material, rotation, segments)


def place(builder, location=(0, 0, 0), turn=0.0, *args, **kwargs):
    """Constrói um móvel na origem (frente = -Y) e o leva ao lugar."""
    before = set(bpy.context.scene.collection.objects)
    builder(*args, **kwargs)
    spin = Euler((0, 0, turn)).to_matrix().to_4x4()
    bpy.context.view_layer.update()
    for obj in set(bpy.context.scene.collection.objects) - before:
        if obj.parent:
            continue
        world = obj.matrix_basis.copy()
        obj.matrix_basis = spin @ world
        obj.location += Vector(location)


def logo(height, depth, location, wave_material, text_material, rotation=(math.pi / 2, 0, 0)):
    """Logotipo extrudado a partir do contorno vetorizado do arquivo original."""
    b = LOGO["bounds"]
    scale = height / (b["maxY"] - b["minY"])
    cx, cy = (b["minX"] + b["maxX"]) / 2, (b["minY"] + b["maxY"]) / 2

    def is_wave(flat):
        xs, ys = flat[0::2], flat[1::2]
        return all(x < 1390 and not (x > 1160 and y < 322) and not (x > 1184 and y > 388) for x, y in zip(xs, ys))

    for material, wanted in ((wave_material, True), (text_material, False)):
        curve = bpy.data.curves.new("logo", "CURVE")
        curve.dimensions = "2D"
        curve.fill_mode = "BOTH"
        curve.extrude = depth / 2
        used = 0
        for shape in LOGO["shapes"]:
            if is_wave(shape["outer"]) != wanted:
                continue
            for flat in [shape["outer"], *shape["holes"]]:
                spline = curve.splines.new("POLY")
                count = len(flat) // 2
                spline.points.add(count - 1)
                for i in range(count):
                    spline.points[i].co = ((flat[2 * i] - cx) * scale, (cy - flat[2 * i + 1]) * scale, 0, 1)
                spline.use_cyclic_u = True
                used += 1
        if not used:
            continue
        curve.materials.append(material)
        obj = bpy.data.objects.new("logo", curve)
        obj.location = location
        obj.rotation_euler = rotation
        link(obj)
    return (b["maxX"] - b["minX"]) * scale


def label(text, size, location, material, rotation=(math.pi / 2, 0, 0), depth=0.003):
    curve = bpy.data.curves.new("text", "FONT")
    curve.body = text
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = depth
    curve.materials.append(material)
    obj = bpy.data.objects.new("text", curve)
    obj.location = location
    obj.rotation_euler = rotation
    return link(obj)


# ---------------------------------------------------------------- luz
def area(location, size, power, color="#ffffff", rotation=(0, 0, 0)):
    light = bpy.data.lights.new("area", "AREA")
    light.energy = power
    light.size = size
    light.color = linear(color)[:3]
    obj = bpy.data.objects.new("area", light)
    # nenhuma luz fica acima do teto
    obj.location = (location[0], location[1], min(location[2], STATE["ceiling"] - 0.07))
    obj.rotation_euler = rotation
    return link(obj)


def spot_disc(location, power=9, color="#ffe9c9"):
    cyl(0.07, 0.02, location, mat("#fff4e0", 0.5, emit=color, strength=9))
    cyl(0.095, 0.015, (location[0], location[1], location[2] + 0.012), mat("#151313", 0.5))
    area((location[0], location[1], location[2] - 0.05), 0.14, power, color)


# ---------------------------------------------------------------- arquitetura
BLACK = "#141213"


def shell(w, d, h, floor, back, left, base="#0d0b0b"):
    """Piso, fundo e lateral esquerda, visíveis nas duas vistas."""
    STATE.update(group="base", ceiling=h)
    box((w + 0.28, d + 0.28, 0.16), (-0.07, 0.07, -0.13), mat(base, 0.8), 0.02)
    if floor == "wood":
        planks(w, d)
    else:
        box((w, d, 0.05), (0, 0, -0.025), floor, 0)
    box((w + 0.14, 0.14, h), (-0.07, d / 2 + 0.07, h / 2), back, 0.006)
    box((0.14, d, h), (-w / 2 - 0.07, 0, h / 2), left, 0.006)
    trim = mat(BLACK, 0.45)
    box((w, 0.025, 0.08), (0, d / 2 - 0.012, 0.04), trim, 0.004)
    box((0.025, d, 0.08), (-w / 2 + 0.012, 0, 0.04), trim, 0.004)
    STATE["group"] = "moveis"


def closure(w, d, h, right, front, ceiling, lamps=(), door=None, power=11, extra=None):
    """Parede da frente, parede direita e teto: fecham a sala para quem está dentro."""
    STATE["group"] = "fechamento"
    box((w + 0.28, 0.14, h), (0, -d / 2 - 0.07, h / 2), front, 0.006)
    box((0.14, d, h), (w / 2 + 0.07, 0, h / 2), right, 0.006)
    box((w + 0.28, d + 0.28, 0.12), (0, 0, h + 0.06), ceiling, 0)
    trim = mat(BLACK, 0.45)
    box((w, 0.025, 0.08), (0, -d / 2 + 0.012, 0.04), trim, 0.004)
    box((0.025, d, 0.08), (w / 2 - 0.012, 0, 0.04), trim, 0.004)
    for x, y in lamps:
        spot_disc((x, y, h - 0.012), power)
    if door:
        side, offset, *placard = door
        if side == "front":
            dark_door((offset, -d / 2 + 0.03, 0), math.pi, placard=bool(placard))
        else:
            dark_door((w / 2 - 0.03, offset, 0), -math.pi / 2, placard=bool(placard))
    if extra:
        extra()
    STATE["group"] = "moveis"


def planks(w, d, board=0.17):
    tones = [textured(f"wood{i}", dark, light, (1.4, 22, 4), 0.32, 6.0, (0.3, 0.75))
             for i, (dark, light) in enumerate([("#6d3f1f", "#a96d3a"), ("#7a4722", "#b4773f"),
                                                ("#5f371c", "#98602f"), ("#855028", "#bd8247")])]
    box((w, d, 0.03), (0, 0, -0.045), mat("#3b2312", 0.6), 0)
    y = -d / 2
    while y < d / 2 - 0.001:
        width = min(board, d / 2 - y)
        x = -w / 2
        while x < w / 2 - 0.001:
            length = min(random.uniform(0.9, 1.9), w / 2 - x)
            box((length - 0.004, width - 0.004, 0.03), (x + length / 2, y + width / 2, -0.015),
                random.choice(tones), 0.002, segments=1)
            x += length
        y += width


def window_wall(center, width, height, cols, rows=2, axis="back", glow=2.6):
    frame = mat("#0c0b0c", 0.35)
    sky = textured("sky", "#9fb6c8", "#eef4f8", 0.9, 0.2, 2.0, (0.35, 0.7))
    p = principled(sky)
    p.inputs["Emission Strength"].default_value = glow
    ramp = next(n for n in sky.node_tree.nodes if n.type == "VALTORGB")
    sky.node_tree.links.new(ramp.outputs["Color"], p.inputs["Emission Color"])
    cx, cy, cz = center
    side = axis == "back"

    def part(dx, dz, sx, sz, thickness, material, lift):
        if side:
            box((sx, thickness, sz), (cx + dx, cy - lift, cz + dz), material, 0.004)
        else:
            box((thickness, sx, sz), (cx + lift, cy + dx, cz + dz), material, 0.004)

    part(0, 0, width, height, 0.02, sky, 0.0)
    for i in range(cols + 1):
        part(-width / 2 + i * width / cols, 0, 0.06, height + 0.06, 0.06, frame, 0.03)
    for j in range(rows + 1):
        z = -height / 2 + (0 if j == 0 else height if j == rows else height * 0.3)
        part(0, z, width + 0.06, 0.06, 0.06, frame, 0.03)


def door_frame(location, w=0.95, h=2.15, turn=0.0):
    def build():
        frame = mat("#121011", 0.4)
        for x in (-w / 2, w / 2):
            box((0.09, 0.09, h), (x, 0, h / 2), frame)
        box((w + 0.09, 0.09, 0.09), (0, 0, h), frame)
    place(build, location, turn)


def dark_door(location, turn=0.0, sign=None, placard=False):
    def build():
        door_frame((0, 0, 0))
        box((0.86, 0.05, 2.08), (0, 0.0, 1.05), textured("door", "#14100f", "#231c19", (2, 2, 26), 0.35))
        bar((0.3, -0.07, 0.75), (0.3, -0.07, 1.35), 0.016, mat("#c9c9c6", 0.3, 0.2))
        if sign:
            box((0.46, 0.012, 0.1), (0, -0.036, 1.72), mat("#d9d7d2", 0.5))
            label(sign, 0.062, (0, -0.047, 1.72), mat("#171515", 0.6))
        elif placard:  # aviso de proibido fumar, só nas portas em que ele aparece
            box((0.2, 0.012, 0.28), (0.05, -0.036, 1.55), mat("#e8e4dd", 0.6))
            bpy_ring((0.05, -0.048, 1.56), 0.065, 0.014, mat("#c7131a", 0.5))
    place(build, location, turn)


def bpy_ring(location, radius, thickness, material, rotation=(math.pi / 2, 0, 0), segments=32):
    for i in range(segments):
        a = 2 * math.pi * i / segments
        b = 2 * math.pi * (i + 1) / segments
        def point(angle):
            local = Vector((math.cos(angle) * radius, math.sin(angle) * radius, 0))
            local.rotate(Euler(rotation))
            return Vector(location) + local
        bar(point(a), point(b), thickness, material, 8)


def glass_door(location, turn=0.0):
    def build():
        box((0.92, 0.04, 2.12), (0, 0, 1.07), mat("#dfe5e4", 0.18, emit="#cfd8d8", strength=0.12), 0.006)
        logo(0.25, 0.006, (0.01, -0.026, 1.6), mat("#c4121b", 0.4), mat("#c4121b", 0.4))
        steel = mat("#c5c7c8", 0.3, 0.3)
        bar((-0.34, -0.06, 0.82), (-0.34, -0.06, 1.24), 0.017, steel)
        box((0.07, 0.07, 0.1), (-0.34, -0.02, 0.68), steel)
    place(build, location, turn)


def ac_unit(location, turn=0.0, color="#e8e6e1"):
    def build():
        box((0.92, 0.24, 0.3), (0, 0, 0), mat(color, 0.45), 0.07, segments=4)
        box((0.74, 0.01, 0.035), (0, -0.123, -0.09), mat("#2a2a2a", 0.6), 0.004)
    place(build, location, turn)


# ---------------------------------------------------------------- móveis
def chesterfield(width=1.9):
    leather = mat("#b3121c", 0.32, name="couro-vermelho")
    shade = mat("#5c050b", 0.4, name="couro-sombra")
    stud = mat("#c9a273", 0.35, 0.4)
    for x in (-width / 2 + 0.12, width / 2 - 0.12):
        for y in (-0.3, 0.3):
            cyl(0.035, 0.12, (x, y, 0.06), mat("#2a1710", 0.4), top=0.045)
    box((width, 0.8, 0.24), (0, 0, 0.24), leather, 0.05, segments=3)
    inner = width - 0.4
    for i in (-1, 1):
        box((inner / 2 - 0.012, 0.6, 0.15), (i * inner / 4, -0.09, 0.43), leather, 0.06, segments=4)
    box((width - 0.1, 0.18, 0.46), (0, 0.3, 0.6), leather, 0.08, segments=4)
    cyl(0.12, width - 0.06, (0, 0.34, 0.82), leather, (0, math.pi / 2, 0), 24)
    for x in (-width / 2 + 0.12, width / 2 - 0.12):
        box((0.2, 0.78, 0.34), (x, -0.01, 0.52), leather, 0.06, segments=3)
        cyl(0.13, 0.8, (x, -0.01, 0.72), leather, (math.pi / 2, 0, 0), 24)
        for k in range(9):
            a = math.radians(-20 + k * 27)
            ball(0.012, (x + math.cos(a) * 0.1, -0.415, 0.72 + math.sin(a) * 0.1), stud, segments=8)
        for k in range(5):
            ball(0.012, (x, -0.41, 0.2 + k * 0.1), stud, segments=8)
    cols = int(inner / 0.17)
    for row, z in enumerate((0.56, 0.66, 0.76)):
        for i in range(cols + (row % 2 == 0)):
            x = -inner / 2 + (i + (0.5 if row % 2 else 0)) * inner / cols
            ball(0.024, (x, 0.207, z), shade, (1, 0.35, 1))


def office_chair(color="#161416"):
    fabric = mat(color, 0.75)
    plastic = mat("#0e0d0e", 0.4)
    for i in range(5):
        a = 2 * math.pi * i / 5
        end = (math.cos(a) * 0.29, math.sin(a) * 0.29, 0.06)
        bar((0, 0, 0.1), end, 0.022, plastic)
        ball(0.032, (end[0], end[1], 0.032), plastic)
    cyl(0.03, 0.36, (0, 0, 0.27), mat("#8d8f92", 0.3, 0.4))
    box((0.46, 0.45, 0.08), (0, 0, 0.48), fabric, 0.035, segments=3)
    box((0.42, 0.07, 0.5), (0, 0.23, 0.83), fabric, 0.03, (math.radians(-8), 0, 0), 3)
    for x in (-0.25, 0.25):
        bar((x, 0.1, 0.5), (x, 0.1, 0.66), 0.016, plastic)
        box((0.06, 0.27, 0.03), (x, 0.03, 0.675), plastic, 0.012)


def frame_chair(color="#171516"):
    metal = mat("#1b1a1c", 0.35, 0.3)
    seat = mat(color, 0.55)
    box((0.44, 0.43, 0.06), (0, 0, 0.45), seat, 0.025)
    box((0.42, 0.04, 0.26), (0, 0.21, 0.78), seat, 0.02, (math.radians(-6), 0, 0))
    for x in (-0.21, 0.21):
        bar((x, -0.2, 0), (x, -0.2, 0.45), 0.016, metal)
        bar((x, 0.2, 0), (x, 0.23, 0.86), 0.016, metal)
        bar((x, -0.2, 0.63), (x, 0.2, 0.63), 0.016, metal)
        bar((x, -0.2, 0.45), (x, -0.2, 0.63), 0.016, metal)


def shell_chair():
    cream = mat("#e9e1d0", 0.55)
    steel = mat("#b9bcbf", 0.25, 0.5)
    for i in range(5):
        a = 2 * math.pi * i / 5
        end = (math.cos(a) * 0.27, math.sin(a) * 0.27, 0.05)
        bar((0, 0, 0.09), end, 0.018, steel)
        ball(0.028, (end[0], end[1], 0.03), mat("#222222", 0.4))
    cyl(0.028, 0.34, (0, 0, 0.25), steel)
    ball(0.3, (0, 0, 0.46), cream, (1, 0.95, 0.32), 20)
    ball(0.28, (0, 0.2, 0.7), cream, (1, 0.34, 0.9), 20)
    for x in (-0.25, 0.25):
        ball(0.12, (x, 0.07, 0.56), cream, (0.45, 1.2, 0.55), 14)


def laptop(screen="#5a78c8", strength=1.6):
    body = mat("#8f9296", 0.35, 0.35)
    box((0.34, 0.24, 0.016), (0, 0, 0.008), body, 0.005)
    box((0.29, 0.13, 0.004), (0, 0.025, 0.018), mat("#232325", 0.6), 0.001)
    tilt = math.radians(-14)
    box((0.34, 0.012, 0.22), (0, 0.142, 0.115), body, 0.004, (tilt, 0, 0))
    box((0.31, 0.004, 0.19), (0, 0.133, 0.116), mat("#101114", 0.3, emit=screen, strength=strength), 0.001, (tilt, 0, 0))


def table(w, d, h=0.74, top=BLACK, legs="#141315"):
    box((w, d, 0.04), (0, 0, h), mat(top, 0.3), 0.008)
    metal = mat(legs, 0.35, 0.3)
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        for y in (-d / 2 + 0.07, d / 2 - 0.07):
            bar((x, y, 0), (x, y, h), 0.022, metal)
        bar((x, -d / 2 + 0.07, 0.03), (x, d / 2 - 0.07, 0.03), 0.018, metal)


def black_sofa(width=1.7):
    leather = mat("#17151a", 0.34)
    box((width, 0.82, 0.26), (0, 0, 0.2), leather, 0.07, segments=3)
    for i in (-1, 1):
        box((width / 2 - 0.2, 0.62, 0.14), (i * (width / 4 - 0.06), -0.08, 0.39), leather, 0.06, segments=3)
    box((width, 0.22, 0.46), (0, 0.31, 0.56), leather, 0.1, segments=4)
    for x in (-width / 2 + 0.1, width / 2 - 0.1):
        box((0.2, 0.82, 0.34), (x, 0, 0.44), leather, 0.09, segments=4)


def speaker():
    box((0.24, 0.25, 0.36), (0, 0, 0.18), mat("#121113", 0.35), 0.02)
    cyl(0.085, 0.014, (0, -0.129, 0.12), mat("#e9e9e6", 0.4), (math.pi / 2, 0, 0))
    cyl(0.03, 0.022, (0, -0.131, 0.12), mat("#a9a9a6", 0.35, 0.3), (math.pi / 2, 0, 0))
    cyl(0.04, 0.014, (0, -0.129, 0.265), mat("#2b2b2e", 0.35), (math.pi / 2, 0, 0))


def ring_light(h=1.55):
    metal = mat("#141315", 0.4)
    for i in range(3):
        a = 2 * math.pi * i / 3 + 0.4
        bar((0, 0, 0.5), (math.cos(a) * 0.32, math.sin(a) * 0.32, 0), 0.012, metal)
    bar((0, 0, 0.45), (0, 0, h - 0.24), 0.014, metal)
    bpy_ring((0, 0, h), 0.22, 0.035, mat("#fdf7ee", 0.4, emit="#fff1dc", strength=3.2))


def extinguisher():
    cyl(0.09, 0.46, (0, 0, 0.42), mat("#b4141a", 0.35))
    ball(0.09, (0, 0, 0.65), mat("#b4141a", 0.35), (1, 1, 0.6), 16)
    cyl(0.025, 0.09, (0, 0, 0.74), mat("#161616", 0.4))
    bar((0.02, 0, 0.74), (0.12, -0.02, 0.52), 0.014, mat("#161616", 0.5))
    box((0.13, 0.008, 0.16), (0, -0.092, 0.43), mat("#ece8df", 0.6), 0.002)
    for x in (-0.07, 0.07):
        bar((x, 0, 0), (x, 0, 0.2), 0.008, mat("#161616", 0.4))


def shelf(width):
    box((width, 0.26, 0.04), (0, 0, 0), mat(BLACK, 0.4), 0.006)
    x = -width / 2 + 0.08
    while x < width / 2 - 0.12:
        thick = random.uniform(0.025, 0.06)
        tall = random.uniform(0.14, 0.22)
        box((thick, 0.17, tall), (x, 0.02, 0.02 + tall / 2),
            mat(random.choice(["#c9b79a", "#8c2f2a", "#33404c", "#b9b4ad", "#5d5a45"]), 0.7), 0.004)
        x += thick + random.choice([0.008, 0.008, 0.12])


def tartan():
    """Tecido xadrez: duas faixas cruzadas em coordenadas do mundo."""
    m = mat("#cfc6ad", 0.95, name="xadrez")
    nodes, links = m.node_tree.nodes, m.node_tree.links
    geometry = nodes.new("ShaderNodeNewGeometry")
    split = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geometry.outputs["Position"], split.inputs[0])

    def stripes(axis, period, low, high):
        scale = nodes.new("ShaderNodeMath")
        scale.operation = "MULTIPLY"
        scale.inputs[1].default_value = 1 / period
        frac = nodes.new("ShaderNodeMath")
        frac.operation = "FRACT"
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.interpolation = "CONSTANT"
        ramp.color_ramp.elements[0].color = linear(low)
        ramp.color_ramp.elements[1].color = linear(high)
        ramp.color_ramp.elements[1].position = 0.58
        links.new(split.outputs[axis], scale.inputs[0])
        links.new(scale.outputs[0], frac.inputs[0])
        links.new(frac.outputs[0], ramp.inputs["Fac"])
        return ramp.outputs["Color"]

    across = stripes(0, 0.16, "#d8cfb6", "#57634f")
    depth = nodes.new("ShaderNodeMath")
    depth.operation = "ADD"
    mix = nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    links.new(across, mix.inputs[1])
    links.new(stripes(2, 0.13, "#ffffff", "#9aa08d"), mix.inputs[2])
    nodes.remove(depth)
    links.new(mix.outputs[0], principled(m).inputs["Base Color"])
    return m


# ---------------------------------------------------------------- ambientes
def entrada():
    w, d, h = 4.2, 3.2, 2.75
    tiles = textured("porcelanato", "#c9bfae", "#ddd5c6", 2.5, 0.12)
    shell(w, d, h, tiles, textured("parede-hall", "#c4b7a3", "#cdc1ad", 6, 0.85), mat("#3c3a3d", 0.75))
    for i in range(1, 6):
        box((0.006, d, 0.004), (-w / 2 + i * w / 6, 0, 0.001), mat("#a79e8e", 0.6), 0)
    for j in range(1, 5):
        box((w, 0.006, 0.004), (0, -d / 2 + j * d / 5, 0.001), mat("#a79e8e", 0.6), 0)
    black = mat("#0b0a0b", 0.35)
    logo(0.7, 0.05, (-0.42, d / 2 - 0.03, 1.55), black, black)
    for y, z in ((0.55, 1.55), (-0.35, 1.25)):
        box((0.02, 0.05, 1.35), (-w / 2 + 0.015, y, z), mat("#ffffff", 0.4, emit="#fff0d8", strength=8), 0.004)
    dark_door((-w / 2 + 0.06, -1.0, 0), math.pi / 2, placard=True)
    place(extinguisher, (-w / 2 + 0.22, -0.3, 0))
    steel = mat("#c5c7c8", 0.25, 0.3)
    box((0.5, 0.04, 2.2), (w / 2 - 0.28, d / 2 - 0.52, 1.1), mat("#cfdad8", 0.06, emit="#aebcba", strength=0.08), 0.004,
        (0, 0, math.radians(-48)))
    bar((w / 2 - 0.45, d / 2 - 0.4, 0.85), (w / 2 - 0.45, d / 2 - 0.4, 1.3), 0.018, steel)
    box((1.15, 0.62, 0.016), (0.55, 0.55, 0.008), mat("#121112", 0.95), 0.004)
    logo(0.17, 0.002, (0.55, 0.55, 0.019), mat("#d9d5cd", 0.8), mat("#d9d5cd", 0.8), (0, 0, 0))
    cyl(0.17, 0.56, (-w / 2 + 0.3, d / 2 - 0.35, 0.28), mat("#222326", 0.4), top=0.19)
    cyl(0.2, 0.05, (-w / 2 + 0.3, d / 2 - 0.35, 0.58), mat("#131416", 0.35))
    area((0.3, -0.3, 2.9), 2.2, 55, "#ffe6c4")
    spot_disc((0.7, d / 2 - 0.5, 2.7), 14)
    closure(w, d, h, textured("grafite-hall", "#3a383b", "#454346", 6, 0.8), textured("parede-hall", "#c4b7a3", "#cdc1ad", 6, 0.85),
            mat("#d8d4cc", 0.85), ((-0.9, -0.6), (0.9, -0.6), (0.0, 0.5)), ("front", 0.9), 16)
    return w, d, h


def recepcao():
    w, d, h = 4.4, 3.5, 2.75
    carpet = textured("carpete", "#2e2d2f", "#55535a", 70, 0.95, 2.0)
    shell(w, d, h, carpet, textured("grafite", "#151416", "#4a474b", 38, 0.42, 5.0, (0.42, 0.74)),
          textured("cimento", "#9c9996", "#aeaba6", 5, 0.85, 6.0))
    place(chesterfield, (0.55, d / 2 - 0.5, 0), 0, 1.95)

    def desk():
        body = mat("#151315", 0.38)
        box((1.45, 0.5, 1.02), (0, 0, 0.51), body, 0.012)
        box((1.6, 0.64, 0.05), (0, -0.02, 1.08), mat("#1d1a1d", 0.28), 0.01)
        for z in (0.34, 0.68):
            box((1.46, 0.015, 0.022), (0, -0.255, z), mat("#3b1217", 0.35), 0.003)
        box((0.5, 0.85, 1.02), (-0.5, 0.62, 0.51), body, 0.012)
        box((0.62, 0.9, 0.05), (-0.5, 0.64, 1.08), mat("#1d1a1d", 0.28), 0.01)
    place(desk, (-1.05, -0.25, 0), math.radians(18))
    place(office_chair, (-0.9, 0.55, 0), math.radians(12))
    glass_door((w / 2 - 0.45, d / 2 - 0.42, 0), math.radians(-34))
    door_frame((w / 2 - 0.35, d / 2 - 0.06, 0), 0.9, 2.2)
    box((0.82, 0.02, 2.12), (w / 2 - 0.35, d / 2 - 0.008, 1.06), mat("#2a1a10", 0.6), 0)
    box((0.62, 0.42, 0.014), (w / 2 - 0.55, d / 2 - 0.85, 0.008), mat("#0f0e0f", 0.95), 0.004, (0, 0, math.radians(-30)))
    logo(0.1, 0.002, (w / 2 - 0.55, d / 2 - 0.85, 0.018), mat("#b50f16", 0.6), mat("#d9d5cd", 0.8), (0, 0, math.radians(-30)))
    for y in (-0.7, 0.35):
        box((0.02, 0.08, 0.08), (-w / 2 + 0.012, y, 0.35), mat("#141414", 0.5))
    track = mat("#0d0c0d", 0.4)
    bar((-w / 2 + 0.35, -1.2, h - 0.06), (-w / 2 + 0.35, 1.3, h - 0.06), 0.022, track)
    for y in (-0.8, 0.1, 0.95):
        cyl(0.055, 0.15, (-w / 2 + 0.42, y, h - 0.15), track, (0, math.radians(35), 0))
        area((-w / 2 + 0.55, y, h - 0.24), 0.12, 15, "#f4f6ff", (0, math.radians(-38), 0))
    area((0.5, -0.4, 3.0), 2.4, 60, "#f6f3ee")
    area((0.6, d / 2 - 0.7, 2.7), 0.6, 18, "#ffffff", (math.radians(18), 0, 0))
    closure(w, d, h, textured("cimento", "#9c9996", "#aeaba6", 5, 0.85, 6.0), textured("cimento", "#9c9996", "#aeaba6", 5, 0.85, 6.0),
            mat("#d9d8d6", 0.85), ((-0.8, -0.7), (1.0, -0.7), (1.0, 0.6)), ("right", -0.45), 13)
    return w, d, h


def reuniao():
    w, d, h = 3.4, 3.1, 2.75
    carpet = textured("carpete", "#38373a", "#5d5b61", 70, 0.95, 2.0)
    charcoal = textured("carvao", "#2e2d31", "#3f3e43", 8, 0.8)
    shell(w, d, h, carpet, charcoal, charcoal)
    for x in (-0.85, -0.15, 0.55):
        box((0.66, 0.045, 2.15), (x, d / 2 - 0.03, 1.075), textured("armario", "#161517", "#222023", (2, 2, 18), 0.42), 0.006)
    box((0.42, 0.06, h), (w / 2 - 0.21, d / 2 - 0.03, h / 2), textured("pilar", "#a9a7a4", "#c9c6c0", 6, 0.85), 0.006)
    ac_unit((-0.25, d / 2 - 0.15, 2.42))
    # tela com a marca
    def tv():
        box((1.18, 0.07, 0.7), (0, 0, 0), mat("#050506", 0.2), 0.012)
        box((1.12, 0.004, 0.64), (0, -0.038, 0), mat("#0a0810", 0.15, emit="#0d0a14", strength=1.0), 0.001)
        logo(0.26, 0.002, (0, -0.045, 0.01), mat("#e81420", 0.4, emit="#ff1d27", strength=2.6),
             mat("#ffffff", 0.4, emit="#ffffff", strength=1.8))
    place(tv, (-w / 2 + 0.1, -0.2, 1.85), math.pi / 2)
    place(table, (0.35, -0.1, 0), 0, 1.35, 0.78)
    place(frame_chair, (-0.55, -0.1, 0), math.pi / 2)
    place(frame_chair, (1.2, -0.1, 0), -math.pi / 2)
    place(frame_chair, (0.35, 0.62, 0), 0)
    place(laptop, (0.1, -0.12, 0.762), math.pi / 2)
    box((0.075, 0.15, 0.01), (0.55, -0.3, 0.767), mat("#0a0b10", 0.2, emit="#1b3d7a", strength=0.7), 0.003)
    bpy_ring((-0.7, d / 2 - 0.07, 0.42), 0.09, 0.008, mat("#d8d6d0", 0.5), segments=20)
    area((0.2, -0.3, 2.95), 1.8, 80, "#f3f2ff")
    spot_disc((0.7, 0.35, 2.68), 10, "#f4f6ff")
    closure(w, d, h, textured("pilar", "#a9a7a4", "#c9c6c0", 6, 0.85), textured("carvao", "#2e2d31", "#3f3e43", 8, 0.8),
            mat("#1c1b1d", 0.8), ((-0.7, -0.7), (0.8, -0.7), (-0.7, 0.5)), ("front", -0.75), 14)
    return w, d, h


def equipe():
    w, d, h = 4.4, 2.7, 2.75
    carpet = textured("carpete", "#343336", "#58565c", 70, 0.95, 2.0)
    charcoal = textured("carvao", "#2a292d", "#3b3a3f", 8, 0.8)
    shell(w, d, h, carpet, charcoal, charcoal)
    window_wall((0.55, d / 2 - 0.012, 1.7), 2.7, 1.55, 4, 2, "back", 2.4)
    bar((-1.0, d / 2 - 0.1, 0.15), (-1.0, d / 2 - 0.1, 2.5), 0.025, mat("#a81219", 0.4))
    box((3.6, 0.66, 0.045), (0.25, d / 2 - 0.4, 0.76), mat("#121113", 0.3), 0.008)
    for x in (-1.45, 0.2, 1.9):
        box((0.05, 0.6, 0.74), (x, d / 2 - 0.4, 0.37), mat("#121113", 0.4), 0.006)
    for i, x in enumerate((-0.85, 0.35, 1.45)):
        place(laptop, (x, d / 2 - 0.42, 0.785), math.radians((-6, 3, 8)[i]), ("#c9a54a", "#5a78c8", "#8fb7d8")[i], 1.5)
        place(office_chair, (x + 0.05, d / 2 - 1.12, 0), math.radians((165, 192, 176)[i]))
    box((0.08, 0.16, 0.01), (-0.35, d / 2 - 0.55, 0.788), mat("#0b0c10", 0.2), 0.003)
    place(speaker, (1.88, d / 2 - 0.3, 0.785), math.radians(-25))
    place(shelf, (-1.55, d / 2 - 0.16, 1.95), 0, 1.0)
    place(shelf, (-w / 2 + 0.16, 0.0, 1.9), math.pi / 2, 1.6)
    place(ring_light, (-1.65, -0.35, 0), 0, 1.5)
    area((0.1, -0.5, 2.95), 2.0, 70, "#f2f4ff")
    area((0.55, d / 2 - 0.2, 1.75), 1.9, 26, "#e8f2ff", (math.radians(-90), 0, 0))
    def estante():
        place(shelf, (w / 2 - 0.16, 0.1, 1.75), -math.pi / 2, 1.5)
    closure(w, d, h, textured("carvao", "#2a292d", "#3b3a3f", 8, 0.8), textured("carvao", "#2a292d", "#3b3a3f", 8, 0.8),
            mat("#1a191b", 0.8), ((-1.1, -0.5), (0.4, -0.5), (1.6, -0.5)), ("front", 1.2), 14, estante)
    return w, d, h


def convivencia():
    w, d, h = 7.2, 5.2, 3.0
    wall = textured("parede-areia", "#b08b58", "#bd9a68", 7, 0.85)
    shell(w, d, h, "wood", wall, textured("parede-clara", "#b5aaa0", "#c9c0b6", 6, 0.85))
    window_wall((0.75, d / 2 - 0.012, 1.72), 3.9, 1.85, 6, 2, "back", 2.2)
    ceiling = mat("#100e0e", 0.7)
    box((w + 0.14, 0.55, 0.28), (-0.07, d / 2 - 0.27, h - 0.14), ceiling, 0.01)
    box((0.55, d - 0.55, 0.28), (-w / 2 + 0.2, -0.27, h - 0.14), ceiling, 0.01)
    for x in (-2.4, -0.9, 0.7, 2.3):
        spot_disc((x, d / 2 - 0.34, h - 0.295), 15)
    for y in (-1.5, 0.1, 1.5):
        spot_disc((-w / 2 + 0.27, y, h - 0.295), 12)
    # papel de parede estampado na lateral
    box((0.012, 2.5, 0.95), (-w / 2 + 0.006, -0.9, 1.18), textured("estampa", "#6e6a66", "#e8e1d4", 9, 0.8, 1.0, (0.47, 0.53)), 0.002)
    place(black_sofa, (-w / 2 + 0.52, -0.95, 0), math.pi / 2, 1.9)
    place(black_sofa, (w / 2 - 0.62, d / 2 - 1.35, 0), math.radians(-90), 1.75)
    place(table, (0.35, d / 2 - 0.78, 0), 0, 1.5, 0.75)
    place(table, (1.95, d / 2 - 0.9, 0), math.radians(6), 1.1, 0.7)
    for x, y, turn in ((-0.1, d / 2 - 1.4, 170), (0.8, d / 2 - 1.45, 195), (-0.65, d / 2 - 0.75, 90), (1.9, d / 2 - 1.55, 182)):
        place(frame_chair, (x, y, 0), math.radians(turn))
    place(table, (-2.2, d / 2 - 0.7, 0), 0, 1.3, 0.65)
    place(office_chair, (-2.15, d / 2 - 1.3, 0), math.radians(185))
    place(laptop, (-2.35, d / 2 - 0.72, 0.762), 0.1)
    for i, (y, z, color) in enumerate(((0.95, 1.9, "#b4472b"), (1.65, 1.75, "#d9a441"))):
        box((0.015, 0.46, 0.66), (-w / 2 + 0.012, y, z), mat(color, 0.6), 0.003)
        box((0.008, 0.34, 0.2), (-w / 2 + 0.024, y, z + 0.06), mat("#1b1416", 0.6), 0.002)
    ac_unit((-2.55, d / 2 - 0.15, 2.38), 0, "#d9cdb4")
    # cabine: parede em ângulo com janela
    def booth():
        box((1.55, 0.16, 2.6), (0, 0, 1.3), textured("parede-cabine", "#a8a19b", "#bdb6af", 6, 0.8), 0.008)
        box((1.08, 0.05, 1.0), (0, -0.09, 1.45), mat("#0c0b0c", 0.35), 0.008)
        box((0.96, 0.02, 0.88), (0, -0.118, 1.45), mat("#14110f", 0.05, emit="#3a2a18", strength=0.45), 0.002)
        for x in (-0.25, 0.28):
            cyl(0.03, 0.01, (x, -0.132, 1.78), mat("#fff2da", 0.4, emit="#ffe2ad", strength=7), (math.pi / 2, 0, 0))
        box((0.1, 0.01, 0.14), (-0.55, -0.086, 0.35), mat("#e9e6df", 0.5), 0.002)
        box((0.28, 0.02, 0.16), (0.05, -0.088, 0.35), mat("#161516", 0.6), 0.002)
    place(booth, (w / 2 - 0.9, -d / 2 + 1.2, 0), math.radians(-52))
    place(ring_light, (w / 2 - 1.75, -d / 2 + 0.85, 0), math.radians(-40), 1.55)
    area((0.2, -0.6, 3.3), 3.4, 120, "#ffdcae")
    area((0.75, d / 2 - 0.25, 1.75), 2.6, 55, "#dcebff", (math.radians(-90), 0, 0))
    def teto():
        beam = mat("#100e0e", 0.7)
        box((w, 0.4, 0.22), (0, -d / 2 + 0.2, h - 0.11), beam, 0.01)
        box((0.4, d - 0.8, 0.22), (w / 2 - 0.2, 0, h - 0.11), beam, 0.01)
        for y in (-0.3,):
            box((w - 0.8, 0.24, 0.16), (0, y, h - 0.08), beam, 0.01)
        ac_unit((w / 2 - 0.15, 1.3, 2.4), -math.pi / 2, "#d9cdb4")
    closure(w, d, h, textured("parede-areia", "#b08b58", "#bd9a68", 7, 0.85), textured("parede-areia", "#b08b58", "#bd9a68", 7, 0.85),
            mat("#161213", 0.8), ((-2.2, -1.5), (0.0, -1.5), (-2.2, 0.8), (0.0, 0.8), (2.2, 0.8)), ("front", -2.3, True), 17, teto)
    return w, d, h


def estudio_b():
    w, d, h = 3.9, 3.4, 2.75
    panel = textured("acustico", "#a79f97", "#b5ada5", 26, 0.95, 3.0)
    shell(w, d, h, "wood", panel, panel)
    seam = mat("#8a837c", 0.9)
    for i in range(1, 5):
        box((0.008, 0.008, h - 0.35), (-w / 2 + i * w / 5, d / 2 - 0.002, (h - 0.35) / 2), seam, 0)
        box((0.008, 0.008, h - 0.35), (-w / 2 + 0.002, -d / 2 + i * d / 5, (h - 0.35) / 2), seam, 0)
    wine = mat("#2c0f19", 0.7)
    box((w + 0.14, 0.5, 0.26), (-0.07, d / 2 - 0.24, h - 0.13), wine, 0.01)
    box((0.5, d - 0.5, 0.26), (-w / 2 + 0.18, -0.24, h - 0.13), wine, 0.01)
    for x in (-1.2, 0.0, 1.2):
        spot_disc((x, d / 2 - 0.3, h - 0.275), 12)
    spot_disc((-w / 2 + 0.25, -0.3, h - 0.275), 10)
    ac_unit((-0.85, d / 2 - 0.62, 2.12))

    def bench():
        wood = mat("#3a1d12", 0.35)
        plaid = tartan()
        for x in (-0.82, 0.82):
            for y in (-0.3, 0.3):
                bar((x, y, 0), (x, y, 0.62 if y < 0 else 0.86), 0.03, wood)
            box((0.1, 0.72, 0.055), (x, 0, 0.64), wood, 0.018)
        box((1.65, 0.68, 0.07), (0, 0, 0.3), wood, 0.012)
        box((1.54, 0.6, 0.14), (0, -0.03, 0.41), plaid, 0.055, segments=3)
        box((1.54, 0.14, 0.42), (0, 0.27, 0.68), plaid, 0.06, (math.radians(-10), 0, 0), 3)
    place(bench, (-0.75, d / 2 - 0.48, 0), 0)

    def station():
        side = mat("#6a6663", 0.55)
        box((1.5, 0.68, 0.05), (0, 0, 0.77), mat("#161315", 0.3), 0.008)
        box((1.53, 0.71, 0.025), (0, 0, 0.745), mat("#8a4a22", 0.35), 0.006)
        for x in (-0.62, 0.62):
            box((0.22, 0.6, 0.73), (x, 0, 0.365), side, 0.012)
        place(speaker, (-0.55, 0.12, 0.8), math.radians(20))
        place(speaker, (0.55, 0.12, 0.8), math.radians(-20))
        place(laptop, (0.0, -0.08, 0.8), 0, "#4d6fd0", 2.0)
        metal = mat("#121113", 0.35, 0.3)
        bar((0.3, 0.28, 0.8), (0.34, 0.25, 1.2), 0.012, metal)
        bar((0.34, 0.25, 1.2), (0.18, 0.0, 1.28), 0.012, metal)
        cyl(0.032, 0.13, (0.17, -0.03, 1.27), metal, (math.radians(70), 0, 0.5))
        bpy_ring((0.12, -0.12, 1.27), 0.075, 0.006, metal, segments=20)
        box((0.22, 0.18, 0.05), (-0.26, -0.14, 0.82), mat("#1b1b1e", 0.4), 0.01)
    place(station, (-w / 2 + 0.55, -0.45, 0), math.pi / 2)
    place(shell_chair, (-0.55, -0.45, 0), math.radians(-90))
    place(frame_chair, (0.65, -0.95, 0), math.radians(-150))
    place(frame_chair, (1.35, d / 2 - 0.5, 0), math.radians(20))
    def open_door():
        door_frame((0, 0, 0))
        box((0.86, 0.05, 2.08), (0.62, -0.4, 1.05), textured("door", "#14100f", "#231c19", (2, 2, 26), 0.35), 0.006, (0, 0, math.radians(-62)))
        box((0.46, 0.012, 0.1), (0.6, -0.436, 1.72), mat("#d9d7d2", 0.5), 0.002, (0, 0, math.radians(-62)))
        label("ESTÚDIO B", 0.062, (0.594, -0.447, 1.72), mat("#171515", 0.6), (math.pi / 2, 0, math.radians(-62)))
    place(open_door, (w / 2 - 0.62, d / 2 - 0.06, 0), 0)
    area((0.2, -0.4, 3.0), 2.0, 42, "#ffe9cf")
    def acabamento():
        wine = mat("#2c0f19", 0.7)
        box((w, 0.45, 0.22), (0, -d / 2 + 0.22, h - 0.11), wine, 0.01)
        box((0.45, d - 0.9, 0.22), (w / 2 - 0.22, 0, h - 0.11), wine, 0.01)
        seam = mat("#8a837c", 0.9)
        for i in range(1, 5):
            box((0.008, 0.008, h - 0.35), (-w / 2 + i * w / 5, -d / 2 + 0.002, (h - 0.35) / 2), seam, 0)
            box((0.008, 0.008, h - 0.35), (w / 2 - 0.002, -d / 2 + i * d / 5, (h - 0.35) / 2), seam, 0)
    closure(w, d, h, panel, panel, mat("#141012", 0.8), ((-0.7, -0.5), (0.6, -0.5), (0.0, 0.45)), None, 12, acabamento)
    return w, d, h


ROOMS = {
    "entrada": entrada,
    "recepcao": recepcao,
    "reuniao": reuniao,
    "equipe": equipe,
    "convivencia": convivencia,
    "estudio-b": estudio_b,
}


# ---------------------------------------------------------------- saída
def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIALS.clear()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.sample_clamp_indirect = 6.0
    scene.cycles.max_bounces = 5
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = linear("#8d807a")
    background.inputs["Strength"].default_value = 0.28
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.42
    return scene


def frame_camera(scene, w, d, h):
    lens, sensor, aspect = 62.0, 36.0, 4 / 3
    azimuth, elevation = math.radians(33), math.radians(27)
    target = Vector((-0.05, 0.1, h * 0.37))
    direction = Vector((math.sin(azimuth) * math.cos(elevation), -math.cos(azimuth) * math.cos(elevation), math.sin(elevation)))
    camera_data = bpy.data.cameras.new("cam")
    camera_data.lens, camera_data.sensor_width = lens, sensor
    camera = bpy.data.objects.new("cam", camera_data)
    link(camera)
    scene.camera = camera
    # afasta até todos os cantos caberem no quadro
    half_x = sensor / 2 / lens
    half_y = half_x / aspect
    forward = -direction
    right = forward.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(forward).normalized()
    distance = 2.0
    corners = [Vector((x, y, z)) for x in (-w / 2 - 0.2, w / 2 + 0.08) for y in (-d / 2 - 0.08, d / 2 + 0.2) for z in (-0.2, h)]
    for corner in corners:
        offset = corner - target
        depth = offset.dot(forward)
        distance = max(distance, abs(offset.dot(right)) / (half_x * 0.93) - depth, abs(offset.dot(up)) / (half_y * 0.93) - depth)
    camera.location = target + direction * distance
    camera.rotation_euler = forward.to_track_quat("-Z", "Y").to_euler()
    to_three = lambda v: [round(v.x, 3), round(v.z, 3), round(-v.y, 3)]
    fov = 2 * math.degrees(math.atan(half_y))
    return {"position": to_three(camera.location), "target": to_three(target), "fov": round(fov, 2), "aspect": round(aspect, 4)}


def walk_data(w, d):
    """Retângulos ocupados pelos móveis (coordenadas do three.js: x, z) e ponto de entrada."""
    bpy.context.view_layer.update()
    boxes = []
    for obj in bpy.context.scene.collection.objects:
        if obj.type not in {"MESH", "CURVE", "FONT"} or obj.get("grupo") != "moveis":
            continue
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        low = [min(c[i] for c in corners) for i in range(3)]
        high = [max(c[i] for c in corners) for i in range(3)]
        if low[2] > 1.15 or high[2] < 0.12:  # no alto ou rente ao chão: passa
            continue
        boxes.append([low[0], -high[1], high[0], -low[1]])
    merged = True
    while merged:
        merged = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                if a[0] <= b[2] + 0.03 and b[0] <= a[2] + 0.03 and a[1] <= b[3] + 0.03 and b[1] <= a[3] + 0.03:
                    union = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    area_of = lambda r: (r[2] - r[0]) * (r[3] - r[1])
                    # só une se a união não inventar muito espaço ocupado
                    if area_of(union) <= (area_of(a) + area_of(b)) * 1.25 + 0.02:
                        boxes[i] = union
                        boxes.pop(j)
                        merged = True
                        break
            if merged:
                break
    half = [w / 2 - 0.2, d / 2 - 0.2]

    def free(x, z):
        return all(not (r[0] - 0.24 < x < r[2] + 0.24 and r[1] - 0.24 < z < r[3] + 0.24) for r in boxes)

    # entra pelo canto da frente à direita (z positivo no three.js)
    candidates = [(half[0] - 0.15 - 0.2 * i, half[1] - 0.15 - 0.2 * j) for j in range(8) for i in range(10)]
    start = next((c for c in candidates if free(*c)), (0.0, half[1] - 0.2))
    return {
        "eye": EYE,
        "half": [round(v, 3) for v in half],
        "start": [round(v, 3) for v in start],
        "look": [round(-w * 0.16, 3), round(-d * 0.22, 3)],
        "obstacles": [[round(v, 3) for v in r] for r in boxes],
    }


def render_interior(scene, name, walk):
    data = bpy.data.cameras.new("inside")
    data.lens = 17
    camera = bpy.data.objects.new("inside", data)
    link(camera)
    start = Vector((walk["start"][0], -walk["start"][1], EYE))
    look = Vector((walk["look"][0], -walk["look"][1], 1.15))
    camera.location = start
    camera.rotation_euler = (look - start).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 800, 500
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(Path(ARGS[ARGS.index("--interior") + 1]) / f"{name}.png")
    bpy.ops.render.render(write_still=True)


def render_still(scene, name):
    scene.render.resolution_x, scene.render.resolution_y = (800, 600) if PREVIEW else (1440, 1080)
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.cycles.samples = 24 if PREVIEW else 96
    scene.cycles.use_denoising = True
    scene.render.filepath = str(OUT / f"{name}.png")
    hidden = [o for o in scene.collection.objects if o.get("grupo") == "fechamento" and o.type != "LIGHT"]
    for obj in hidden:
        obj.hide_render = True
    bpy.ops.render.render(write_still=True)
    for obj in hidden:
        obj.hide_render = False


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    result = bpy.context.view_layer.objects.active
    result.name = name
    return result


def unwrap(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    while obj.data.uv_layers:
        obj.data.uv_layers.remove(obj.data.uv_layers[0])
    obj.data.uv_layers.new(name="bake")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0016)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_atlas(scene, obj, name):
    """Assa luz e cor do objeto em uma textura e devolve o material final."""
    unwrap(obj)
    image = bpy.data.images.new(name, BAKE_SIZE, BAKE_SIZE, alpha=False, float_buffer=True)
    for slot in obj.material_slots:
        slot.material = slot.material.copy()  # cada atlas tem seus próprios materiais
        nodes = slot.material.node_tree.nodes
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        for other in nodes:
            other.select = False
        node.select = True
        nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    scene.cycles.samples = BAKE_SAMPLES
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 6
    # sem reflexos: assados, eles ficariam presos a um ângulo e clareariam superfícies escuras
    scene.render.bake.use_pass_glossy = False
    bpy.ops.object.bake(type="COMBINED")

    noisy, clean = OUT / f"{name}-ruido.png", OUT / f"{name}.bake.png"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    image.save_render(str(noisy), scene=scene)  # aplica a mesma curva de cor da imagem
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(noisy), "-vf", "nlmeans=s=2.2:p=5:r=9",
                    "-pix_fmt", "rgb24", str(clean)], check=True)
    noisy.unlink()

    final = bpy.data.materials.new(f"{name}-final")
    final.use_nodes = True
    texture = final.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = bpy.data.images.load(str(clean))
    final.node_tree.links.new(texture.outputs["Color"], principled(final).inputs["Base Color"])
    return final, clean


def assign(obj, material):
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.material_index = 0


def bake_and_export(scene, name):
    bpy.ops.object.select_all(action="DESELECT")
    meshes = [o for o in scene.collection.objects if o.type in {"MESH", "CURVE", "FONT"}]
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.convert(target="MESH")  # aplica chanfros e converte textos
    for obj in meshes:
        if obj.get("grupo") == "fechamento":
            group = obj.vertex_groups.new(name="fechamento")
            group.add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    architecture = [o for o in meshes if o.get("grupo") != "moveis"]
    furniture = [o for o in meshes if o.get("grupo") == "moveis"]
    base = join(architecture, "base")
    things = join(furniture, "moveis")

    shell_material, shell_file = bake_atlas(scene, base, f"{name}-estrutura")
    things_material, things_file = bake_atlas(scene, things, f"{name}-moveis")
    assign(base, shell_material)
    assign(things, things_material)

    # separa o fechamento, que a vista externa esconde (mesmas coordenadas na textura)
    bpy.ops.object.select_all(action="DESELECT")
    base.select_set(True)
    bpy.context.view_layer.objects.active = base
    base.vertex_groups.active_index = base.vertex_groups["fechamento"].index
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.vertex_group_select()
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    closing = next(o for o in bpy.context.selected_objects if o != base)
    closing.name = "fechamento"

    bpy.ops.object.select_all(action="DESELECT")
    for obj in (base, closing, things):
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f"{name}.glb"), use_selection=True, export_format="GLB", export_apply=True,
        export_image_format="JPEG", export_image_quality=84, export_lights=False, export_cameras=False,
        export_normals=False, export_animations=False,
    )
    shell_file.unlink(missing_ok=True)
    things_file.unlink(missing_ok=True)
    return sum(len(o.data.polygons) for o in (base, closing, things))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = [a for a in ARGS if a in ROOMS] or list(ROOMS)
    cameras_file = OUT / "cameras.json"
    cameras = json.loads(cameras_file.read_text(encoding="utf-8")) if cameras_file.exists() else {}
    for name in wanted:
        random.seed(7)
        STATE.update(group="moveis", ceiling=99.0)
        scene = setup()
        w, d, h = ROOMS[name]()
        walk = walk_data(w, d)
        cameras[name] = frame_camera(scene, w, d, h)
        cameras[name]["walk"] = walk
        if "--interior" in ARGS:
            render_interior(scene, name, walk)
            print(f"MAQUETE {name}: interior, obstaculos={len(walk['obstacles'])}", flush=True)
            continue
        if "--so-modelo" not in ARGS:
            render_still(scene, name)
        faces = 0 if PREVIEW else bake_and_export(scene, name)
        cameras_file.write_text(json.dumps(cameras, indent=2), encoding="utf-8")
        print(f"MAQUETE {name}: ok, faces={faces}", flush=True)


main()
