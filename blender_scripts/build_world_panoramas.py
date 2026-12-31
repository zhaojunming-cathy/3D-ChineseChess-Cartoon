#!/usr/bin/env python3
"""
AAA High-Craft Companion Sky Islets Sculptor (Blender 5.x headless script)
Matches the exact miniature craftsmanship, polygon bevel density, and 10-ray BVHTree Raycast AO + Cavity
encoding of `board_diorama.glb` (inspired by Bad North & Style B Concept Art).

Eliminates crude big-triangle valley floors and zigzag mountain walls completely!
Instead, crafts 3 ultra-detailed miniature floating companion islets per War Theater Map:
  1. Panorama_autumn_frontier  (榫卯木构烽火台浮岛 · 古战场界碑枫林浮岛 · 塞外军帐营哨浮岛)
  2. Panorama_spring_valley    (重檐临水古亭飞瀑浮岛 · 飞檐汉阙樱林浮岛 · 苔石花灯小浮岛)
  3. Panorama_winter_fortress  (灰岩垛口烽燧冰凌浮岛 · 寒晶冰瀑尖碑浮岛 · 拒马雪帐哨所浮岛)
  4. Panorama_volcanic_citadel (黑曜祭坛断剑残碑浮岛 · 喷涌岩浆火山瀑浮岛 · 焦土古石拱赤晶浮岛)
  5. Panorama_imperial_altar   (汉白玉重檐飞阁宫灯浮岛 · 描金浑天仪华表浮岛 · 九鼎圣火祭坛浮岛)
"""

import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

WORKSPACE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(WORKSPACE_DIR, "public", "models", "world_panoramas.glb")

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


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


def make_empty(name: str, parent=None, loc=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    emp = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(emp)
    emp.location = loc
    if parent is not None:
        emp.parent = parent
    return emp


def raw_mesh_obj(name: str, bm: bmesh.types.BMesh, mat, parent, is_emissive: bool = False) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.parent = parent
    obj["is_emissive"] = is_emissive
    return obj


def add_box(bm: bmesh.types.BMesh, center: tuple[float, float, float], size: tuple[float, float, float],
            rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def add_cone(bm: bmesh.types.BMesh, center: tuple[float, float, float], r1: float, r2: float, depth: float,
             segments: int = 6, rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4()
    return bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=segments,
                                 radius1=r1, radius2=r2, depth=depth, matrix=m)


# ==============================================================================
# SHARED HIGH-CRAFT MINIATURE SCULPTING PRIMITIVES (MATCHING MAIN BOARD DENSITY)
# ==============================================================================

def sculpt_floating_islet_base(
    islet_parent: bpy.types.Object,
    prefix: str,
    radius_x: float,
    radius_y: float,
    cliff_depth: float,
    mat_rock,
    mat_top,
    seed: int,
    has_waterfall: bool = False,
    mat_water=None,
    mat_foam=None,
    has_icicles: bool = False,
    mat_ice=None,
) -> list[bpy.types.Object]:
    """
    Sculpts an angular, finely faceted floating rock islet matching `board_diorama.glb`:
    - 22-segment fractured stone cliff with 5 tapering tiers & asymmetric stalactite roots
    - 5 protruding low-poly rock buttresses + 2 hovering underside rock shards
    - Beveled organic turf/snow/marble plateau cap
    - Optional cascading crystal/lava waterfall & billowing mist foam off the inner cliff face!
    """
    rng = random.Random(seed)
    objs = []
    N_SEG = 22

    def rim_xy(ang: float) -> tuple[float, float]:
        ca, sa = math.cos(ang), math.sin(ang)
        p = 4.4
        denom = pow(pow(abs(ca) / radius_x, p) + pow(abs(sa) / radius_y, p), 1.0 / p)
        r = (1.0 / max(denom, 1e-4)) * (
            1.0 + 0.11 * math.sin(ang * 3.0 + seed) + 0.07 * math.cos(ang * 5.0 - seed * 0.7)
        )
        return ca * r, sa * r

    # 1. Plateau Top Cap (beveled 2-ring faceted cap)
    bm_top = bmesh.new()
    c_v = bm_top.verts.new((0.0, 0.0, 0.02))
    mid_ring, out_ring, lip_ring = [], [], []
    for i in range(N_SEG):
        ang = math.tau * i / N_SEG
        ox, oy = rim_xy(ang)
        mid_ring.append(bm_top.verts.new((ox * 0.55, oy * 0.55, 0.015 + rng.uniform(-0.012, 0.012))))
        out_ring.append(bm_top.verts.new((ox, oy, -0.02 + rng.uniform(-0.015, 0.015))))
        lip_ring.append(bm_top.verts.new((ox * 0.99, oy * 0.99, -0.13)))

    for i in range(N_SEG):
        ni = (i + 1) % N_SEG
        bm_top.faces.new((c_v, mid_ring[i], mid_ring[ni]))
        bm_top.faces.new((mid_ring[i], out_ring[i], out_ring[ni], mid_ring[ni]))
        bm_top.faces.new((out_ring[i], lip_ring[i], lip_ring[ni], out_ring[ni]))

    objs.append(raw_mesh_obj(f"{prefix}_Cap", bm_top, mat_top, islet_parent))

    # 2. 5-Tier Craggy Inverted Stalactite Cliff + Protruding Buttresses
    bm_cliff = bmesh.new()
    tiers = [
        (-0.09, 0.985, 0.01, 0.01),
        (-0.52 * cliff_depth * 0.45, 0.92, 0.08, 0.09),
        (-0.48 * cliff_depth, 0.72, 0.12, 0.14),
        (-0.76 * cliff_depth, 0.44, 0.13, 0.14),
        (-0.94 * cliff_depth, 0.18, 0.09, 0.09),
    ]
    c_rings = []
    for t_i, (z_lvl, sc, r_j, z_j) in enumerate(tiers):
        ring = []
        tw = t_i * 0.11
        for i in range(N_SEG):
            ang = math.tau * i / N_SEG + tw
            ox, oy = rim_xy(ang)
            rj = 1.0 + (rng.uniform(-r_j, r_j) if t_i > 0 else 0.0)
            zj = z_lvl + (rng.uniform(-z_j, z_j) if t_i > 0 else 0.0)
            ring.append(bm_cliff.verts.new((ox * sc * rj, oy * sc * rj, zj)))
        c_rings.append(ring)

    for t_i in range(len(c_rings) - 1):
        r0, r1 = c_rings[t_i], c_rings[t_i + 1]
        for i in range(N_SEG):
            ni = (i + 1) % N_SEG
            if (i + t_i) % 2 == 0:
                bm_cliff.faces.new((r0[i], r0[ni], r1[ni]))
                bm_cliff.faces.new((r0[i], r1[ni], r1[i]))
            else:
                bm_cliff.faces.new((r0[i], r0[ni], r1[i]))
                bm_cliff.faces.new((r0[ni], r1[ni], r1[i]))

    apex = bm_cliff.verts.new((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), -cliff_depth * 1.08))
    bot = c_rings[-1]
    for i in range(N_SEG):
        bm_cliff.faces.new((bot[i], bot[(i + 1) % N_SEG], apex))

    # 5 Protruding angular rock buttresses
    for b_i in range(5):
        ang = math.tau * b_i / 5.0 + 0.4
        ox, oy = rim_xy(ang)
        res = bmesh.ops.create_icosphere(bm_cliff, subdivisions=1, radius=rng.uniform(0.32, 0.48))
        bz = -cliff_depth * rng.uniform(0.24, 0.52)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.8, 1.25) + ox * 0.84
            v.co.y = v.co.y * rng.uniform(0.8, 1.25) + oy * 0.84
            v.co.z = min(-0.14, v.co.z * rng.uniform(0.9, 1.35) + bz)

    # 2 Small detached floating rock shards hovering beneath the islet
    for s_i in range(2):
        ang = seed + s_i * 2.6
        res = bmesh.ops.create_icosphere(bm_cliff, subdivisions=1, radius=rng.uniform(0.18, 0.26))
        sx = math.cos(ang) * radius_x * 0.72
        sy = math.sin(ang) * radius_y * 0.72
        sz = -cliff_depth * rng.uniform(0.75, 1.05)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.75, 1.3) + sx
            v.co.y = v.co.y * rng.uniform(0.75, 1.3) + sy
            v.co.z = v.co.z * rng.uniform(0.7, 1.2) + sz

    objs.append(raw_mesh_obj(f"{prefix}_Cliff", bm_cliff, mat_rock, islet_parent))

    # Optional Hanging Icicles
    if has_icicles and mat_ice is not None:
        bm_ic = bmesh.new()
        for k in range(7):
            ang = math.tau * k / 7.0 + 0.2
            ox, oy = rim_xy(ang)
            ih = rng.uniform(0.45, 0.85)
            add_cone(bm_ic, (ox * 0.92, oy * 0.92, -0.18 - ih * 0.45), 0.11, 0.01, ih, segments=5, rot=(math.pi, 0, ang))
        objs.append(raw_mesh_obj(f"{prefix}_Icicles", bm_ic, mat_ice, islet_parent))

    # Optional Miniature Spring Pool + Cascading Cliff Waterfall facing inward (-Y / origin)
    if has_waterfall and mat_water is not None and mat_foam is not None:
        bm_w = bmesh.new()
        bm_f = bmesh.new()
        # Small faceted spring pond on top
        add_cone(bm_w, (0.0, -radius_y * 0.42, 0.025), 0.48, 0.46, 0.04, segments=7)
        bx, by = rim_xy(-math.pi * 0.5)
        steps = [
            (0.0, 0.02, 0.30),
            (-0.10, -0.18, 0.28),
            (-0.20, -0.58, 0.25),
            (-0.28, -1.15, 0.21),
            (-0.34, -1.85, 0.16),
        ]
        rings_w = []
        for idx_s, (dy_out, dz_w, hw_w) in enumerate(steps):
            py = by + dy_out
            rings_w.append([
                bm_w.verts.new((bx - hw_w, py, dz_w)),
                bm_w.verts.new((bx, py - 0.03, dz_w + 0.02)),
                bm_w.verts.new((bx + hw_w, py, dz_w)),
            ])
            if idx_s in (0, 2):
                add_box(bm_f, (bx, py - 0.02, dz_w + 0.02), (hw_w * 1.9, 0.08, 0.05))
        for idx_s in range(len(rings_w) - 1):
            r0, r1 = rings_w[idx_s], rings_w[idx_s + 1]
            for j in range(2):
                bm_w.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
        # Mist puff at waterfall tail
        for m_x, m_rad in ((-0.16, 0.20), (0.0, 0.27), (0.16, 0.19)):
            res = bmesh.ops.create_icosphere(bm_f, subdivisions=1, radius=m_rad)
            for v in res["verts"]:
                v.co.x = v.co.x + bx + m_x
                v.co.y = v.co.y * 0.9 + by - 0.36
                v.co.z = v.co.z * 0.75 - 1.88
        is_lava = "Lava" in mat_water.name
        objs.append(raw_mesh_obj(f"{prefix}_Waterfall", bm_w, mat_water, islet_parent, is_emissive=is_lava))
        objs.append(raw_mesh_obj(f"{prefix}_WaterfallFoam", bm_f, mat_foam, islet_parent, is_emissive=is_lava))

    return objs


