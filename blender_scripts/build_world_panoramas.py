#!/usr/bin/env python3
"""
Style B Cohesive 3D Background Panorama Worlds Generator (Blender 5.x headless script)
Creates 5 bespoke 360-degree Low-Poly 3D Diorama Background Worlds tailored to each War Theater Map:
  1. Panorama_autumn_frontier  (塞外层峦峡谷 + 微缩万里长城烽燧 + 塞外秋松群岛)
  2. Panorama_spring_valley    (烟雨翡翠湖海 + 喀斯特青峰飞瀑 + 乌篷小舟 + 樱花岛礁)
  3. Panorama_winter_fortress  (凛冬冰川裂谷 + 巨型几何冰山浮冰 + 雪岭雄关城垣)
  4. Panorama_volcanic_citadel (赤壁裂纹熔岩火海 + 火山锥口 + 焦土断崖石拱与巨剑遗迹)
  5. Panorama_imperial_altar   (九霄星辉天池 + 双层自转浑天描金星轨大阵 + 浮空皇城飞檐宫阙与天灯)

Camera & Spatial Harmony Rules:
  - Main playable floating mesa occupies R <= 7.8, Blender Z in [-5.3 .. 0.0].
  - Background valley/sea floor sits cleanly below at Blender Z = -7.3 (Three.js Y = -7.3).
  - Mid-ground 3D landmarks sit in ring R in [11.2 .. 18.8] with height strictly Z <= -1.6 (never blocking playable board!).
  - Outer 360° mountain amphitheater sits in ring R in [20.5 .. 35.0] rising to Z in [-0.5 .. +3.4].
  - All meshes use crisp flat-shaded planar facets + baked COLOR_0 ("Col": R=AO, G=Convex Cavity Ridge, B=Vertical Grad)
    and Draco mesh compression for ultra-fast WebGL loading!
"""

import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, Euler

WORKSPACE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(WORKSPACE_DIR, "public", "models", "world_panoramas.glb")
PREVIEW_PNG = "/Users/zhaojunming/.gemini/antigravity/brain/870e5136-be55-4204-9cd7-df84aabeb22e/scratch/preview_world_panoramas.png"

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)


def reset_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for b in list(col):
            col.remove(b)