def add_highcraft_conifer(bm_trunk: bmesh.types.BMesh, bm_needles: bmesh.types.BMesh,
                          pos: tuple[float, float, float], scale: float, seed: int):
    rng = random.Random(seed)
    px, py, pz = pos
    add_cone(bm_trunk, (px, py, pz + 0.20 * scale), 0.085 * scale, 0.045 * scale, 0.44 * scale, segments=6)
    tiers = [
        (0.52 * scale, 0.44 * scale, 0.50 * scale),
        (0.84 * scale, 0.36 * scale, 0.44 * scale),
        (1.12 * scale, 0.27 * scale, 0.40 * scale),
        (1.36 * scale, 0.18 * scale, 0.34 * scale),
    ]
    for idx, (zc, rad, h) in enumerate(tiers):
        res = add_cone(bm_needles, (px, py, pz + zc), rad, 0.02 * scale, h, segments=7,
                       rot=(rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), idx * 0.45))
        for v in res["verts"]:
            if v.co.z < pz + zc:
                v.co.z += rng.uniform(-0.03, 0.03) * scale


def add_highcraft_deciduous(bm_trunk: bmesh.types.BMesh, bm_leaf: bmesh.types.BMesh,
                            pos: tuple[float, float, float], scale: float, seed: int):
    rng = random.Random(seed)
    px, py, pz = pos
    ht = 0.78 * scale
    add_cone(bm_trunk, (px, py, pz + ht * 0.48), 0.10 * scale, 0.052 * scale, ht, segments=6)
    for side, yaw in ((1, 0.5), (-1, 2.3)):
        add_cone(bm_trunk, (px + 0.08 * side * scale, py, pz + ht * 0.78),
                 0.042 * scale, 0.02 * scale, 0.36 * scale, segments=5, rot=(0.45 * side, 0.22, yaw))
    lobes = [
        (0.0, 0.0, ht * 1.10, 0.44 * scale),
        (0.22 * scale, 0.12 * scale, ht * 0.94, 0.31 * scale),
        (-0.20 * scale, -0.13 * scale, ht * 0.98, 0.33 * scale),
    ]
    for lx, ly, lz, lrad in lobes:
        res = bmesh.ops.create_icosphere(bm_leaf, subdivisions=1, radius=lrad)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.88, 1.14) + px + lx
            v.co.y = v.co.y * rng.uniform(0.88, 1.14) + py + ly
            v.co.z = v.co.z * rng.uniform(0.80, 1.06) + pz + lz


def add_boulder_cluster(bm_stone: bmesh.types.BMesh, pos: tuple[float, float, float], rad: float, seed: int):
    rng = random.Random(seed)
    px, py, pz = pos
    for k, sc in enumerate((1.0, 0.62)):
        res = bmesh.ops.create_icosphere(bm_stone, subdivisions=1, radius=rad * sc)
        ox = px + k * rad * 0.75
        oy = py - k * rad * 0.45
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.8, 1.25) + ox
            v.co.y = v.co.y * rng.uniform(0.8, 1.25) + oy
            v.co.z = max(pz - 0.05, v.co.z * rng.uniform(0.65, 0.95) + pz + rad * sc * 0.35)


def add_skeletal_watchtower(bm_light: bmesh.types.BMesh, bm_dark: bmesh.types.BMesh,
                            pos: tuple[float, float, float], scale: float):
    px, py, pz = pos
    s = scale
    bw_b, bw_d = 0.32 * s, 0.25 * s
    zd, ze = 0.84 * s, 1.36 * s
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bm_dark, (px + sx * 0.5 * (bw_b + bw_d), py + sy * 0.5 * (bw_b + bw_d), pz + zd * 0.48),
                    (0.058 * s, 0.058 * s, zd * 1.04), (sy * 0.08, -sx * 0.08, 0))
            add_box(bm_dark, (px + sx * bw_d, py + sy * bw_d, pz + 0.5 * (zd + ze)),
                    (0.048 * s, 0.048 * s, ze - zd))
    # Cross-braces & deck
    blen = math.hypot(2.0 * bw_d, zd * 0.8)
    bang = math.atan2(zd * 0.8, 2.0 * bw_d)
    for sy in (-1, 1):
        for ds in (-1, 1):
            add_box(bm_light, (px, py + sy * 0.5 * (bw_b + bw_d), pz + zd * 0.45),
                    (blen, 0.028 * s, 0.034 * s), (0, ds * bang, 0))
    add_box(bm_light, (px, py, pz + zd + 0.02 * s), (bw_d * 2.28, bw_d * 2.28, 0.04 * s))
    for sy in (-1, 1):
        add_box(bm_light, (px, py + sy * bw_d, pz + zd + 0.22 * s), (bw_d * 2.1, 0.035 * s, 0.038 * s))
    for sx in (-1, 1):
        add_box(bm_light, (px + sx * bw_d, py, pz + zd + 0.22 * s), (0.035 * s, bw_d * 2.1, 0.038 * s))
    add_cone(bm_dark, (px, py, pz + ze + 0.16 * s), bw_d * 1.82, 0.03 * s, 0.36 * s,
             segments=4, rot=(0, 0, math.pi * 0.25))


def add_stone_lantern(bm_stone: bmesh.types.BMesh, bm_glow: bmesh.types.BMesh,
                      pos: tuple[float, float, float], s: float = 1.0):
    px, py, pz = pos
    add_cone(bm_stone, (px, py, pz + 0.06 * s), 0.18 * s, 0.15 * s, 0.12 * s, segments=6)
    add_cone(bm_stone, (px, py, pz + 0.28 * s), 0.055 * s, 0.05 * s, 0.34 * s, segments=6)
    add_cone(bm_stone, (px, py, pz + 0.48 * s), 0.16 * s, 0.16 * s, 0.06 * s, segments=6)
    add_box(bm_glow, (px, py, pz + 0.59 * s), (0.16 * s, 0.16 * s, 0.16 * s))
    add_cone(bm_stone, (px, py, pz + 0.76 * s), 0.24 * s, 0.03 * s, 0.18 * s, segments=6)


# ==============================================================================
# 5 BESPOKE HIGH-CRAFT COMPANION SKY ISLET SETS
# ==============================================================================

# Companion Islet Anchor Coordinates (Blender X, Y, Z -> Three.js X, Z, -Y):
# Placed symmetrically/harmoniously around the main island (|X|<=5.8, |Y|<=6.2)
# so they frame BOTH 45° Diorama view AND South-North Mobile Portrait view!
ISLET_COORDS = (
    (-8.8, +7.2, -0.75),  # Islet 0: NW Upper-Left Horizon
    (+9.0, +6.6, -1.15),  # Islet 1: NE Upper-Right Horizon
    (+9.2, -5.6, -1.55),  # Islet 2: SE Mid-Right Flank
)