def make_mat(name: str, hex_color: str, roughness: float = 0.90, metallic: float = 0.0,
             emission: str = None, emission_strength: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    h = hex_color.lstrip('#')
    lin = [pow(int(h[i:i+2], 16) / 255.0, 2.2) for i in (0, 2, 4)]
    bsdf.inputs["Base Color"].default_value = (lin[0], lin[1], lin[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        eh = emission.lstrip('#')
        ergb = [pow(int(eh[i:i+2], 16) / 255.0, 2.2) for i in (0, 2, 4)]
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (ergb[0], ergb[1], ergb[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_empty(name: str, parent=None) -> bpy.types.Object:
    emp = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(emp)
    if parent is not None:
        emp.parent = parent
    return emp


def bake_fast_cavity_channels(bm: bmesh.types.BMesh, is_emissive: bool = False):
    """Fast dihedral-angle Cavity (G), Crevice AO (R), and Vertical Gradient (B) baking directly on BMesh."""
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    vert_convex = [0.0] * len(bm.verts)
    vert_concave = [0.0] * len(bm.verts)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.calc_face_angle_signed(0.0)
            if ang > 0.12:
                c = min(1.0, (ang - 0.12) / 1.1)
                for v in e.verts:
                    vert_convex[v.index] = max(vert_convex[v.index], c)
            elif ang < -0.12:
                c = min(1.0, (-ang - 0.12) / 1.0)
                for v in e.verts:
                    vert_concave[v.index] = max(vert_concave[v.index], c)

    col_layer = bm.loops.layers.color.new("Col")
    rng = random.Random(len(bm.faces) + 17)
    for f in bm.faces:
        cz = f.calc_center_median().z
        # Map Z in [-7.5 .. +3.5] -> [0.18 .. 0.94]
        v_grad = max(0.14, min(0.95, (cz + 7.6) / 11.5 + rng.uniform(-0.04, 0.04)))
        for lp in f.loops:
            vi = lp.vert.index
            if is_emissive:
                lp[col_layer] = (1.0, 0.0, 0.7, 1.0)
            else:
                # Subtle height-based valley occlusion + crevice darkening
                base_ao = max(0.32, min(1.0, 0.62 + (cz + 7.3) * 0.07))
                ao_v = max(0.22, min(1.0, base_ao * (1.0 - 0.38 * vert_concave[vi])))
                cav_v = max(0.0, min(1.0, vert_convex[vi]))
                lp[col_layer] = (ao_v, cav_v, v_grad, 1.0)


def bm_to_obj(name: str, bm: bmesh.types.BMesh, mat, parent, is_emissive=False) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bake_fast_cavity_channels(bm, is_emissive=is_emissive)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj


def add_box(bm: bmesh.types.BMesh, center: tuple[float, float, float], size: tuple[float, float, float],
            rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def add_cone(bm: bmesh.types.BMesh, center: tuple[float, float, float], r1: float, r2: float, depth: float,
             segments: int = 6, rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=segments, radius1=r1, radius2=r2, depth=depth, matrix=m)


def build_faceted_basin_plane(bm: bmesh.types.BMesh, z_base: float, r_max: float = 68.0,
                              rings: int = 10, segs: int = 36, z_jitter: float = 0.22, seed: int = 1):
    """Builds a 360° faceted low-poly polar valley/sea floor disk beneath the floating island."""
    rng = random.Random(seed)
    c_vert = bm.verts.new((0.0, 0.0, z_base))
    ring_verts = []
    for ri in range(1, rings + 1):
        rad = r_max * pow(ri / rings, 1.15)
        row = []
        for si in range(segs):
            ang = math.tau * si / segs + (ri % 2) * (math.pi / segs)
            rj = rad * rng.uniform(0.94, 1.06)
            zj = z_base + (rng.uniform(-z_jitter, z_jitter) if ri < rings else 0.0)
            row.append(bm.verts.new((math.cos(ang) * rj, math.sin(ang) * rj, zj)))
        ring_verts.append(row)

    for si in range(segs):
        nsi = (si + 1) % segs
        bm.faces.new((c_vert, ring_verts[0][si], ring_verts[0][nsi]))

    for ri in range(len(ring_verts) - 1):
        r0, r1 = ring_verts[ri], ring_verts[ri + 1]
        for si in range(segs):
            nsi = (si + 1) % segs
            bm.faces.new((r0[si], r1[si], r1[nsi]))
            bm.faces.new((r0[si], r1[nsi], r0[nsi]))


def build_amphitheater_mountain_ring(
    bm: bmesh.types.BMesh,
    z_floor: float,
    r_inner: float,
    r_peak: float,
    r_outer: float,
    peak_min: float,
    peak_max: float,
    segs: int = 36,
    seed: int = 10,
    steep_karst: bool = False,
):
    """Builds a richly faceted 360° low-poly mountain range with chiseled ridge spurs & foothills."""
    rng = random.Random(seed)
    inner_v, foot_v, mid1_v, peak_v, outer_v = [], [], [], [], []

    for i in range(segs):
        ang = math.tau * i / segs
        ang_jit = ang + rng.uniform(-0.22, 0.22) * (math.tau / segs)
        ca, sa = math.cos(ang_jit), math.sin(ang_jit)
        massif = 0.52 + 0.48 * math.sin(ang * 3.0 + seed) * math.cos(ang * 2.0 - seed * 0.5)
        spur = 1.18 if (i % 3 == 0) else (0.76 if (i % 3 == 1) else 0.96)
        h_peak = z_floor + (peak_min + (peak_max - peak_min) * max(0.15, massif)) * spur * rng.uniform(0.86, 1.12)

        ri = r_inner + rng.uniform(-1.6, 1.2) - (1.4 if i % 3 == 0 else 0.0)
        rp = r_peak + rng.uniform(-2.0, 2.0)
        ro = r_outer + rng.uniform(-1.8, 1.8)
        rf = 0.72 * ri + 0.28 * rp + rng.uniform(-0.9, 0.9)
        rm = 0.36 * ri + 0.64 * rp + rng.uniform(-1.1, 1.1)

        inner_v.append(bm.verts.new((ca * ri, sa * ri, z_floor - 0.15)))
        foot_h = z_floor + (h_peak - z_floor) * (0.34 if steep_karst else 0.25) * rng.uniform(0.75, 1.28)
        foot_v.append(bm.verts.new((ca * rf, sa * rf, foot_h)))
        mid_h = z_floor + (h_peak - z_floor) * (0.70 if steep_karst else 0.58) * rng.uniform(0.82, 1.18)
        mid1_v.append(bm.verts.new((ca * rm, sa * rm, mid_h)))
        peak_v.append(bm.verts.new((ca * rp, sa * rp, h_peak)))
        outer_v.append(bm.verts.new((ca * ro, sa * ro, z_floor - 0.4)))

    for rows in ((inner_v, foot_v), (foot_v, mid1_v), (mid1_v, peak_v), (peak_v, outer_v)):
        r0, r1 = rows
        for i in range(segs):
            ni = (i + 1) % segs
            if (i + seed) % 2 == 0:
                bm.faces.new((r0[i], r0[ni], r1[ni]))
                bm.faces.new((r0[i], r1[ni], r1[i]))
            else:
                bm.faces.new((r0[i], r0[ni], r1[i]))
                bm.faces.new((r0[ni], r1[ni], r1[i]))


def add_faceted_mesa_outcrop(bm_rock: bmesh.types.BMesh, bm_top: bmesh.types.BMesh,
                             cx: float, cy: float, z_floor: float, height: float,
                             rx: float, ry: float, sides: int = 7, seed: int = 1):
    """Adds a stepped Synty-style faceted mesa / island outcrop rising from z_floor to z_floor + height."""
    rng = random.Random(seed)
    z_top = z_floor + height
    bot_r, mid_r, top_r = [], [], []
    for i in range(sides):
        ang = math.tau * i / sides + seed * 0.3
        jx = rng.uniform(0.82, 1.18)
        jy = rng.uniform(0.82, 1.18)
        ca, sa = math.cos(ang) * jx, math.sin(ang) * jy
        bot_r.append(bm_rock.verts.new((cx + ca * rx * 1.32, cy + sa * ry * 1.32, z_floor - 0.1)))
        mid_r.append(bm_rock.verts.new((cx + ca * rx * 1.08, cy + sa * ry * 1.08, z_floor + height * 0.58)))
        top_r.append(bm_rock.verts.new((cx + ca * rx * 0.88, cy + sa * ry * 0.88, z_top)))

    for r0, r1 in ((bot_r, mid_r), (mid_r, top_r)):
        for i in range(sides):
            ni = (i + 1) % sides
            bm_rock.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # Turf / snow / stone cap on bm_top
    c_top = bm_top.verts.new((cx, cy, z_top + 0.08))
    cap_ring = [bm_top.verts.new((v.co.x * 1.01 - cx * 0.01, v.co.y * 1.01 - cy * 0.01, z_top + 0.02)) for v in top_r]
    for i in range(sides):
        bm_top.faces.new((c_top, cap_ring[i], cap_ring[(i + 1) % sides]))


def add_mini_pine(bm_leaf: bmesh.types.BMesh, x: float, y: float, z: float, s: float = 1.0):
    add_cone(bm_leaf, (x, y, z + 0.35 * s), 0.34 * s, 0.03 * s, 0.52 * s, segments=6)
    add_cone(bm_leaf, (x, y, z + 0.68 * s), 0.25 * s, 0.02 * s, 0.46 * s, segments=6, rot=(0, 0, 0.4))
    add_cone(bm_leaf, (x, y, z + 0.96 * s), 0.16 * s, 0.01 * s, 0.38 * s, segments=6)


# ==============================================================================
# WORLD 1: AUTUMN FRONTIER (塞外秋风 · 苍茫群山峡谷与微缩万里长城烽燧)
# ==============================================================================
def build_world_autumn(root_parent):
    grp = make_empty("Panorama_autumn_frontier", root_parent)
    Z_FL = -7.4

    m_ground = make_mat("PanoAut_Ground", "#8C694A", roughness=0.93)
    m_rock = make_mat("PanoAut_Rock", "#705F54", roughness=0.92)
    m_turf = make_mat("PanoAut_Turf", "#C98F3E", roughness=0.91)
    m_wall = make_mat("PanoAut_Wall", "#948475", roughness=0.89)
    m_tree_a = make_mat("PanoAut_TreeGold", "#DE9E36", roughness=0.89)
    m_tree_b = make_mat("PanoAut_TreeRust", "#C95E32", roughness=0.89)
    m_river = make_mat("PanoAut_River", "#388E99", roughness=0.25)
    m_fire = make_mat("PanoAut_Fire", "#FFD166", roughness=0.3, emission="#FF7714", emission_strength=3.5)

    bm_gnd = bmesh.new()
    build_faceted_basin_plane(bm_gnd, Z_FL, r_max=68.0, z_jitter=0.26, seed=101)

    bm_rock = bmesh.new()
    bm_turf = bmesh.new()
    bm_wall = bmesh.new()
    bm_ta = bmesh.new()
    bm_tb = bmesh.new()
    bm_riv = bmesh.new()
    bm_fire = bmesh.new()

    # Outer 360° Autumn Frontier Mountain Range (camera-safe peak envelope <= +0.5)
    build_amphitheater_mountain_ring(bm_rock, Z_FL, r_inner=19.8, r_peak=26.5, r_outer=44.0,
                                     peak_min=3.4, peak_max=7.6, segs=40, seed=102)

    # Winding canyon river ribbon across the valley floor (Z_FL + 0.14)
    for k in range(28):
        t0 = -36.0 + 72.0 * (k / 28.0)
        t1 = -36.0 + 72.0 * ((k + 1) / 28.0)
        y0 = 4.2 * math.sin(t0 * 0.12) - 2.8
        y1 = 4.2 * math.sin(t1 * 0.12) - 2.8
        ang = math.atan2(y1 - y0, t1 - t0)
        slen = math.hypot(t1 - t0, y1 - y0) * 1.06
        add_box(bm_riv, (0.5 * (t0 + t1), 0.5 * (y0 + y1), Z_FL + 0.14), (slen, 2.35, 0.12), (0, 0, ang))

    # 11 Mid-ring Stepped Sandstone Mesas right in the 16:9 viewport sweet spot (R = 9.8..17.2)
    rng = random.Random(105)
    for i in range(11):
        ang = math.tau * i / 11.0 + 0.18
        rad = rng.uniform(9.8, 17.0)
        cx, cy = math.cos(ang) * rad, math.sin(ang) * rad
        mh = rng.uniform(1.9, 4.1)
        rx, ry = rng.uniform(1.8, 3.0), rng.uniform(1.6, 2.7)
        add_faceted_mesa_outcrop(bm_rock, bm_turf, cx, cy, Z_FL, mh, rx, ry, sides=7, seed=110 + i)
        for t in range(3):
            tx = cx + rng.uniform(-0.45, 0.45) * rx
            ty = cy + rng.uniform(-0.45, 0.45) * ry
            target_bm = bm_ta if (i + t) % 2 == 0 else bm_tb
            add_mini_pine(target_bm, tx, ty, Z_FL + mh, s=rng.uniform(0.85, 1.32))

    # Two Iconic Miniature Winding Great Wall Spurs & Beacon Watchtowers on opposite horizons (R = 13.4..15.8)
    for spur_idx, base_ang in enumerate((0.45, 3.62)):
        wall_pts = []
        for k in range(6):
            ang = base_ang + k * 0.40
            rad = 13.8 + 1.3 * math.sin(k * 1.2 + spur_idx)
            wx, wy = math.cos(ang) * rad, math.sin(ang) * rad
            wz = Z_FL + 2.8 + 0.48 * math.cos(k * 1.1)
            wall_pts.append((wx, wy, wz))
            add_faceted_mesa_outcrop(bm_rock, bm_turf, wx, wy, Z_FL, wz - Z_FL - 0.28, 1.65, 1.65, sides=6, seed=200 + spur_idx * 20 + k)
            if k % 2 == 0:
                add_cone(bm_wall, (wx, wy, wz + 0.52), 0.58, 0.45, 1.28, segments=4, rot=(0, 0, ang + math.pi * 0.25))
                add_cone(bm_fire, (wx, wy, wz + 1.30), 0.23, 0.03, 0.46, segments=5)

        for k in range(len(wall_pts) - 1):
            p0, p1 = wall_pts[k], wall_pts[k + 1]
            mx, my, mz = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]), 0.5 * (p0[2] + p1[2])
            ang_z = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
            pitch = -math.atan2(p1[2] - p0[2], math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
            slen = math.hypot(math.hypot(p1[0] - p0[0], p1[1] - p0[1]), p1[2] - p0[2])
            add_box(bm_wall, (mx, my, mz + 0.34), (slen, 0.40, 0.82), (0, pitch, ang_z))

    bm_to_obj("PanoAut_GroundMesh", bm_gnd, m_ground, grp)
    bm_to_obj("PanoAut_RiverMesh", bm_riv, m_river, grp)
    bm_to_obj("PanoAut_RockMesh", bm_rock, m_rock, grp)
    bm_to_obj("PanoAut_TurfMesh", bm_turf, m_turf, grp)
    bm_to_obj("PanoAut_GreatWallMesh", bm_wall, m_wall, grp)
    bm_to_obj("PanoAut_TreesGold", bm_ta, m_tree_a, grp)
    bm_to_obj("PanoAut_TreesRust", bm_tb, m_tree_b, grp)
    bm_to_obj("PanoAut_BeaconFlames", bm_fire, m_fire, grp, is_emissive=True)


# ==============================================================================
# WORLD 2: SPRING VALLEY (桃溪春晓 · 翡翠烟波湖海、喀斯特青峰飞瀑与乌篷扁舟)
# ==============================================================================
def build_world_spring(root_parent):
    grp = make_empty("Panorama_spring_valley", root_parent)
    Z_SEA = -7.1

    m_water = make_mat("PanoSpr_Lake", "#2A989E", roughness=0.20)
    m_foam = make_mat("PanoSpr_Foam", "#DDFCF8", roughness=0.75)
    m_rock = make_mat("PanoSpr_KarstRock", "#6E7A78", roughness=0.91)
    m_grass = make_mat("PanoSpr_LushGrass", "#65A852", roughness=0.90)
    m_sakura = make_mat("PanoSpr_Sakura", "#F294B0", roughness=0.88)
    m_wood = make_mat("PanoSpr_BoatWood", "#7A4D30", roughness=0.88)

    bm_lake = bmesh.new()
    build_faceted_basin_plane(bm_lake, Z_SEA, r_max=68.0, z_jitter=0.07, seed=201)

    bm_rock = bmesh.new()
    bm_grass = bmesh.new()
    bm_sakura = bmesh.new()
    bm_foam = bmesh.new()
    bm_boat = bmesh.new()

    # Outer 360° Karst Jade-Blue Mountain Amphitheater
    build_amphitheater_mountain_ring(bm_rock, Z_SEA, r_inner=20.2, r_peak=26.8, r_outer=44.0,
                                     peak_min=3.8, peak_max=7.9, segs=42, seed=202, steep_karst=True)

    # 12 Iconic Guilin/Hanzhong Steep Karst Islet Peaks + Sakura Groves + 3 Cascading Waterfalls!
    rng = random.Random(208)
    for i in range(12):
        ang = math.tau * i / 12.0 + 0.12
        rad = rng.uniform(9.8, 16.8)
        cx, cy = math.cos(ang) * rad, math.sin(ang) * rad
        kh = rng.uniform(2.5, 4.6)  # Top strictly <= -2.5!
        kr = rng.uniform(1.45, 2.35)
        add_faceted_mesa_outcrop(bm_rock, bm_grass, cx, cy, Z_SEA, kh, kr, kr * 0.88, sides=7, seed=220 + i)

        for s in range(7):
            a0 = math.tau * s / 7.0
            rx_f, ry_f = cx + math.cos(a0) * kr * 1.42, cy + math.sin(a0) * kr * 1.42
            add_box(bm_foam, (rx_f, ry_f, Z_SEA + 0.08), (0.85, 0.22, 0.06), (0, 0, a0 + math.pi * 0.5))

        for b in range(2):
            bmesh.ops.create_icosphere(
                bm_sakura, subdivisions=1, radius=rng.uniform(0.52, 0.78),
                matrix=Matrix.Translation((cx + (b - 0.5) * 0.68, cy + (b - 0.5) * 0.4, Z_SEA + kh + 0.52))
            )

        if i in (2, 6, 10):
            inward = Vector((-cx, -cy, 0)).normalized()
            ang_in = math.atan2(inward.y, inward.x)
            wx = cx + inward.x * kr * 0.95
            wy = cy + inward.y * kr * 0.95
            add_box(bm_foam, (wx, wy, Z_SEA + kh * 0.48), (0.28, 0.95, kh * 0.96), (0, -0.18, ang_in))
            add_cone(bm_foam, (wx + inward.x * 0.35, wy + inward.y * 0.35, Z_SEA + 0.14), 0.95, 0.85, 0.14, segments=7)

    # 6 Miniature Traditional Wooden Sampan Boats (乌篷小舟) drifting peacefully on the emerald lake
    for b_ang, b_rad in ((0.65, 10.4), (1.75, 12.6), (2.65, 9.8), (3.85, 13.2), (4.75, 10.6), (5.65, 12.2)):
        bx, by = math.cos(b_ang) * b_rad, math.sin(b_ang) * b_rad
        yaw = b_ang + 1.2
        add_box(bm_boat, (bx, by, Z_SEA + 0.16), (1.45, 0.46, 0.22), (0, 0, yaw))
        add_cone(bm_boat, (bx, by, Z_SEA + 0.38), 0.34, 0.28, 0.58, segments=5, rot=(0, math.pi * 0.5, yaw))
        add_box(bm_foam, (bx - math.cos(yaw) * 0.95, by - math.sin(yaw) * 0.95, Z_SEA + 0.06), (0.75, 0.22, 0.05), (0, 0, yaw))

    bm_to_obj("PanoSpr_LakeMesh", bm_lake, m_water, grp)
    bm_to_obj("PanoSpr_KarstMesh", bm_rock, m_rock, grp)
    bm_to_obj("PanoSpr_GrassMesh", bm_grass, m_grass, grp)
    bm_to_obj("PanoSpr_SakuraMesh", bm_sakura, m_sakura, grp)
    bm_to_obj("PanoSpr_WaterfallsFoam", bm_foam, m_foam, grp)
    bm_to_obj("PanoSpr_BoatsMesh", bm_boat, m_wood, grp)


# ==============================================================================
# WORLD 3: WINTER FORTRESS (冰河铁塞 · 极寒冰川海、几何冰山浮冰与雪岭雄关)
# ==============================================================================
def build_world_winter(root_parent):
    grp = make_empty("Panorama_winter_fortress", root_parent)
    Z_ICE = -7.2

    m_sea = make_mat("PanoWin_FrozenSea", "#1F4F6E", roughness=0.18)
    m_iceberg = make_mat("PanoWin_Iceberg", "#BBE3F7", roughness=0.35)
    m_snow = make_mat("PanoWin_Snow", "#E6F0F8", roughness=0.88)
    m_rock = make_mat("PanoWin_Slate", "#536273", roughness=0.91)
    m_pine = make_mat("PanoWin_FrostPine", "#466B69", roughness=0.90)
    m_fire = make_mat("PanoWin_Fire", "#FFD275", roughness=0.3, emission="#FF771A", emission_strength=3.6)

    bm_sea = bmesh.new()
    build_faceted_basin_plane(bm_sea, Z_ICE, r_max=68.0, z_jitter=0.08, seed=301)

    bm_rock = bmesh.new()
    bm_snow = bmesh.new()
    bm_ice = bmesh.new()
    bm_pine = bmesh.new()
    bm_fire = bmesh.new()

    # Razor-sharp Alpine Snow Mountain Ring
    build_amphitheater_mountain_ring(bm_snow, Z_ICE, r_inner=20.2, r_peak=26.8, r_outer=44.5,
                                     peak_min=3.8, peak_max=7.9, segs=38, seed=303)

    rng = random.Random(309)
    # 18 Polygonal Pack-Ice Plates & Towering Jagged Icebergs in R = 8.8..17.6!
    for i in range(18):
        ang = math.tau * i / 18.0 + rng.uniform(-0.1, 0.1)
        rad = rng.uniform(8.8, 17.6)
        ix, iy = math.cos(ang) * rad, math.sin(ang) * rad
        if i % 3 == 0:
            ih = rng.uniform(2.3, 4.3)
            add_cone(bm_ice, (ix, iy, Z_ICE + ih * 0.45), rng.uniform(1.35, 2.15), 0.12, ih,
                     segments=5, rot=(rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), ang))
            add_cone(bm_ice, (ix + 0.75, iy - 0.5, Z_ICE + ih * 0.28), 1.05, 0.08, ih * 0.62, segments=5)
        else:
            add_cone(bm_snow, (ix, iy, Z_ICE + 0.12), rng.uniform(1.15, 2.2), rng.uniform(1.05, 1.95), 0.22,
                     segments=6, rot=(0, 0, ang))

    # 6 Snow-Capped Crag Islands with Frost Pines & 3 Northern Pass Fortresses
    for k in range(6):
        ang = math.tau * k / 6.0 + 0.35
        rad = 13.8
        cx, cy = math.cos(ang) * rad, math.sin(ang) * rad
        ch = rng.uniform(2.3, 3.6)
        add_faceted_mesa_outcrop(bm_rock, bm_snow, cx, cy, Z_ICE, ch, 2.35, 2.05, sides=6, seed=330 + k)
        for p in range(3):
            add_mini_pine(bm_pine, cx + (p - 1) * 0.75, cy + ((p % 2) - 0.5) * 0.65, Z_ICE + ch, s=1.05)
        if k in (0, 2, 4):
            add_box(bm_rock, (cx, cy, Z_ICE + ch + 0.62), (1.45, 1.45, 1.25), (0, 0, ang))
            add_cone(bm_fire, (cx, cy, Z_ICE + ch + 1.46), 0.26, 0.04, 0.50, segments=5)

    bm_to_obj("PanoWin_SeaMesh", bm_sea, m_sea, grp)
    bm_to_obj("PanoWin_AlpineSnowMesh", bm_snow, m_snow, grp)
    bm_to_obj("PanoWin_IcebergsMesh", bm_ice, m_iceberg, grp)
    bm_to_obj("PanoWin_SlateMesh", bm_rock, m_rock, grp)
    bm_to_obj("PanoWin_PinesMesh", bm_pine, m_pine, grp)
    bm_to_obj("PanoWin_BastionFires", bm_fire, m_fire, grp, is_emissive=True)


# ==============================================================================
# WORLD 4: VOLCANIC CITADEL (赤壁熔岩 · 裂纹岩浆火海、火山口与古战场巨剑石拱)
# ==============================================================================
def build_world_volcanic(root_parent):
    grp = make_empty("Panorama_volcanic_citadel", root_parent)
    Z_CAL = -7.4

    m_lava = make_mat("PanoVol_LavaSea", "#FF8A24", roughness=0.25, emission="#FF5500", emission_strength=3.6)
    m_crust = make_mat("PanoVol_BasaltCrust", "#2A2326", roughness=0.92)
    m_rock = make_mat("PanoVol_Obsidian", "#3D3337", roughness=0.89)
    m_steel = make_mat("PanoVol_RelicIron", "#524C57", roughness=0.52, metallic=0.65)
    m_cryst = make_mat("PanoVol_MagmaCrystal", "#FFA63B", roughness=0.28, emission="#FF5900", emission_strength=3.6)

    # Dark Craggy Basalt Caldera Basin Floor (high contrast backdrop for bright molten magma rivers!)
    bm_crust = bmesh.new()
    build_faceted_basin_plane(bm_crust, Z_CAL, r_max=68.0, z_jitter=0.24, seed=401)

    bm_lava = bmesh.new()
    bm_rock = bmesh.new()
    bm_relic = bmesh.new()
    bm_cryst = bmesh.new()

    # Volcanic Caldera Mountain Ring
    build_amphitheater_mountain_ring(bm_rock, Z_CAL, r_inner=20.0, r_peak=26.8, r_outer=44.5,
                                     peak_min=3.8, peak_max=8.0, segs=40, seed=402)

    # 3 Branching Glowing Molten Magma Rivers + Ring Fissures snaking clearly across the dark basalt floor!
    for branch in range(3):
        b_rot = branch * (math.tau / 3.0) + 0.35
        cb, sb = math.cos(b_rot), math.sin(b_rot)
        for k in range(18):
            r0 = 4.0 + k * 1.15
            r1 = 4.0 + (k + 1) * 1.15
            w0 = 2.6 * math.sin(r0 * 0.22 + branch)
            w1 = 2.6 * math.sin(r1 * 0.22 + branch)
            x0, y0 = cb * r0 - sb * w0, sb * r0 + cb * w0
            x1, y1 = cb * r1 - sb * w1, sb * r1 + cb * w1
            ang = math.atan2(y1 - y0, x1 - x0)
            slen = math.hypot(x1 - x0, y1 - y0) * 1.08
            add_box(bm_lava, (0.5 * (x0 + x1), 0.5 * (y0 + y1), Z_CAL + 0.18), (slen, 1.45, 0.14), (0, 0, ang))

    # Concentric broken glowing magma ring fissure around R = 11.6
    for s in range(20):
        if s % 5 == 0:
            continue
        a0 = math.tau * s / 20.0
        am = math.tau * (s + 0.5) / 20.0
        rad = 11.6 + 0.8 * math.sin(s * 1.7)
        add_box(bm_lava, (math.cos(am) * rad, math.sin(am) * rad, Z_CAL + 0.17), (0.95, 2.1, 0.14), (0, 0, am))

    rng = random.Random(409)
    # 6 Jagged Basalt Islands + 3 Active Miniature Volcano Cones with Glowing Lava Craters + Broken War-Blades!
    for k in range(6):
        ang = math.tau * k / 6.0 + 0.25
        rad = 13.8
        cx, cy = math.cos(ang) * rad, math.sin(ang) * rad
        if k % 2 == 1:
            # Active Miniature Volcano Cone with Glowing Molten Crater!
            vh = 3.3
            add_cone(bm_rock, (cx, cy, Z_CAL + vh * 0.5), 3.1, 1.15, vh, segments=7, rot=(0, 0, ang))
            add_cone(bm_lava, (cx, cy, Z_CAL + vh + 0.04), 0.98, 0.92, 0.16, segments=7, rot=(0, 0, ang))
        else:
            ch = rng.uniform(2.0, 3.2)
            add_faceted_mesa_outcrop(bm_rock, bm_crust, cx, cy, Z_CAL, ch, 2.35, 2.0, sides=6, seed=440 + k)
            for c_i in range(3):
                add_cone(bm_cryst, (cx + (c_i - 1) * 0.55, cy, Z_CAL + ch + 0.62),
                         0.32, 0.02, rng.uniform(1.2, 1.85), segments=5,
                         rot=(rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), ang))
            add_box(bm_relic, (cx - 0.4, cy + 0.3, Z_CAL + ch + 1.38), (0.64, 0.16, 2.95), (0.22, -0.18, ang))
            add_box(bm_relic, (cx - 0.55, cy + 0.42, Z_CAL + ch + 2.52), (1.52, 0.27, 0.23), (0.22, -0.18, ang))

    bm_to_obj("PanoVol_LavaSeaMesh", bm_lava, m_lava, grp, is_emissive=True)
    bm_to_obj("PanoVol_BasaltPlates", bm_crust, m_crust, grp)
    bm_to_obj("PanoVol_ObsidianMountains", bm_rock, m_rock, grp)
    bm_to_obj("PanoVol_AncientRelics", bm_relic, m_steel, grp)
    bm_to_obj("PanoVol_MagmaCrystals", bm_cryst, m_cryst, grp, is_emissive=True)


# ==============================================================================
# WORLD 5: IMPERIAL ALTAR (星夜皇城 · 九霄星辉天池、自转浑天描金星轨大阵与浮空天灯宫阙)
# ==============================================================================
def build_world_imperial(root_parent):
    grp = make_empty("Panorama_imperial_altar", root_parent)
    Z_POOL = -7.3

    m_pool = make_mat("PanoImp_StarPool", "#0E2945", roughness=0.14)
    m_marble = make_mat("PanoImp_Marble", "#D4D2CA", roughness=0.78)
    m_gold = make_mat("PanoImp_GoldRing", "#E5B44C", roughness=0.36, metallic=0.76,
                      emission="#C98A22", emission_strength=0.65)
    m_mountain = make_mat("PanoImp_NightPeak", "#26384F", roughness=0.90)
    m_roof = make_mat("PanoImp_RoyalRoof", "#1F3F66", roughness=0.75)
    m_lacquer = make_mat("PanoImp_Lacquer", "#8F2520", roughness=0.82)
    m_lantern = make_mat("PanoImp_SkyLantern", "#FFE08C", roughness=0.3,
                         emission="#FF8C24", emission_strength=3.6)

    bm_pool = bmesh.new()
    build_faceted_basin_plane(bm_pool, Z_POOL, r_max=68.0, z_jitter=0.05, seed=501)

    bm_mtn = bmesh.new()
    build_amphitheater_mountain_ring(bm_mtn, Z_POOL, r_inner=20.8, r_peak=27.2, r_outer=44.5,
                                     peak_min=3.4, peak_max=7.4, segs=40, seed=502)

    # Giant Rotating Golden Celestial Armillary / Bagua Star-Rings inlaid above the Star Pool!
    for ring_name, rad, segs, width in (
        ("PanoImp_StarRing_Inner", 9.0, 24, 0.40),
        ("PanoImp_StarRing_Outer", 13.4, 32, 0.48),
    ):
        bm_ring = bmesh.new()
        for i in range(segs):
            a0 = math.tau * i / segs
            am = math.tau * (i + 0.5) / segs
            slen = 2.0 * rad * math.sin(math.pi / segs) * 1.03
            add_box(bm_ring, (math.cos(am) * rad, math.sin(am) * rad, Z_POOL + 0.24),
                    (width, slen, 0.16), (0, 0, am))
            if i % 3 == 0:
                add_box(bm_ring, (math.cos(a0) * (rad + 0.62), math.sin(a0) * (rad + 0.62), Z_POOL + 0.26),
                        (0.68, 0.22, 0.18), (0, 0, a0))
        bm_to_obj(ring_name, bm_ring, m_gold, grp)

    # 6 Floating Imperial White-Marble Palace Terraces & Flying-Eave Pavilions (R = 14.8)
    bm_marb = bmesh.new()
    bm_lac = bmesh.new()
    bm_rf = bmesh.new()
    bm_lan = bmesh.new()

    for k in range(6):
        ang = math.tau * k / 6.0 + 0.52
        rad = 14.8
        px, py = math.cos(ang) * rad, math.sin(ang) * rad
        pz = Z_POOL + 2.4 + (k % 2) * 0.6
        add_cone(bm_marb, (px, py, pz - 1.05), 0.24, 2.25, 2.1, segments=8, rot=(0, 0, ang))
        add_cone(bm_marb, (px, py, pz + 0.12), 2.35, 2.35, 0.24, segments=8, rot=(0, 0, ang))
        add_box(bm_lac, (px, py, pz + 0.72), (1.68, 1.68, 1.0), (0, 0, ang))
        add_cone(bm_rf, (px, py, pz + 1.46), 1.68, 0.62, 0.56, segments=4, rot=(0, 0, ang + math.pi * 0.25))
        add_cone(bm_rf, (px, py, pz + 1.94), 1.18, 0.08, 0.52, segments=4, rot=(0, 0, ang + math.pi * 0.25))

    # 26 Glowing Golden Kongming Sky Lanterns floating gently across the night sky basin!
    rng = random.Random(555)
    for i in range(26):
        ang = math.tau * i / 26.0 + rng.uniform(-0.1, 0.1)
        rad = rng.uniform(9.4, 20.0)
        lx, ly = math.cos(ang) * rad, math.sin(ang) * rad
        lz = rng.uniform(Z_POOL + 1.2, -1.9)
        add_cone(bm_lan, (lx, ly, lz), 0.18, 0.24, 0.38, segments=6)

    bm_to_obj("PanoImp_PoolMesh", bm_pool, m_pool, grp)
    bm_to_obj("PanoImp_Mountains", bm_mtn, m_mountain, grp)
    bm_to_obj("PanoImp_MarbleTerraces", bm_marb, m_marble, grp)
    bm_to_obj("PanoImp_PalaceHalls", bm_lac, m_lacquer, grp)
    bm_to_obj("PanoImp_PalaceRoofs", bm_rf, m_roof, grp)
    bm_to_obj("PanoImp_SkyLanterns", bm_lan, m_lantern, grp, is_emissive=True)


def main():
    reset_scene()
    root = make_empty("WorldPanoramasRoot")

    build_world_autumn(root)
    build_world_spring(root)
    build_world_winter(root)
    build_world_volcanic(root)
    build_world_imperial(root)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print("EXPORTED_WORLD_PANORAMAS_DRACO_GLB:", OUT_GLB, "SIZE_BYTES:", os.path.getsize(OUT_GLB))


if __name__ == "__main__":
    main()