def build_world_autumn(root_parent) -> list[bpy.types.Object]:
    grp = make_empty("Panorama_autumn_frontier", root_parent)
    objs = []

    m_rock = make_mat("PanoAut_Rock", "#857262", roughness=0.92)
    m_turf = make_mat("PanoAut_Turf", "#DE9E42", roughness=0.90)
    m_wood = make_mat("PanoAut_Wood", "#A36F41", roughness=0.88)
    m_wdark = make_mat("PanoAut_WoodDark", "#634024", roughness=0.92)
    m_stone = make_mat("PanoAut_Stone", "#7F827E", roughness=0.90)
    m_gold = make_mat("PanoAut_FoliageGold", "#EAA934", roughness=0.88)
    m_rust = make_mat("PanoAut_FoliageRust", "#DC6436", roughness=0.88)
    m_water = make_mat("PanoAut_Water", "#56CBD0", roughness=0.18)
    m_foam = make_mat("PanoAut_Foam", "#E6FAF7", roughness=0.82)
    m_fire = make_mat("PanoAut_Fire", "#FFE38E", roughness=0.3, emission="#FF6E14", emission_strength=3.6)

    # Islet 0 (NW): Timber Truss Watchtower + Signal Brazier + Waterfall + Conifers
    isl0 = make_empty("Islet_autumn_frontier_0", grp, loc=ISLET_COORDS[0])
    objs.extend(sculpt_floating_islet_base(
        isl0, "Aut0", 1.95, 1.75, 2.75, m_rock, m_turf, 101,
        has_waterfall=True, mat_water=m_water, mat_foam=m_foam
    ))
    bm_wl, bm_wd, bm_pine, bm_st, bm_fr = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_skeletal_watchtower(bm_wl, bm_wd, (-0.25, 0.22, 0.0), 0.92)
    add_highcraft_conifer(bm_wd, bm_pine, (0.85, 0.52, 0.0), 1.05, 111)
    add_highcraft_conifer(bm_wd, bm_pine, (-1.05, -0.35, 0.0), 0.86, 112)
    add_boulder_cluster(bm_st, (0.55, -0.62, 0.0), 0.28, 113)
    add_cone(bm_st, (0.48, 0.12, 0.10), 0.22, 0.18, 0.20, segments=6)
    add_cone(bm_fr, (0.48, 0.12, 0.34), 0.16, 0.02, 0.34, segments=5)
    objs.extend([
        raw_mesh_obj("Aut0_Wood", bm_wl, m_wood, isl0),
        raw_mesh_obj("Aut0_WoodDark", bm_wd, m_wdark, isl0),
        raw_mesh_obj("Aut0_Pines", bm_pine, m_rust, isl0),
        raw_mesh_obj("Aut0_Stone", bm_st, m_stone, isl0),
        raw_mesh_obj("Aut0_BeaconFlames", bm_fr, m_fire, isl0, is_emissive=True),
    ])

    # Islet 1 (NE): Carved Stone Monument Stele & Autumn Maple Grove
    isl1 = make_empty("Islet_autumn_frontier_1", grp, loc=ISLET_COORDS[1])
    objs.extend(sculpt_floating_islet_base(isl1, "Aut1", 1.72, 1.58, 2.45, m_rock, m_turf, 102))
    bm_tr, bm_lg, bm_lr, bm_st1 = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_box(bm_st1, (-0.15, 0.05, 0.10), (0.68, 0.46, 0.18))
    add_box(bm_st1, (-0.15, 0.05, 0.62), (0.44, 0.16, 0.92), (0, 0, -0.18))
    add_cone(bm_st1, (-0.15, 0.05, 1.14), 0.28, 0.06, 0.20, segments=4, rot=(0, 0, math.pi * 0.25 - 0.18))
    add_highcraft_deciduous(bm_tr, bm_lg, (0.68, 0.35, 0.0), 0.98, 121)
    add_highcraft_conifer(bm_tr, bm_lr, (-0.82, -0.35, 0.0), 0.92, 122)
    add_boulder_cluster(bm_st1, (0.35, -0.68, 0.0), 0.24, 123)
    objs.extend([
        raw_mesh_obj("Aut1_Trunk", bm_tr, m_wdark, isl1),
        raw_mesh_obj("Aut1_MapleGold", bm_lg, m_gold, isl1),
        raw_mesh_obj("Aut1_PineRust", bm_lr, m_rust, isl1),
        raw_mesh_obj("Aut1_Stele", bm_st1, m_stone, isl1),
    ])

    # Islet 2 (SE): Military Ridge-Tent & Supply Campfire Outpost
    isl2 = make_empty("Islet_autumn_frontier_2", grp, loc=ISLET_COORDS[2])
    objs.extend(sculpt_floating_islet_base(isl2, "Aut2", 1.58, 1.45, 2.25, m_rock, m_turf, 103))
    bm_tent, bm_tw, bm_tp, bm_tf = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_tent, (-0.22, 0.18, 0.38), 0.56, 0.56, 0.92, segments=3, rot=(0, math.pi * 0.5, 0.35))
    add_box(bm_tw, (-0.22, 0.18, 0.66), (1.02, 0.06, 0.06), (0, 0, 0.35))
    add_highcraft_conifer(bm_tw, bm_tp, (0.68, 0.38, 0.0), 0.95, 131)
    add_cone(bm_tf, (0.35, -0.42, 0.18), 0.14, 0.02, 0.32, segments=5)
    objs.extend([
        raw_mesh_obj("Aut2_Tent", bm_tent, m_wood, isl2),
        raw_mesh_obj("Aut2_Wood", bm_tw, m_wdark, isl2),
        raw_mesh_obj("Aut2_Pine", bm_tp, m_gold, isl2),
        raw_mesh_obj("Aut2_BeaconFlames", bm_tf, m_fire, isl2, is_emissive=True),
    ])
    return objs


def build_world_spring(root_parent) -> list[bpy.types.Object]:
    grp = make_empty("Panorama_spring_valley", root_parent)
    objs = []

    m_rock = make_mat("PanoSpr_Rock", "#82807A", roughness=0.91)
    m_grass = make_mat("PanoSpr_Grass", "#72B053", roughness=0.90)
    m_jade = make_mat("PanoSpr_JadeStone", "#D8D3C5", roughness=0.84)
    m_roof = make_mat("PanoSpr_RoofTile", "#395B6E", roughness=0.80)
    m_lac = make_mat("PanoSpr_Lacquer", "#A82C24", roughness=0.82)
    m_sakA = make_mat("PanoSpr_SakuraA", "#F593AE", roughness=0.87)
    m_sakB = make_mat("PanoSpr_SakuraB", "#F9B8CA", roughness=0.87)
    m_pine = make_mat("PanoSpr_Pine", "#4D964D", roughness=0.89)
    m_wood = make_mat("PanoSpr_Wood", "#664329", roughness=0.90)
    m_water = make_mat("PanoSpr_Lake", "#59DBD6", roughness=0.16)
    m_foam = make_mat("PanoSpr_Foam", "#EBFFFD", roughness=0.80)
    m_glow = make_mat("PanoSpr_LanternGlow", "#FFE8A3", roughness=0.3, emission="#FFA834", emission_strength=3.2)

    # Islet 0 (NW): Hexagonal Waterside Moon Pavilion + Cascading Spring Waterfall + Sakura
    isl0 = make_empty("Islet_spring_valley_0", grp, loc=ISLET_COORDS[0])
    objs.extend(sculpt_floating_islet_base(
        isl0, "Spr0", 2.0, 1.80, 2.75, m_rock, m_grass, 201,
        has_waterfall=True, mat_water=m_water, mat_foam=m_foam
    ))
    bm_jd, bm_lc, bm_rf, bm_tr, bm_sk, bm_gl = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_jd, (-0.28, 0.28, 0.07), 0.64, 0.58, 0.14, segments=6)
    for k in range(6):
        a = math.tau * k / 6.0
        add_cone(bm_lc, (-0.28 + math.cos(a) * 0.45, 0.28 + math.sin(a) * 0.45, 0.56), 0.042, 0.038, 0.88, segments=6)
    add_cone(bm_rf, (-0.28, 0.28, 1.16), 0.78, 0.26, 0.36, segments=6)
    add_cone(bm_rf, (-0.28, 0.28, 1.44), 0.48, 0.03, 0.30, segments=6)
    add_highcraft_deciduous(bm_tr, bm_sk, (0.85, 0.45, 0.0), 1.02, 211)
    add_stone_lantern(bm_jd, bm_gl, (0.58, -0.45, 0.0), 0.85)
    objs.extend([
        raw_mesh_obj("Spr0_Jade", bm_jd, m_jade, isl0),
        raw_mesh_obj("Spr0_Lacquer", bm_lc, m_lac, isl0),
        raw_mesh_obj("Spr0_Roof", bm_rf, m_roof, isl0),
        raw_mesh_obj("Spr0_Trunk", bm_tr, m_wood, isl0),
        raw_mesh_obj("Spr0_Sakura", bm_sk, m_sakA, isl0),
        raw_mesh_obj("Spr0_Glow", bm_gl, m_glow, isl0, is_emissive=True),
    ])

    # Islet 1 (NE): Twin-Tower Han Stone Que Archway & Lush Blossom Grove
    isl1 = make_empty("Islet_spring_valley_1", grp, loc=ISLET_COORDS[1])
    objs.extend(sculpt_floating_islet_base(isl1, "Spr1", 1.78, 1.60, 2.45, m_rock, m_grass, 202))
    bm_j1, bm_l1, bm_r1, bm_t1, bm_s1, bm_p1 = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    for sx in (-0.38, 0.38):
        add_box(bm_j1, (sx - 0.1, 0.05, 0.56), (0.24, 0.24, 1.12))
        add_cone(bm_r1, (sx - 0.1, 0.05, 1.24), 0.32, 0.04, 0.28, segments=4, rot=(0, 0, math.pi * 0.25))
    add_box(bm_l1, (-0.1, 0.05, 0.94), (1.05, 0.16, 0.14))
    add_cone(bm_r1, (-0.1, 0.05, 1.15), 0.68, 0.12, 0.28, segments=4, rot=(0, 0, math.pi * 0.25))
    add_highcraft_deciduous(bm_t1, bm_s1, (0.78, 0.38, 0.0), 0.95, 221)
    add_highcraft_conifer(bm_t1, bm_p1, (-0.88, -0.35, 0.0), 0.95, 222)
    objs.extend([
        raw_mesh_obj("Spr1_Jade", bm_j1, m_jade, isl1),
        raw_mesh_obj("Spr1_Lacquer", bm_l1, m_lac, isl1),
        raw_mesh_obj("Spr1_Roof", bm_r1, m_roof, isl1),
        raw_mesh_obj("Spr1_Trunk", bm_t1, m_wood, isl1),
        raw_mesh_obj("Spr1_Sakura", bm_s1, m_sakB, isl1),
        raw_mesh_obj("Spr1_Pine", bm_p1, m_pine, isl1),
    ])

    # Islet 2 (SE): Mossy Garden Lantern & Twin Sakura Islet
    isl2 = make_empty("Islet_spring_valley_2", grp, loc=ISLET_COORDS[2])
    objs.extend(sculpt_floating_islet_base(isl2, "Spr2", 1.55, 1.42, 2.20, m_rock, m_grass, 203))
    bm_j2, bm_g2, bm_t2, bm_s2 = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_stone_lantern(bm_j2, bm_g2, (-0.35, -0.18, 0.0), 0.95)
    add_boulder_cluster(bm_j2, (-0.58, 0.35, 0.0), 0.24, 231)
    add_highcraft_deciduous(bm_t2, bm_s2, (0.38, 0.22, 0.0), 1.05, 232)
    objs.extend([
        raw_mesh_obj("Spr2_Jade", bm_j2, m_jade, isl2),
        raw_mesh_obj("Spr2_Glow", bm_g2, m_glow, isl2, is_emissive=True),
        raw_mesh_obj("Spr2_Trunk", bm_t2, m_wood, isl2),
        raw_mesh_obj("Spr2_Sakura", bm_s2, m_sakA, isl2),
    ])
    return objs


def build_world_winter(root_parent) -> list[bpy.types.Object]:
    grp = make_empty("Panorama_winter_fortress", root_parent)
    objs = []

    m_rock = make_mat("PanoWin_Slate", "#697785", roughness=0.91)
    m_snow = make_mat("PanoWin_Snow", "#E5F0F8", roughness=0.87)
    m_fort = make_mat("PanoWin_FortStone", "#566370", roughness=0.90)
    m_ice = make_mat("PanoWin_IceCrystal", "#9CE0F7", roughness=0.25, metallic=0.1)
    m_pine = make_mat("PanoWin_FrostPine", "#4B736E", roughness=0.89)
    m_wood = make_mat("PanoWin_Timber", "#4F3826", roughness=0.91)
    m_fire = make_mat("PanoWin_Fire", "#FFE494", roughness=0.3, emission="#FF6E17", emission_strength=3.6)

    # Islet 0 (NW): Northern Crenellated Stone Signal Bastion + Hanging Icicles + Frost Pines
    isl0 = make_empty("Islet_winter_fortress_0", grp, loc=ISLET_COORDS[0])
    objs.extend(sculpt_floating_islet_base(
        isl0, "Win0", 1.98, 1.78, 2.80, m_rock, m_snow, 301,
        has_icicles=True, mat_ice=m_ice
    ))
    bm_ft, bm_sn, bm_wd, bm_pn, bm_fr = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_ft, (-0.22, 0.18, 0.62), 0.62, 0.48, 1.24, segments=4, rot=(0, 0, math.pi * 0.25))
    for sx in (-0.30, 0.30):
        for sy in (-0.30, 0.30):
            add_box(bm_ft, (-0.22 + sx, 0.18 + sy, 1.30), (0.17, 0.17, 0.18))
            add_box(bm_sn, (-0.22 + sx, 0.18 + sy, 1.41), (0.18, 0.18, 0.05))
    add_cone(bm_fr, (-0.22, 0.18, 1.44), 0.20, 0.03, 0.44, segments=5)
    add_highcraft_conifer(bm_wd, bm_pn, (0.85, 0.42, 0.0), 1.04, 311)
    add_highcraft_conifer(bm_wd, bm_pn, (-1.05, -0.38, 0.0), 0.88, 312)
    add_boulder_cluster(bm_sn, (0.55, -0.58, 0.0), 0.26, 313)
    objs.extend([
        raw_mesh_obj("Win0_Fort", bm_ft, m_fort, isl0),
        raw_mesh_obj("Win0_SnowCaps", bm_sn, m_snow, isl0),
        raw_mesh_obj("Win0_Wood", bm_wd, m_wood, isl0),
        raw_mesh_obj("Win0_Pines", bm_pn, m_pine, isl0),
        raw_mesh_obj("Win0_BastionFires", bm_fr, m_fire, isl0, is_emissive=True),
    ])

    # Islet 1 (NE): Towering Glacial Ice-Crystal Spires & Frozen Waterfall
    isl1 = make_empty("Islet_winter_fortress_1", grp, loc=ISLET_COORDS[1])
    objs.extend(sculpt_floating_islet_base(
        isl1, "Win1", 1.76, 1.58, 2.48, m_rock, m_snow, 302,
        has_waterfall=True, mat_water=m_ice, mat_foam=m_snow, has_icicles=True, mat_ice=m_ice
    ))
    bm_ic1, bm_w1, bm_p1 = bmesh.new(), bmesh.new(), bmesh.new()
    for ox, oy, h, tx, ty in ((-0.15, 0.18, 1.55, 0.10, -0.08), (0.22, 0.32, 1.12, -0.18, 0.15), (-0.45, -0.05, 0.95, 0.20, -0.14)):
        add_cone(bm_ic1, (ox, oy, h * 0.46), 0.26, 0.03, h, segments=5, rot=(tx, ty, ox * 2.0))
    add_highcraft_conifer(bm_w1, bm_p1, (0.78, -0.22, 0.0), 0.96, 321)
    objs.extend([
        raw_mesh_obj("Win1_IceSpires", bm_ic1, m_ice, isl1),
        raw_mesh_obj("Win1_Wood", bm_w1, m_wood, isl1),
        raw_mesh_obj("Win1_Pine", bm_p1, m_pine, isl1),
    ])

    # Islet 2 (SE): Spiked Timber Barricade & Snow Outpost Camp
    isl2 = make_empty("Islet_winter_fortress_2", grp, loc=ISLET_COORDS[2])
    objs.extend(sculpt_floating_islet_base(isl2, "Win2", 1.56, 1.44, 2.22, m_rock, m_snow, 303, has_icicles=True, mat_ice=m_ice))
    bm_t2, bm_w2, bm_p2, bm_f2 = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_t2, (-0.25, 0.22, 0.36), 0.54, 0.54, 0.88, segments=3, rot=(0, math.pi * 0.5, 0.3))
    add_box(bm_w2, (0.38, -0.35, 0.22), (0.78, 0.06, 0.06), (0, 0, -0.4))
    for ox in (-0.24, 0.0, 0.24):
        for ang in (0.62, -0.62):
            add_cone(bm_w2, (0.38 + ox * 0.8, -0.35 + ox * 0.3, 0.24), 0.035, 0.005, 0.54, segments=5, rot=(ang, 0, -0.4))
    add_highcraft_conifer(bm_w2, bm_p2, (0.65, 0.42, 0.0), 0.90, 331)
    add_cone(bm_f2, (-0.18, -0.48, 0.18), 0.14, 0.02, 0.32, segments=5)
    objs.extend([
        raw_mesh_obj("Win2_SnowTent", bm_t2, m_snow, isl2),
        raw_mesh_obj("Win2_Barricade", bm_w2, m_wood, isl2),
        raw_mesh_obj("Win2_Pine", bm_p2, m_pine, isl2),
        raw_mesh_obj("Win2_BastionFires", bm_f2, m_fire, isl2, is_emissive=True),
    ])
    return objs


def build_world_volcanic(root_parent) -> list[bpy.types.Object]:
    grp = make_empty("Panorama_volcanic_citadel", root_parent)
    objs = []

    m_rock = make_mat("PanoVol_Obsidian", "#3B3437", roughness=0.90)
    m_crust = make_mat("PanoVol_ScorchedTop", "#4D3C38", roughness=0.91)
    m_iron = make_mat("PanoVol_DarkIron", "#322F36", roughness=0.50, metallic=0.68)
    m_gold = make_mat("PanoVol_BronzeGold", "#D9A443", roughness=0.42, metallic=0.72)
    m_lava = make_mat("PanoVol_LavaSea", "#FF7E1C", roughness=0.25, emission="#FF4D00", emission_strength=3.6)
    m_foam = make_mat("PanoVol_LavaFoam", "#FFD25A", roughness=0.3, emission="#FF8800", emission_strength=3.4)
    m_cryst = make_mat("PanoVol_MagmaCrystal", "#FF9A2E", roughness=0.28, emission="#FF4D00", emission_strength=3.5)

    # Islet 0 (NW): Obsidian Ruin Altar & Colossal Broken War-Blade + Magma Crystals
    isl0 = make_empty("Islet_volcanic_citadel_0", grp, loc=ISLET_COORDS[0])
    objs.extend(sculpt_floating_islet_base(isl0, "Vol0", 1.96, 1.76, 2.80, m_rock, m_crust, 401))
    bm_ir, bm_gd, bm_rk, bm_cr = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_rk, (-0.12, 0.12, 0.12), 0.78, 0.68, 0.24, segments=6)
    add_box(bm_ir, (-0.12, 0.12, 0.96), (0.34, 0.09, 1.65), (0.18, -0.15, 0.35))
    add_box(bm_gd, (-0.24, 0.26, 1.68), (0.84, 0.18, 0.14), (0.18, -0.15, 0.35))
    add_cone(bm_ir, (-0.30, 0.34, 1.96), 0.06, 0.055, 0.44, segments=6, rot=(0.18, -0.15, 0.35))
    for ox, oy, h, tx in ((0.68, 0.35, 0.92, 0.22), (0.85, 0.18, 0.62, -0.24), (-0.82, -0.35, 0.78, -0.18)):
        add_cone(bm_cr, (ox, oy, h * 0.42), 0.18, 0.02, h, segments=5, rot=(tx, -tx * 0.7, ox))
    objs.extend([
        raw_mesh_obj("Vol0_Pedestal", bm_rk, m_rock, isl0),
        raw_mesh_obj("Vol0_SwordBlade", bm_ir, m_iron, isl0),
        raw_mesh_obj("Vol0_SwordGuard", bm_gd, m_gold, isl0),
        raw_mesh_obj("Vol0_MagmaCrystals", bm_cr, m_cryst, isl0, is_emissive=True),
    ])

    # Islet 1 (NE): Sculpted Volcanic Crater Cone & Cascading Molten Lavafall
    isl1 = make_empty("Islet_volcanic_citadel_1", grp, loc=ISLET_COORDS[1])
    objs.extend(sculpt_floating_islet_base(
        isl1, "Vol1", 1.82, 1.64, 2.55, m_rock, m_crust, 402,
        has_waterfall=True, mat_water=m_lava, mat_foam=m_foam
    ))
    bm_vc, bm_vl = bmesh.new(), bmesh.new()
    add_cone(bm_vc, (0.05, 0.22, 0.56), 1.05, 0.46, 1.12, segments=8)
    add_cone(bm_vl, (0.05, 0.22, 1.13), 0.39, 0.36, 0.08, segments=8)
    add_cone(bm_vl, (0.78, -0.28, 0.36), 0.16, 0.02, 0.76, segments=5, rot=(0.2, 0.18, 0.5))
    objs.extend([
        raw_mesh_obj("Vol1_CraterRock", bm_vc, m_rock, isl1),
        raw_mesh_obj("Vol1_LavaSea", bm_vl, m_lava, isl1, is_emissive=True),
    ])

    # Islet 2 (SE): Broken Obsidian Battlefield Arch & Ember Crystal Cluster
    isl2 = make_empty("Islet_volcanic_citadel_2", grp, loc=ISLET_COORDS[2])
    objs.extend(sculpt_floating_islet_base(isl2, "Vol2", 1.56, 1.44, 2.25, m_rock, m_crust, 403))
    bm_ar, bm_c2 = bmesh.new(), bmesh.new()
    add_box(bm_ar, (-0.45, 0.10, 0.58), (0.28, 0.28, 1.16), (0, 0.08, 0.2))
    add_box(bm_ar, (0.42, -0.05, 0.42), (0.28, 0.28, 0.84), (0, -0.10, 0.2))
    add_box(bm_ar, (-0.22, 0.06, 1.16), (0.68, 0.30, 0.22), (0, 0.18, 0.2))
    for ox, oy, h in ((0.05, -0.35, 0.75), (0.24, -0.45, 0.52)):
        add_cone(bm_c2, (ox, oy, h * 0.42), 0.16, 0.02, h, segments=5, rot=(0.18, -0.2, 0.4))
    objs.extend([
        raw_mesh_obj("Vol2_Arch", bm_ar, m_rock, isl2),
        raw_mesh_obj("Vol2_MagmaCrystals", bm_c2, m_cryst, isl2, is_emissive=True),
    ])
    return objs


def build_world_imperial(root_parent) -> list[bpy.types.Object]:
    grp = make_empty("Panorama_imperial_altar", root_parent)
    objs = []

    m_rock = make_mat("PanoImp_CliffSlate", "#435163", roughness=0.89)
    m_marble = make_mat("PanoImp_Marble", "#E6E2D8", roughness=0.76)
    m_roof = make_mat("PanoImp_RoyalRoof", "#21436B", roughness=0.74)
    m_lac = make_mat("PanoImp_Lacquer", "#992620", roughness=0.80)
    m_gold = make_mat("PanoImp_Gold", "#E5B44C", roughness=0.36, metallic=0.78)
    m_lantern = make_mat("PanoImp_SkyLantern", "#FFE394", roughness=0.3, emission="#FF8C24", emission_strength=3.6)

    # Islet 0 (NW): Floating White-Marble Double-Eave Royal Pavilion + Hanging Palace Lanterns
    isl0 = make_empty("Islet_imperial_altar_0", grp, loc=ISLET_COORDS[0])
    objs.extend(sculpt_floating_islet_base(isl0, "Imp0", 1.98, 1.80, 2.78, m_rock, m_marble, 501))
    bm_mb, bm_lc, bm_rf, bm_gd, bm_ln = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_mb, (0.0, 0.08, 0.10), 1.05, 0.98, 0.20, segments=8)
    add_box(bm_lc, (0.0, 0.08, 0.62), (0.96, 0.96, 0.84), (0, 0, 0.25))
    add_cone(bm_rf, (0.0, 0.08, 1.22), 1.02, 0.42, 0.42, segments=4, rot=(0, 0, math.pi * 0.25 + 0.25))
    add_cone(bm_rf, (0.0, 0.08, 1.60), 0.72, 0.04, 0.38, segments=4, rot=(0, 0, math.pi * 0.25 + 0.25))
    add_cone(bm_gd, (0.0, 0.08, 1.84), 0.10, 0.01, 0.18, segments=6)
    for sx in (-0.82, 0.82):
        add_cone(bm_ln, (sx, -0.15, 0.98), 0.12, 0.14, 0.24, segments=6)
    objs.extend([
        raw_mesh_obj("Imp0_Marble", bm_mb, m_marble, isl0),
        raw_mesh_obj("Imp0_Hall", bm_lc, m_lac, isl0),
        raw_mesh_obj("Imp0_Roof", bm_rf, m_roof, isl0),
        raw_mesh_obj("Imp0_Gold", bm_gd, m_gold, isl0),
        raw_mesh_obj("Imp0_Lanterns", bm_ln, m_lantern, isl0, is_emissive=True),
    ])

    # Islet 1 (NE): Gilded 3D Celestial Armillary Sphere (浑天仪) & Huabiao Pillar
    isl1 = make_empty("Islet_imperial_altar_1", grp, loc=ISLET_COORDS[1])
    objs.extend(sculpt_floating_islet_base(isl1, "Imp1", 1.76, 1.58, 2.48, m_rock, m_marble, 502))
    bm_m1, bm_g1, bm_l1 = bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_m1, (-0.25, 0.10, 0.14), 0.65, 0.56, 0.28, segments=8)
    # Armillary intersecting golden rings
    for r_ang in ((0.35, 0.0, 0.0), (0.0, 0.55, 0.4), (1.1, 0.2, -0.3)):
        rot_m = Euler(r_ang)
        N_R = 14
        rad_a = 0.46
        for k in range(N_R):
            am = math.tau * (k + 0.5) / N_R
            p_local = rot_m.to_matrix() @ Vector((math.cos(am) * rad_a, math.sin(am) * rad_a, 0.0))
            add_box(bm_g1, (-0.25 + p_local.x, 0.10 + p_local.y, 0.78 + p_local.z),
                    (0.055, 2.0 * rad_a * math.sin(math.pi / N_R) * 1.08, 0.055),
                    (r_ang[0], r_ang[1], am))
    # Marble Huabiao pillar
    add_cone(bm_m1, (0.72, 0.25, 0.72), 0.14, 0.12, 1.44, segments=8)
    add_box(bm_g1, (0.64, 0.25, 1.28), (0.58, 0.09, 0.08))
    add_cone(bm_l1, (0.42, 0.25, 1.08), 0.11, 0.13, 0.22, segments=6)
    objs.extend([
        raw_mesh_obj("Imp1_Marble", bm_m1, m_marble, isl1),
        raw_mesh_obj("Imp1_ArmillaryGold", bm_g1, m_gold, isl1),
        raw_mesh_obj("Imp1_Lantern", bm_l1, m_lantern, isl1, is_emissive=True),
    ])

    # Islet 2 (SE): Royal Ritual Bronze Tripod Ding (九鼎圣火坛) & Floating Sky Lanterns
    isl2 = make_empty("Islet_imperial_altar_2", grp, loc=ISLET_COORDS[2])
    objs.extend(sculpt_floating_islet_base(isl2, "Imp2", 1.56, 1.44, 2.24, m_rock, m_marble, 503))
    bm_m2, bm_g2, bm_l2 = bmesh.new(), bmesh.new(), bmesh.new()
    add_cone(bm_m2, (0.0, 0.0, 0.10), 0.76, 0.68, 0.20, segments=8)
    # 3 Tripod legs + bronze cauldron bowl + handles
    for k in range(3):
        a = math.tau * k / 3.0 + 0.3
        add_cone(bm_g2, (math.cos(a) * 0.26, math.sin(a) * 0.26, 0.36), 0.065, 0.045, 0.38, segments=6)
    add_cone(bm_g2, (0.0, 0.0, 0.66), 0.32, 0.40, 0.38, segments=8)
    for sx in (-0.38, 0.38):
        add_box(bm_g2, (sx, 0.0, 0.90), (0.06, 0.18, 0.16))
    add_cone(bm_l2, (0.0, 0.0, 0.96), 0.22, 0.03, 0.34, segments=6)
    # 2 nearby hovering Kongming Sky Lanterns
    add_cone(bm_l2, (-0.95, 0.85, 1.45), 0.14, 0.18, 0.30, segments=6)
    add_cone(bm_l2, (0.88, -0.75, 1.85), 0.13, 0.17, 0.28, segments=6)
    objs.extend([
        raw_mesh_obj("Imp2_Marble", bm_m2, m_marble, isl2),
        raw_mesh_obj("Imp2_BronzeDing", bm_g2, m_gold, isl2),
        raw_mesh_obj("Imp2_SkyLanterns", bm_l2, m_lantern, isl2, is_emissive=True),
    ])
    return objs


def bake_raycast_ao_and_cavity_per_world(world_objs: list[bpy.types.Object]):
    """
    Identical 10-ray hemisphere BVHTree Raycast Ambient Occlusion + Signed Dihedral Cavity
    baking used on `board_diorama.glb`, guaranteeing 100% unified AAA surface shading!
    """
    bpy.context.view_layer.update()
    all_verts, all_polys = [], []
    v_off = 0
    for obj in world_objs:
        if obj.get("is_emissive", False) or "Waterfall" in obj.name:
            continue
        mw = obj.matrix_world
        for v in obj.data.vertices:
            all_verts.append(mw @ v.co)
        for p in obj.data.polygons:
            all_polys.append([vi + v_off for vi in p.vertices])
        v_off += len(obj.data.vertices)

    bvh = BVHTree.FromPolygons(all_verts, all_polys) if all_polys else None
    hemi_dirs = [
        Vector((0.0, 0.0, 1.0)),
        Vector((0.55, 0.0, 0.83)).normalized(),
        Vector((-0.55, 0.0, 0.83)).normalized(),
        Vector((0.0, 0.55, 0.83)).normalized(),
        Vector((0.0, -0.55, 0.83)).normalized(),
        Vector((0.68, 0.68, 0.28)).normalized(),
        Vector((-0.68, 0.68, 0.28)).normalized(),
        Vector((0.68, -0.68, 0.28)).normalized(),
        Vector((-0.68, -0.68, 0.28)).normalized(),
        Vector((0.35, -0.25, 0.90)).normalized(),
    ]

    for obj in world_objs:
        is_special = obj.get("is_emissive", False) or "Waterfall" in obj.name
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        bm.normal_update()

        mw = obj.matrix_world
        rot_m = mw.to_3x3()

        vert_convex = [0.0] * len(bm.verts)
        vert_concave = [0.0] * len(bm.verts)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                ang = e.calc_face_angle_signed(0.0)
                if ang > 0.10:
                    c = min(1.0, (ang - 0.10) / 1.05)
                    for v in e.verts:
                        vert_convex[v.index] = max(vert_convex[v.index], c)
                elif ang < -0.10:
                    c = min(1.0, (-ang - 0.10) / 0.95)
                    for v in e.verts:
                        vert_concave[v.index] = max(vert_concave[v.index], c)

        vert_ao = [1.0] * len(bm.verts)
        if bvh is not None and not is_special:
            for v in bm.verts:
                wco = mw @ v.co
                wnrm = (rot_m @ v.normal).normalized()
                if wnrm.length < 0.1:
                    wnrm = Vector((0, 0, 1))
                origin = wco + wnrm * 0.025
                hits = 0.0
                for hd in hemi_dirs:
                    ray_dir = (wnrm * 0.65 + hd * 0.75).normalized()
                    if ray_dir.dot(wnrm) < 0.05:
                        continue
                    loc, _, _, dist = bvh.ray_cast(origin, ray_dir, 1.25)
                    if loc is not None:
                        hits += (1.0 - dist / 1.25)
                vert_ao[v.index] = max(0.20, 1.0 - (hits / len(hemi_dirs)) * 0.84)

        col_layer = bm.loops.layers.color.new("Col")
        rng_f = random.Random(hash(obj.name) & 0xFFFFFFFF)
        for f in bm.faces:
            facet_var = rng_f.uniform(-0.04, 0.04)
            fz = (mw @ f.calc_center_median()).z
            v_grad = max(0.12, min(0.95, 0.62 + fz * 0.11 + facet_var))
            for loop in f.loops:
                vi = loop.vert.index
                if is_special:
                    loop[col_layer] = (1.0, 0.0, 0.62, 1.0)
                else:
                    ao_val = max(0.15, min(1.0, vert_ao[vi] * (1.0 - 0.35 * vert_concave[vi])))
                    cav_val = max(0.0, min(1.0, vert_convex[vi]))
                    loop[col_layer] = (ao_val, cav_val, v_grad, 1.0)

        bm.to_mesh(mesh)
        bm.free()
        for poly in mesh.polygons:
            poly.use_smooth = False


def main():
    reset_scene()
    root = make_empty("WorldPanoramasRoot")

    for builder in (
        build_world_autumn,
        build_world_spring,
        build_world_winter,
        build_world_volcanic,
        build_world_imperial,
    ):
        w_objs = builder(root)
        bake_raycast_ao_and_cavity_per_world(w_objs)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print("EXPORTED_HIGHCRAFT_SKY_ISLETS_GLB:", OUT_GLB, "SIZE_BYTES:", os.path.getsize(OUT_GLB))


if __name__ == "__main__":
    main()
