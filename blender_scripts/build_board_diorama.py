#!/usr/bin/env python3
"""
Style B Low-Poly Tactical Diorama Island Generator — V2 (TA Polished)
Generates:
  1. public/models/board_diorama.glb
  2. scratch/preview_board_diorama_v2.png

Exact Playable Coordinate System (with glTF export_yup=True):
  Files f in 0..8:
    Blender X = -4.0 + f * 1.0   --> Three.js X = -4.0 + f * 1.0
  Ranks r in 0..9 (with authentic 1.45-unit wide Chu-Han River canyon between rank 4 and rank 5):
    Red   r in 0..4: Blender Y = -4.725 + r * 1.0        (-4.725 .. -0.725) --> Three.js Z = +4.725 .. +0.725
    Black r in 5..9: Blender Y = +0.725 + (r - 5) * 1.0  (+0.725 .. +4.725) --> Three.js Z = -0.725 .. -4.725
  Board Playable Surface Height:
    Blender Z = 0.0 --> Three.js Y = 0.0

Vertex Color Channel Encoding (COLOR_0 = "Col"):
  R = Raycast + Crevice Ambient Occlusion [0..1]
  G = Convex Ridge / Cavity Edge Highlight [0..1]
  B = Vertical & Per-Facet Tonal Variation [0..1]
"""

import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

WORKSPACE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(WORKSPACE_DIR, "public", "models", "board_diorama.glb")
PREVIEW_PNG = "/Users/zhaojunming/.gemini/antigravity/brain/870e5136-be55-4204-9cd7-df84aabeb22e/scratch/preview_board_diorama_v2.png"

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)

RIVER_HALF_SPAN = 0.725  # Ranks 4 and 5 sit at Y = -0.725 and Y = +0.725


def rank_to_blender_y(r: int) -> float:
    if r <= 4:
        return -4.725 + r * 1.0
    return +0.725 + (r - 5) * 1.0


def reset_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in list(bpy.data.meshes):
        bpy.data.meshes.remove(block)
    for block in list(bpy.data.materials):
        bpy.data.materials.remove(block)


def make_mat(name: str, hex_color: str, roughness: float = 0.90, metallic: float = 0.0,
             alpha: float = 1.0, emission: str = None, emission_strength: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])

    h = hex_color.lstrip('#')
    rgb = [int(h[i:i+2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [pow(c, 2.2) for c in rgb]

    bsdf.inputs["Base Color"].default_value = (lin[0], lin[1], lin[2], alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = 'BLENDED'
        elif hasattr(mat, "blend_method"):
            mat.blend_method = 'BLEND'
    if emission:
        eh = emission.lstrip('#')
        ergb = [pow(int(eh[i:i+2], 16) / 255.0, 2.2) for i in (0, 2, 4)]
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (ergb[0], ergb[1], ergb[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_palette():
    return {
        "BoardTop": make_mat("Mat_BoardTop", "#DDA974", roughness=0.89),
        "BoardGroove": make_mat("Mat_BoardGroove", "#6E4427", roughness=0.92),
        "GrassRim": make_mat("Mat_GrassRim", "#DE9E42", roughness=0.91),
        "CliffRock": make_mat("Mat_CliffRock", "#867363", roughness=0.92),
        "CliffRockDark": make_mat("Mat_CliffRockDark", "#675B54", roughness=0.93),
        "WaterDeep": make_mat("Mat_WaterDeep", "#1B6E7D", roughness=0.30),
        "WaterSurface": make_mat("Mat_WaterSurface", "#59CBD0", roughness=0.16, alpha=0.78),
        "WaterFoam": make_mat("Mat_WaterFoam", "#E4FAF7", roughness=0.82),
        "Wood": make_mat("Mat_Wood", "#A36F41", roughness=0.88),
        "WoodDark": make_mat("Mat_WoodDark", "#634024", roughness=0.92),
        "StoneProp": make_mat("Mat_StoneProp", "#80827F", roughness=0.91),
        "FoliageGold": make_mat("Mat_FoliagePrimary", "#EAA934", roughness=0.88),
        "FoliageOrange": make_mat("Mat_FoliageSecondary", "#DC6436", roughness=0.88),
        "PineAmber": make_mat("Mat_PineFoliage", "#CE7E2E", roughness=0.90),
        "PineOlive": make_mat("Mat_BushFoliage", "#A78B35", roughness=0.90),
        "FlameCore": make_mat("Mat_FlameCore", "#FFF2A6", roughness=0.35, emission="#FFD147", emission_strength=4.0),
        "FlameOuter": make_mat("Mat_FlameOuter", "#FF6A14", roughness=0.45, emission="#FF5500", emission_strength=2.5),
    }


def river_center_y(x: float) -> float:
    """Crisp angular zigzag centerline matching Style B's faceted river bend."""
    zig = 0.13 * math.sin(x * 0.68 + 0.45) + 0.055 * math.cos(x * 1.55 - 0.3)
    if abs(x) <= 4.3:
        return max(-0.15, min(0.15, zig))
    return zig * 1.25


def river_half_width(x: float) -> float:
    """Wide ~0.96 unit canyon while keeping Y=±0.725 intersections >= 0.17 units back from cliff edge!"""
    ax = abs(x)
    base = 0.46 + 0.035 * math.cos(x * 1.8 + 0.4)
    if ax <= 4.35:
        return base
    t = min(1.0, (ax - 4.35) / 1.65)
    return base + t * 0.14


def mesa_outer_limit(x_dir: float, y_dir: float) -> tuple[float, float]:
    """
    Angular, blocky tactical island silhouette closely framing the 9x10 chessboard ([-4..4] x [-4.725..4.725]),
    with faceted rocky outcrops at the corners (matching Style B's squarish broken-cliff silhouette!).
    """
    ang = math.atan2(y_dir, x_dir)
    ca, sa = math.cos(ang), math.sin(ang)
    # High-power superellipse (p=5.2) -> squarish tactical block with chiseled corners!
    p = 5.2
    half_w = 5.65
    half_l = 6.15
    denom = pow(pow(abs(ca) / half_w, p) + pow(abs(sa) / half_l, p), 1.0 / p)
    base_r = 1.0 / max(denom, 1e-4)
    # Angular low-frequency rock fractures (NO smooth oval!)
    fracture = (
        0.26 * math.sin(ang * 4.0 + 0.6)
        + 0.19 * math.cos(ang * 7.0 - 0.9)
        + 0.14 * math.sin(ang * 11.0 + 1.7)
    )
    r = base_r + fracture
    return ca * r, sa * r


def new_mesh_obj(name: str, bm: bmesh.types.BMesh, mat=None) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    for poly in mesh.polygons:
        poly.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_box_to_bm(bm: bmesh.types.BMesh, center: Vector, size: Vector, rot: Euler = None):
    mat_t = Matrix.Translation(center)
    if rot is not None:
        mat_t = mat_t @ rot.to_matrix().to_4x4()
    mat_s = Matrix.Diagonal((size.x, size.y, size.z, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat_t @ mat_s)


def build_mesa_and_cliff(mats: dict) -> list[bpy.types.Object]:
    """
    1. Seamless warm-sandstone Mesa Top (South & North halves split by the wide Chu-Han Canyon)
       so the 9x10 chessboard feels naturally carved into the stone mesa (just like Style B!).
    2. Low-poly golden autumn grass patches along the outer rocky corners.
    3. Bold, chunky faceted inverted-mountain Cliff Underside + protruding angular rock buttresses!
    """
    rng = random.Random(108)
    objs = []

    # Build South & North Mesa Plateaus (Z = 0.0 across playable board, gently chiseled outer lip Z = -0.05)
    outer_loops = []  # Save outer perimeter points to weld cliff directly underneath with zero overlap!

    for side in (-1, 1):
        bm_top = bmesh.new()
        NX, NY = 26, 15
        grid_v = {}

        for ix in range(NX + 1):
            u = -1.0 + 2.0 * ix / NX  # [-1 .. +1]
            # Base X across [-5.75 .. +5.75]
            gx = u * 5.75
            rc = river_center_y(gx)
            rhw = river_half_width(gx)
            bank_y = rc - rhw if side == -1 else rc + rhw

            for iy in range(NY + 1):
                t_y = iy / NY
                if side == -1:
                    # iy=0 is South outer cliff, iy=NY is South river bank
                    outer_y = -6.20
                    gy = outer_y * (1.0 - t_y) + bank_y * t_y
                else:
                    # iy=0 is North river bank, iy=NY is North outer cliff
                    outer_y = +6.20
                    gy = bank_y * (1.0 - t_y) + outer_y * t_y

                # Clamp smoothly to angular mesa_outer_limit
                lim_x, lim_y = mesa_outer_limit(gx, gy)
                max_rad = math.hypot(lim_x, lim_y)
                cur_rad = math.hypot(gx, gy)
                rad_ratio = cur_rad / max(max_rad, 1e-4)
                px, py = gx, gy
                if rad_ratio > 1.0:
                    px, py = lim_x, lim_y
                    rad_ratio = 1.0

                # Exact Z = 0.0 on the playable chessboard zone (|X| <= 4.35 and |Y| in [0.55 .. 5.05])
                in_playable = (abs(px) <= 4.32) and (0.54 <= abs(py) <= 5.02)
                is_river_edge = (side == -1 and iy == NY) or (side == 1 and iy == 0)
                is_outer_edge = (ix == 0 or ix == NX or (side == -1 and iy == 0) or (side == 1 and iy == NY) or rad_ratio > 0.96)

                if in_playable and not is_river_edge:
                    pz = 0.0
                elif is_river_edge:
                    # Crisp chiseled river bank lip slightly beveled (-0.025)
                    pz = -0.025 + 0.012 * math.sin(px * 2.8)
                else:
                    rim_falloff = max(0.0, (rad_ratio - 0.78) / 0.22)
                    facet_jit = 0.028 * math.sin(px * 1.9 + py * 1.5) + 0.018 * math.cos(px * 3.1 - py * 2.3)
                    pz = -0.01 - 0.075 * rim_falloff + facet_jit * (0.4 + 0.6 * rim_falloff)

                grid_v[(ix, iy)] = bm_top.verts.new((px, py, pz))

        for ix in range(NX):
            for iy in range(NY):
                v00 = grid_v[(ix, iy)]
                v10 = grid_v[(ix + 1, iy)]
                v11 = grid_v[(ix + 1, iy + 1)]
                v01 = grid_v[(ix, iy + 1)]
                pts = [v00, v10, v11, v01]
                # Triangulate cleanly skipping zero-area boundary collapse
                if (ix + iy) % 2 == 0:
                    tris = [(v00, v10, v11), (v00, v11, v01)]
                else:
                    tris = [(v00, v10, v01), (v10, v11, v01)]
                for a, b, c in tris:
                    if ((b.co - a.co).cross(c.co - a.co)).length > 1e-4:
                        try:
                            bm_top.faces.new((a, b, c))
                        except ValueError:
                            pass

        bmesh.ops.remove_doubles(bm_top, verts=bm_top.verts, dist=0.02)
        # Small vertical stone lip skirt down to Z = -0.14 so it seats solidly into the rock cliff
        b_edges = [e for e in bm_top.edges if e.is_boundary]
        if b_edges:
            res = bmesh.ops.extrude_edge_only(bm_top, edges=b_edges)
            for ele in res["geom"]:
                if isinstance(ele, bmesh.types.BMVert):
                    ele.co.z -= 0.13
                    ele.co.x *= 0.996
                    ele.co.y *= 0.996

        bmesh.ops.recalc_face_normals(bm_top, faces=bm_top.faces)
        objs.append(new_mesh_obj(f"MesaPlateau_{'South' if side == -1 else 'North'}", bm_top, mats["BoardTop"]))
        bm_top.free()

    # 2. Organic Low-Poly Autumn Grass/Turf Patches around the 4 outer corners (outside the 9x10 grid!)
    bm_grass = bmesh.new()
    turf_patches = [
        # West / SW camp & forest turf
        (-5.05, -2.65, 1.05, 2.35, 0.12),
        # NW / North forest turf
        (-1.45, +5.48, 2.55, 0.72, -0.05),
        (-4.55, +2.65, 0.95, 2.15, 0.08),
        # NE / East camp & forest turf
        (+5.00, +2.15, 0.95, 2.35, -0.08),
        # SE corner turf
        (+4.85, -2.85, 0.92, 2.05, 0.10),
        (+2.55, -5.45, 2.15, 0.65, 0.04),
    ]
    for cx, cy, rx, ry, rot_z in turf_patches:
        N_P = 9
        c_vert = bm_grass.verts.new((cx, cy, 0.012))
        ring_p = []
        for k in range(N_P):
            ang = math.tau * k / N_P
            lx = math.cos(ang) * rx * rng.uniform(0.82, 1.12)
            ly = math.sin(ang) * ry * rng.uniform(0.82, 1.12)
            px = cx + lx * math.cos(rot_z) - ly * math.sin(rot_z)
            py = cy + lx * math.sin(rot_z) + ly * math.cos(rot_z)
            # Keep strictly outside playable grid [|X|<=4.22, |Y|<=4.92] and outside river canyon!
            if abs(px) < 4.30 and abs(py) < 4.98:
                if abs(px) > abs(py) * 0.86:
                    px = math.copysign(4.32, px)
                else:
                    py = math.copysign(5.00, py)
            rc = river_center_y(px)
            rhw = river_half_width(px)
            if cy < 0 and py > rc - rhw - 0.06:
                py = rc - rhw - 0.06
            elif cy > 0 and py < rc + rhw + 0.06:
                py = rc + rhw + 0.06
            lim_x, lim_y = mesa_outer_limit(px, py)
            if math.hypot(px, py) > math.hypot(lim_x, lim_y) * 0.97:
                px, py = lim_x * 0.96, lim_y * 0.96
            ring_p.append(bm_grass.verts.new((px, py, -0.025)))
        for k in range(N_P):
            bm_grass.faces.new((c_vert, ring_p[k], ring_p[(k + 1) % N_P]))

    bmesh.ops.recalc_face_normals(bm_grass, faces=bm_grass.faces)
    objs.append(new_mesh_obj("AutumnTurfPatches", bm_grass, mats["GrassRim"]))
    bm_grass.free()

    # 3. Bold Angular Faceted Cliff Base (28-segment sharp rock silhouette + chunky protruding rock buttresses!)
    bm_cliff = bmesh.new()
    N_CLIFF = 32
    angles = [math.tau * i / N_CLIFF for i in range(N_CLIFF)]

    # Top ring sits slightly INSIDE mesa_outer_limit (0.988x) at Z = -0.10 so ZERO grey collar ever pokes outside the turf!
    tier_specs = [
        (-0.10, 0.988, 0.02, 0.02),
        (-0.85, 0.965, 0.08, 0.18),
        (-1.75, 0.830, 0.11, 0.28),
        (-2.75, 0.630, 0.13, 0.32),
        (-3.70, 0.380, 0.12, 0.26),
        (-4.45, 0.160, 0.08, 0.18),
    ]

    cliff_rings = []
    for t_idx, (z_lvl, xy_scale, rad_jit, z_jit) in enumerate(tier_specs):
        ring = []
        twist = t_idx * 0.09
        for i, ang in enumerate(angles):
            lx, ly = mesa_outer_limit(math.cos(ang + twist), math.sin(ang + twist))
            rj = 1.0 + (rng.uniform(-rad_jit, rad_jit) if t_idx > 0 else 0.0)
            vx = lx * xy_scale * rj
            vy = ly * xy_scale * rj
            vz = z_lvl + (rng.uniform(-z_jit, z_jit) if t_idx > 0 else 0.0)

            # Carve clean East & West river canyon outlets at the top two cliff rings!
            rc = river_center_y(vx)
            rhw = river_half_width(vx)
            if t_idx == 0 and abs(vy - rc) < rhw + 0.05:
                vz = -0.84
            elif t_idx == 1 and abs(vy - rc) < rhw * 0.85:
                vz = min(vz, -1.05)

            ring.append(bm_cliff.verts.new((vx, vy, vz)))
        cliff_rings.append(ring)

    for t_idx in range(len(cliff_rings) - 1):
        u_ring = cliff_rings[t_idx]
        l_ring = cliff_rings[t_idx + 1]
        for i in range(N_CLIFF):
            ni = (i + 1) % N_CLIFF
            v0, v1, v2, v3 = u_ring[i], u_ring[ni], l_ring[ni], l_ring[i]
            if (i + t_idx) % 2 == 0:
                bm_cliff.faces.new((v0, v1, v2))
                bm_cliff.faces.new((v0, v2, v3))
            else:
                bm_cliff.faces.new((v0, v1, v3))
                bm_cliff.faces.new((v1, v2, v3))

    # 3 Asymmetric craggy bottom stalactite roots
    roots = [
        bm_cliff.verts.new((-0.95, -0.70, -4.95)),
        bm_cliff.verts.new((+1.05, +0.55, -4.75)),
        bm_cliff.verts.new((+0.05, -0.15, -5.25)),
    ]
    bot_r = cliff_rings[-1]
    for i in range(N_CLIFF):
        ni = (i + 1) % N_CLIFF
        mid = (bot_r[i].co + bot_r[ni].co) * 0.5
        best_root = min(roots, key=lambda r: (r.co.xy - mid.xy).length)
        bm_cliff.faces.new((bot_r[i], bot_r[ni], best_root))
    bm_cliff.faces.new((roots[0], roots[2], roots[1]))

    # Add 10 chunky angular low-poly rock buttresses jutting out of the cliff walls (matching Style B's blocky cliff slabs!)
    for b_i in range(10):
        ang = math.tau * b_i / 10.0 + 0.22
        lx, ly = mesa_outer_limit(math.cos(ang), math.sin(ang))
        # Skip right at the East/West river outlets (ang near 0 or pi)
        if abs(ly) < 1.1:
            continue
        bx = lx * rng.uniform(0.84, 0.94)
        by = ly * rng.uniform(0.84, 0.94)
        bz = rng.uniform(-1.95, -0.95)
        res = bmesh.ops.create_icosphere(bm_cliff, subdivisions=1, radius=rng.uniform(0.68, 1.05))
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.75, 1.25) + bx
            v.co.y = v.co.y * rng.uniform(0.75, 1.25) + by
            v.co.z = min(-0.18, v.co.z * rng.uniform(0.95, 1.45) + bz)

    bmesh.ops.recalc_face_normals(bm_cliff, faces=bm_cliff.faces)
    objs.append(new_mesh_obj("FloatingIslandCliff", bm_cliff, mats["CliffRock"]))
    bm_cliff.free()

    # 4. Sculpted Chu-Han Canyon Walls, Crystal Faceted River & Cross-Section Slice Ends!
    bm_canyon = bmesh.new()
    bm_water = bmesh.new()
    bm_deep = bmesh.new()
    bm_foam = bmesh.new()

    west_lim = -abs(mesa_outer_limit(-1.0, 0.0)[0]) * 0.985
    east_lim = +abs(mesa_outer_limit(+1.0, 0.0)[0]) * 0.985
    NX_C = 32
    xs = [west_lim + (east_lim - west_lim) * i / NX_C for i in range(NX_C + 1)]

    WATER_Z = -0.22
    DEEP_Z = -0.82

    c_rows, w_rows, d_rows = [], [], []
    for ix, cx in enumerate(xs):
        rc = river_center_y(cx)
        rhw = river_half_width(cx)
        j1 = 0.035 * math.sin(cx * 2.9)
        j2 = 0.035 * math.cos(cx * 2.4)
        # Stepped faceted canyon wall cross-section
        c_prof = [
            (cx, rc - rhw - 0.06, -0.10),
            (cx, rc - rhw + 0.01, -0.03),
            (cx, rc - rhw * 0.80 + j1, -0.38 + 0.04 * math.cos(cx * 2.1)),
            (cx, rc - rhw * 0.55 + j2, DEEP_Z - 0.04),
            (cx, rc + rhw * 0.55 - j2, DEEP_Z - 0.04),
            (cx, rc + rhw * 0.80 - j1, -0.38 + 0.04 * math.sin(cx * 2.3)),
            (cx, rc + rhw - 0.01, -0.03),
            (cx, rc + rhw + 0.06, -0.10),
        ]
        c_rows.append([bm_canyon.verts.new(p) for p in c_prof])

        whw = rhw * 0.89
        # Faceted crystalline water vertices (subtle low-poly wave peaks so light catches individual crystal facets!)
        w_prof = [
            (cx, rc - whw, WATER_Z),
            (cx, rc - whw * 0.36, WATER_Z + 0.022 * math.sin(cx * 2.4 + 0.5)),
            (cx, rc + whw * 0.36, WATER_Z + 0.022 * math.cos(cx * 2.1 - 0.4)),
            (cx, rc + whw, WATER_Z),
        ]
        w_rows.append([bm_water.verts.new(p) for p in w_prof])
        d_rows.append([
            bm_deep.verts.new((cx, rc - whw * 0.85, DEEP_Z)),
            bm_deep.verts.new((cx, rc + whw * 0.85, DEEP_Z)),
        ])

    for ix in range(NX_C):
        cr0, cr1 = c_rows[ix], c_rows[ix + 1]
        for j in range(len(cr0) - 1):
            if (ix + j) % 2 == 0:
                bm_canyon.faces.new((cr0[j], cr1[j], cr1[j + 1]))
                bm_canyon.faces.new((cr0[j], cr1[j + 1], cr0[j + 1]))
            else:
                bm_canyon.faces.new((cr0[j], cr1[j], cr0[j + 1]))
                bm_canyon.faces.new((cr1[j], cr1[j + 1], cr0[j + 1]))

        wr0, wr1 = w_rows[ix], w_rows[ix + 1]
        for j in range(3):
            if (ix + j) % 2 == 0:
                bm_water.faces.new((wr0[j], wr1[j], wr1[j + 1]))
                bm_water.faces.new((wr0[j], wr1[j + 1], wr0[j + 1]))
            else:
                bm_water.faces.new((wr0[j], wr1[j], wr0[j + 1]))
                bm_water.faces.new((wr1[j], wr1[j + 1], wr0[j + 1]))

        dr0, dr1 = d_rows[ix], d_rows[ix + 1]
        bm_deep.faces.new((dr0[0], dr1[0], dr1[1], dr0[1]))

        # Bold white geometric foam ribbons along both shores
        for s_idx, dir_y in ((0, +1.0), (3, -1.0)):
            p0, p1 = wr0[s_idx].co, wr1[s_idx].co
            fw0 = 0.085 + 0.035 * abs(math.sin(ix * 1.6 + s_idx))
            fw1 = 0.085 + 0.035 * abs(math.sin((ix + 1) * 1.6 + s_idx))
            fv0 = bm_foam.verts.new((p0.x, p0.y - dir_y * 0.01, WATER_Z + 0.012))
            fv1 = bm_foam.verts.new((p1.x, p1.y - dir_y * 0.01, WATER_Z + 0.012))
            fv2 = bm_foam.verts.new((p1.x, p1.y + dir_y * fw1, WATER_Z + 0.008))
            fv3 = bm_foam.verts.new((p0.x, p0.y + dir_y * fw0, WATER_Z + 0.008))
            if dir_y > 0:
                bm_foam.faces.new((fv0, fv1, fv2, fv3))
            else:
                bm_foam.faces.new((fv1, fv0, fv3, fv2))

    # Iconic Diorama Cascading Faceted Waterfalls & Mist Plumes at West & East Cliff Outlets!
    for end_idx, dir_x in ((0, -1.0), (-1, +1.0)):
        tvs = w_rows[end_idx]
        x_brink = tvs[0].co.x
        rc_end = river_center_y(x_brink)
        hw_end = abs(tvs[-1].co.y - tvs[0].co.y) * 0.5

        # Build a 6-step curved faceted waterfall ribbon arcing gracefully off the cliff (Z: -0.22 -> -3.05)
        fall_steps = [
            (0.00, 0.00, 1.00, 0.00),
            (0.14, -0.22, 0.96, 0.02),
            (0.28, -0.68, 0.90, -0.02),
            (0.38, -1.32, 0.82, 0.03),
            (0.45, -2.10, 0.72, -0.02),
            (0.50, -2.95, 0.58, 0.00),
        ]
        wf_rings = []
        for s_i, (dx_out, dz_drop, w_scale, z_rip) in enumerate(fall_steps):
            px = x_brink + dir_x * dx_out
            pz = WATER_Z + dz_drop
            cur_hw = hw_end * w_scale
            row = [
                bm_water.verts.new((px, rc_end - cur_hw, pz)),
                bm_water.verts.new((px + dir_x * 0.04, rc_end - cur_hw * 0.35, pz + z_rip)),
                bm_water.verts.new((px + dir_x * 0.04, rc_end + cur_hw * 0.35, pz - z_rip)),
                bm_water.verts.new((px, rc_end + cur_hw, pz)),
            ]
            wf_rings.append(row)

            # White foam crest at brink & breaking foam streaks halfway down
            if s_i in (0, 2, 4):
                add_box_to_bm(
                    bm_foam,
                    Vector((px + dir_x * 0.03, rc_end, pz + 0.02)),
                    Vector((0.11, cur_hw * 1.65, 0.07)),
                    Euler((0.0, dir_x * 0.35, 0.0)),
                )

        for s_i in range(len(wf_rings) - 1):
            r0, r1 = wf_rings[s_i], wf_rings[s_i + 1]
            for j in range(3):
                if dir_x < 0:
                    bm_water.faces.new((r0[j + 1], r0[j], r1[j], r1[j + 1]))
                else:
                    bm_water.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))

        # Billowing faceted low-poly mist cloud puffs cushioning the base of each waterfall!
        mist_offsets = [
            (0.54, 0.0, -2.92, 0.42),
            (0.46, -0.34, -2.78, 0.31),
            (0.48, +0.34, -2.82, 0.32),
            (0.62, 0.05, -3.18, 0.28),
        ]
        for mx_off, my_off, mz_pos, m_rad in mist_offsets:
            res = bmesh.ops.create_icosphere(bm_foam, subdivisions=1, radius=m_rad)
            for v in res["verts"]:
                v.co.x = v.co.x * 0.92 + x_brink + dir_x * mx_off
                v.co.y = v.co.y * 1.15 + rc_end + my_off
                v.co.z = v.co.z * 0.78 + mz_pos

    for bm in (bm_canyon, bm_deep, bm_water, bm_foam):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    objs.append(new_mesh_obj("ChuHanCanyonRock", bm_canyon, mats["CliffRockDark"]))
    objs.append(new_mesh_obj("ChuHanWaterDeep", bm_deep, mats["WaterDeep"]))
    objs.append(new_mesh_obj("ChuHanWaterSurface", bm_water, mats["WaterSurface"]))
    objs.append(new_mesh_obj("ChuHanWaterFoam", bm_foam, mats["WaterFoam"]))
    for bm in (bm_canyon, bm_deep, bm_water, bm_foam):
        bm.free()

    # 5. Detached Floating Rock Shards drifting under the cliff
    shards = [
        (-4.5, -3.9, -2.65, 0.42),
        (+4.8, -2.8, -2.95, 0.36),
        (+1.9, -4.9, -3.65, 0.34),
        (-3.5, +4.6, -3.15, 0.38),
        (+0.4, +0.9, -5.55, 0.45),
    ]
    for idx, (sx, sy, sz, srad) in enumerate(shards):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=1, radius=srad)
        for v in bm_s.verts:
            v.co.x *= rng.uniform(0.72, 1.35)
            v.co.y *= rng.uniform(0.72, 1.35)
            v.co.z *= rng.uniform(0.65, 1.25)
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        so = new_mesh_obj(f"FloatingShard_{idx}", bm_s, mats["CliffRock"])
        so.location = (sx, sy, sz)
        bm_s.free()
        objs.append(so)

    return objs


def add_inlaid_groove_strip(bm: bmesh.types.BMesh, p0: tuple[float, float], p1: tuple[float, float],
                            half_w: float = 0.034):
    """
    Crisp, zero-z-fighting 3D carved groove strip slightly proud of Z=0.0 (+0.0045 -> +0.002 -> +0.0045)
    so every rank, file, palace diagonal, and fiducial marker reads razor-sharp from every zoom distance!
    """
    v0 = Vector((p0[0], p0[1], 0.0))
    v1 = Vector((p1[0], p1[1], 0.0))
    d = v1 - v0
    if d.length < 1e-4:
        return
    dn = d.normalized()
    perp = Vector((-dn.y, dn.x, 0.0)) * half_w
    s0 = v0 - dn * (half_w * 0.45)
    s1 = v1 + dn * (half_w * 0.45)

    z_rim = 0.0045
    z_mid = 0.0075

    aL = bm.verts.new((s0.x + perp.x, s0.y + perp.y, z_rim))
    aC = bm.verts.new((s0.x, s0.y, z_mid))
    aR = bm.verts.new((s0.x - perp.x, s0.y - perp.y, z_rim))

    bL = bm.verts.new((s1.x + perp.x, s1.y + perp.y, z_rim))
    bC = bm.verts.new((s1.x, s1.y, z_mid))
    bR = bm.verts.new((s1.x - perp.x, s1.y - perp.y, z_rim))

    bm.faces.new((aL, bL, bC, aC))
    bm.faces.new((aC, bC, bR, aR))


def build_chessboard_markings(mats: dict) -> list[bpy.types.Object]:
    """Crisp dark-umber Xiangqi grid lines, double outer border, Palace X-diagonals, and 14 fiducial crosses."""
    bm_g = bmesh.new()

    y_red_0, y_red_4 = rank_to_blender_y(0), rank_to_blender_y(4)
    y_blk_5, y_blk_9 = rank_to_blender_y(5), rank_to_blender_y(9)

    # 10 Rank lines
    for r in range(10):
        y = rank_to_blender_y(r)
        hw = 0.038 if r in (0, 4, 5, 9) else 0.030
        add_inlaid_groove_strip(bm_g, (-4.0, y), (+4.0, y), half_w=hw)

    # 9 File lines on each side of the Chu-Han canyon
    for f in range(9):
        x = -4.0 + f * 1.0
        hw = 0.038 if f in (0, 8) else 0.030
        add_inlaid_groove_strip(bm_g, (x, y_red_0), (x, y_red_4), half_w=hw)
        add_inlaid_groove_strip(bm_g, (x, y_blk_5), (x, y_blk_9), half_w=hw)

    # Outer tactical frame border around South & North halves
    pad = 0.14
    add_inlaid_groove_strip(bm_g, (-4.0 - pad, y_red_0 - pad), (+4.0 + pad, y_red_0 - pad), half_w=0.024)
    add_inlaid_groove_strip(bm_g, (-4.0 - pad, y_red_0 - pad), (-4.0 - pad, y_red_4 + 0.06), half_w=0.024)
    add_inlaid_groove_strip(bm_g, (+4.0 + pad, y_red_0 - pad), (+4.0 + pad, y_red_4 + 0.06), half_w=0.024)

    add_inlaid_groove_strip(bm_g, (-4.0 - pad, y_blk_9 + pad), (+4.0 + pad, y_blk_9 + pad), half_w=0.024)
    add_inlaid_groove_strip(bm_g, (-4.0 - pad, y_blk_5 - 0.06), (-4.0 - pad, y_blk_9 + pad), half_w=0.024)
    add_inlaid_groove_strip(bm_g, (+4.0 + pad, y_blk_5 - 0.06), (+4.0 + pad, y_blk_9 + pad), half_w=0.024)

    # Imperial Palace X-diagonals
    add_inlaid_groove_strip(bm_g, (-1.0, rank_to_blender_y(0)), (+1.0, rank_to_blender_y(2)), half_w=0.026)
    add_inlaid_groove_strip(bm_g, (+1.0, rank_to_blender_y(0)), (-1.0, rank_to_blender_y(2)), half_w=0.026)
    add_inlaid_groove_strip(bm_g, (-1.0, rank_to_blender_y(7)), (+1.0, rank_to_blender_y(9)), half_w=0.026)
    add_inlaid_groove_strip(bm_g, (+1.0, rank_to_blender_y(7)), (-1.0, rank_to_blender_y(9)), half_w=0.026)

    # 14 Soldier & Cannon Fiducial L-Ticks
    fiducials = [
        (1, 2), (7, 2), (1, 7), (7, 7),
        (0, 3), (2, 3), (4, 3), (6, 3), (8, 3),
        (0, 6), (2, 6), (4, 6), (6, 6), (8, 6),
    ]
    off = 0.095
    arm = 0.165
    for f, r in fiducials:
        cx = -4.0 + f * 1.0
        cy = rank_to_blender_y(r)
        for sx in (-1, 1):
            if (f == 0 and sx == -1) or (f == 8 and sx == 1):
                continue
            for sy in (-1, 1):
                px = cx + sx * off
                py = cy + sy * off
                add_inlaid_groove_strip(bm_g, (px, py), (px + sx * arm, py), half_w=0.020)
                add_inlaid_groove_strip(bm_g, (px, py), (px, py + sy * arm), half_w=0.020)

    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    obj = new_mesh_obj("ChessboardGrooves", bm_g, mats["BoardGroove"])
    bm_g.free()
    return [obj]


def build_wooden_bridge(name: str, x_pos: float, mats: dict) -> list[bpy.types.Object]:
    """Graceful 9-plank low-poly arched timber bridge spanning the wide Chu-Han canyon (strictly inside Y in [-0.58..+0.58])."""
    bm_plank = bmesh.new()
    bm_frame = bmesh.new()

    rc = river_center_y(x_pos)
    half_len = 0.54  # Ends at rc ± 0.54, leaving Ranks 4/5 at ±0.725 completely clear!
    width = 0.74
    n_planks = 9

    def arch_z(t_norm: float) -> float:
        return 0.01 + 0.18 * (1.0 - t_norm * t_norm)

    # Curved side stringer beams
    for sx in (-width * 0.43, width * 0.43):
        for seg in range(8):
            t0 = -1.0 + 2.0 * seg / 8.0
            t1 = -1.0 + 2.0 * (seg + 1) / 8.0
            y0, y1 = rc + t0 * half_len, rc + t1 * half_len
            z0, z1 = arch_z(t0) - 0.035, arch_z(t1) - 0.035
            ang = math.atan2(z1 - z0, y1 - y0)
            slen = math.hypot(y1 - y0, z1 - z0) * 1.06
            add_box_to_bm(bm_frame, Vector((x_pos + sx, 0.5 * (y0 + y1), 0.5 * (z0 + z1))),
                          Vector((0.06, slen, 0.06)), Euler((ang, 0.0, 0.0)))

    # Deck planks
    for i in range(n_planks):
        t = -0.90 + 1.80 * i / (n_planks - 1)
        py = rc + t * half_len
        pz = arch_z(t)
        ang = math.atan(-2.0 * 0.18 * t / half_len)
        add_box_to_bm(bm_plank, Vector((x_pos, py, pz)), Vector((width, 0.102, 0.034)), Euler((ang, 0.0, 0.0)))

    # Railing posts & top/mid rails
    post_ts = [-0.94, -0.47, 0.0, +0.47, +0.94]
    for sx in (-width * 0.46, width * 0.46):
        for pt in post_ts:
            py = rc + pt * half_len
            pz = arch_z(pt) + 0.125
            add_box_to_bm(bm_frame, Vector((x_pos + sx, py, pz)), Vector((0.054, 0.054, 0.27)))

        for k in range(len(post_ts) - 1):
            t0, t1 = post_ts[k], post_ts[k + 1]
            y0, y1 = rc + t0 * half_len, rc + t1 * half_len
            z0, z1 = arch_z(t0) + 0.23, arch_z(t1) + 0.23
            ang = math.atan2(z1 - z0, y1 - y0)
            rlen = math.hypot(y1 - y0, z1 - z0) + 0.03
            add_box_to_bm(bm_plank, Vector((x_pos + sx, 0.5 * (y0 + y1), 0.5 * (z0 + z1))),
                          Vector((0.044, rlen, 0.040)), Euler((ang, 0.0, 0.0)))

    bmesh.ops.recalc_face_normals(bm_plank, faces=bm_plank.faces)
    bmesh.ops.recalc_face_normals(bm_frame, faces=bm_frame.faces)
    o1 = new_mesh_obj(f"{name}_Planks", bm_plank, mats["Wood"])
    o2 = new_mesh_obj(f"{name}_Frame", bm_frame, mats["WoodDark"])
    bm_plank.free()
    bm_frame.free()
    return [o1, o2]


def build_deciduous_tree(name: str, pos: tuple[float, float, float], scale: float,
                         foliage_mat, mats: dict, seed: int) -> list[bpy.types.Object]:
    rng = random.Random(seed)
    bm_trunk = bmesh.new()
    bm_leaf = bmesh.new()

    h_trunk = 0.82 * scale
    bmesh.ops.create_cone(
        bm_trunk, cap_ends=True, cap_tris=True, segments=6,
        radius1=0.11 * scale, radius2=0.058 * scale, depth=h_trunk,
        matrix=Matrix.Translation((0.0, 0.0, h_trunk * 0.48))
    )
    for side, yaw in ((1, 0.5), (-1, 2.4)):
        br_len = 0.40 * scale
        rot = Euler((0.48 * side, 0.25, yaw)).to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm_trunk, cap_ends=True, cap_tris=True, segments=5,
            radius1=0.048 * scale, radius2=0.024 * scale, depth=br_len,
            matrix=Matrix.Translation((0.04 * side * scale, 0.0, h_trunk * 0.76)) @ rot
        )

    lobes = [
        (0.0, 0.0, h_trunk * 1.12, 0.47 * scale),
        (0.23 * scale, 0.13 * scale, h_trunk * 0.95, 0.33 * scale),
        (-0.21 * scale, -0.14 * scale, h_trunk * 0.99, 0.35 * scale),
    ]
    for lx, ly, lz, lrad in lobes:
        res = bmesh.ops.create_icosphere(bm_leaf, subdivisions=1, radius=lrad)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.88, 1.14) + lx
            v.co.y = v.co.y * rng.uniform(0.88, 1.14) + ly
            v.co.z = v.co.z * rng.uniform(0.80, 1.06) + lz

    bmesh.ops.recalc_face_normals(bm_trunk, faces=bm_trunk.faces)
    bmesh.ops.recalc_face_normals(bm_leaf, faces=bm_leaf.faces)
    o_tr = new_mesh_obj(f"{name}_Trunk", bm_trunk, mats["WoodDark"])
    o_lf = new_mesh_obj(f"{name}_Canopy", bm_leaf, foliage_mat)
    yaw_rot = rng.uniform(0, math.tau)
    for o in (o_tr, o_lf):
        o.location = pos
        o.rotation_euler = (0, 0, yaw_rot)
    bm_trunk.free()
    bm_leaf.free()
    return [o_tr, o_lf]


def build_conifer_tree(name: str, pos: tuple[float, float, float], scale: float,
                       cone_mat, mats: dict, seed: int) -> list[bpy.types.Object]:
    rng = random.Random(seed)
    bm_trunk = bmesh.new()
    bm_cone = bmesh.new()

    bmesh.ops.create_cone(
        bm_trunk, cap_ends=True, cap_tris=True, segments=6,
        radius1=0.09 * scale, radius2=0.048 * scale, depth=0.44 * scale,
        matrix=Matrix.Translation((0.0, 0.0, 0.20 * scale))
    )
    tiers = [
        (0.54 * scale, 0.46 * scale, 0.52 * scale),
        (0.86 * scale, 0.38 * scale, 0.46 * scale),
        (1.15 * scale, 0.29 * scale, 0.42 * scale),
        (1.40 * scale, 0.19 * scale, 0.36 * scale),
    ]
    for idx, (zc, rad, h) in enumerate(tiers):
        rot = Euler((rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), idx * 0.42)).to_matrix().to_4x4()
        res = bmesh.ops.create_cone(
            bm_cone, cap_ends=True, cap_tris=True, segments=7,
            radius1=rad, radius2=0.02 * scale, depth=h,
            matrix=Matrix.Translation((0.0, 0.0, zc)) @ rot
        )
        for v in res["verts"]:
            if v.co.z < zc:
                v.co.z += rng.uniform(-0.035, 0.035) * scale

    bmesh.ops.recalc_face_normals(bm_trunk, faces=bm_trunk.faces)
    bmesh.ops.recalc_face_normals(bm_cone, faces=bm_cone.faces)
    o_tr = new_mesh_obj(f"{name}_Trunk", bm_trunk, mats["WoodDark"])
    o_cn = new_mesh_obj(f"{name}_Needles", bm_cone, cone_mat)
    for o in (o_tr, o_cn):
        o.location = pos
    bm_trunk.free()
    bm_cone.free()
    return [o_tr, o_cn]


def build_watchtower(name: str, pos: tuple[float, float, float], yaw: float, scale: float, mats: dict) -> list[bpy.types.Object]:
    bm_light = bmesh.new()
    bm_dark = bmesh.new()
    s = scale
    bw_bot = 0.33 * s
    bw_deck = 0.26 * s
    z_deck = 0.86 * s
    z_eave = 1.40 * s

    for sx in (-1, 1):
        for sy in (-1, 1):
            p0 = Vector((sx * bw_bot, sy * bw_bot, -0.05 * s))
            p1 = Vector((sx * bw_deck, sy * bw_deck, z_deck))
            d = p1 - p0
            add_box_to_bm(bm_dark, 0.5 * (p0 + p1), Vector((0.06 * s, 0.06 * s, d.length)),
                          Euler((math.atan2(-d.y, d.z), math.atan2(d.x, d.z), 0.0)))
            add_box_to_bm(bm_dark, Vector((sx * bw_deck, sy * bw_deck, 0.5 * (z_deck + z_eave))),
                          Vector((0.05 * s, 0.05 * s, z_eave - z_deck)))

    brace_len = math.hypot(2.0 * bw_deck, z_deck * 0.82)
    brace_ang = math.atan2(z_deck * 0.82, 2.0 * bw_deck)
    for sy in (-1, 1):
        ym = sy * 0.5 * (bw_bot + bw_deck)
        for dir_s in (-1, 1):
            add_box_to_bm(bm_light, Vector((0.0, ym, z_deck * 0.45)),
                          Vector((brace_len, 0.03 * s, 0.035 * s)), Euler((0.0, dir_s * brace_ang, 0.0)))
    for sx in (-1, 1):
        xm = sx * 0.5 * (bw_bot + bw_deck)
        for dir_s in (-1, 1):
            add_box_to_bm(bm_light, Vector((xm, 0.0, z_deck * 0.45)),
                          Vector((0.03 * s, brace_len, 0.035 * s)), Euler((dir_s * brace_ang, 0.0, 0.0)))

    for k in range(5):
        py = (-0.8 + 0.4 * k) * bw_deck * 1.12
        add_box_to_bm(bm_light, Vector((0.0, py, z_deck + 0.02 * s)), Vector((bw_deck * 2.28, 0.11 * s, 0.036 * s)))

    z_rail = z_deck + 0.23 * s
    for sy in (-1, 1):
        add_box_to_bm(bm_light, Vector((0.0, sy * bw_deck, z_rail)), Vector((bw_deck * 2.1, 0.036 * s, 0.04 * s)))
    for sx in (-1, 1):
        add_box_to_bm(bm_light, Vector((sx * bw_deck, 0.0, z_rail)), Vector((0.036 * s, bw_deck * 2.1, 0.04 * s)))

    bmesh.ops.create_cone(
        bm_dark, cap_ends=True, cap_tris=True, segments=4,
        radius1=bw_deck * 1.80, radius2=0.03 * s, depth=0.36 * s,
        matrix=Matrix.Translation((0.0, 0.0, z_eave + 0.16 * s)) @ Euler((0, 0, math.pi * 0.25)).to_matrix().to_4x4()
    )

    bmesh.ops.recalc_face_normals(bm_light, faces=bm_light.faces)
    bmesh.ops.recalc_face_normals(bm_dark, faces=bm_dark.faces)
    o1 = new_mesh_obj(f"{name}_Planks", bm_light, mats["Wood"])
    o2 = new_mesh_obj(f"{name}_Frame", bm_dark, mats["WoodDark"])
    for o in (o1, o2):
        o.location = pos
        o.rotation_euler = (0, 0, yaw)
    bm_light.free()
    bm_dark.free()
    return [o1, o2]


def build_campfire(name: str, pos: tuple[float, float, float], mats: dict, idx: int) -> list[bpy.types.Object]:
    rng = random.Random(200 + idx)
    bm_stone = bmesh.new()
    bm_logs = bmesh.new()
    bm_fcore = bmesh.new()
    bm_fouter = bmesh.new()

    for i in range(9):
        ang = math.tau * i / 9.0
        rx, ry = math.cos(ang) * 0.26, math.sin(ang) * 0.26
        res = bmesh.ops.create_icosphere(bm_stone, subdivisions=1, radius=0.072)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.8, 1.25) + rx
            v.co.y = v.co.y * rng.uniform(0.8, 1.25) + ry
            v.co.z = v.co.z * 0.68 + 0.03

    for k in range(3):
        ang = k * math.pi / 3.0 + 0.25
        add_box_to_bm(bm_logs, Vector((0.0, 0.0, 0.05 + 0.015 * k)), Vector((0.35, 0.065, 0.058)), Euler((0.0, 0.14, ang)))

    bmesh.ops.create_cone(bm_fouter, cap_ends=True, cap_tris=True, segments=5,
                          radius1=0.13, radius2=0.01, depth=0.33, matrix=Matrix.Translation((0.0, 0.0, 0.20)))
    bmesh.ops.create_cone(bm_fcore, cap_ends=True, cap_tris=True, segments=5,
                          radius1=0.08, radius2=0.008, depth=0.21,
                          matrix=Matrix.Translation((0.0, 0.0, 0.15)) @ Euler((0, 0, 0.4)).to_matrix().to_4x4())

    for bm in (bm_stone, bm_logs, bm_fouter, bm_fcore):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    o_st = new_mesh_obj(f"{name}_Stones", bm_stone, mats["StoneProp"])
    o_lg = new_mesh_obj(f"{name}_Logs", bm_logs, mats["WoodDark"])
    o_fo = new_mesh_obj(f"CampfireFlameOuter_{idx}", bm_fouter, mats["FlameOuter"])
    o_fc = new_mesh_obj(f"CampfireFlameCore_{idx}", bm_fcore, mats["FlameCore"])
    for o in (o_st, o_lg, o_fo, o_fc):
        o.location = pos
    for bm in (bm_stone, bm_logs, bm_fouter, bm_fcore):
        bm.free()
    return [o_st, o_lg, o_fo, o_fc]


def build_boulders_and_bushes(mats: dict) -> list[bpy.types.Object]:
    rng = random.Random(888)
    bm_rock = bmesh.new()
    bm_bush_a = bmesh.new()
    bm_bush_b = bmesh.new()

    boulders = [
        (-4.95, -4.35, -0.04, 0.36),
        (-4.55, -4.85, -0.04, 0.22),
        (+4.85, -4.55, -0.04, 0.40),
        (+4.45, -5.05, -0.04, 0.24),
        (+4.95, +3.75, -0.04, 0.42),
        (+4.60, +4.35, -0.04, 0.25),
        (-4.85, +4.25, -0.04, 0.36),
        (-3.25, +5.45, -0.04, 0.30),
        (+3.15, -5.45, -0.04, 0.32),
    ]
    for bx, by, bz, brad in boulders:
        res = bmesh.ops.create_icosphere(bm_rock, subdivisions=1, radius=brad)
        for v in res["verts"]:
            v.co.x = v.co.x * rng.uniform(0.80, 1.28) + bx
            v.co.y = v.co.y * rng.uniform(0.80, 1.28) + by
            v.co.z = max(-0.10, v.co.z * rng.uniform(0.62, 0.95) + bz + brad * 0.42)

    bushes = [
        (-5.05, -3.65, -0.03, 0.23, True),
        (+4.15, -5.30, -0.03, 0.25, False),
        (+5.15, -3.85, -0.03, 0.22, True),
        (-4.95, -1.05, -0.03, 0.21, True),
        (+4.95, +2.45, -0.03, 0.24, False),
        (+4.50, +4.85, -0.03, 0.23, True),
        (-4.40, +5.05, -0.03, 0.25, False),
        (-2.55, +5.55, -0.03, 0.21, True),
    ]
    for bx, by, bz, brad, use_orange in bushes:
        target_bm = bm_bush_a if use_orange else bm_bush_b
        for k in range(2):
            res = bmesh.ops.create_icosphere(target_bm, subdivisions=1, radius=brad * (1.0 - 0.22 * k))
            ox = bx + k * 0.13 * rng.choice([-1, 1])
            oy = by + k * 0.13 * rng.choice([-1, 1])
            for v in res["verts"]:
                v.co.x = v.co.x * rng.uniform(0.85, 1.18) + ox
                v.co.y = v.co.y * rng.uniform(0.85, 1.18) + oy
                v.co.z = v.co.z * 0.72 + bz + brad * 0.40

    for bm in (bm_rock, bm_bush_a, bm_bush_b):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    objs = [
        new_mesh_obj("PerimeterBoulders", bm_rock, mats["StoneProp"]),
        new_mesh_obj("PerimeterBushesOrange", bm_bush_a, mats["FoliageOrange"]),
        new_mesh_obj("PerimeterBushesOlive", bm_bush_b, mats["PineOlive"]),
    ]
    for bm in (bm_rock, bm_bush_a, bm_bush_b):
        bm.free()
    return objs


def bake_stylized_vertex_channels(objs: list[bpy.types.Object]):
    all_verts = []
    all_polys = []
    v_offset = 0
    for obj in objs:
        if "Water" in obj.name or "Flame" in obj.name or "FloatingShard" in obj.name:
            continue
        mw = obj.matrix_world
        mesh = obj.data
        for v in mesh.vertices:
            all_verts.append(mw @ v.co)
        for p in mesh.polygons:
            all_polys.append([vi + v_offset for vi in p.vertices])
        v_offset += len(mesh.vertices)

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

    for obj in objs:
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        bm.normal_update()

        mw = obj.matrix_world
        rot_m = mw.to_3x3()
        is_special = ("Water" in obj.name or "Flame" in obj.name)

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
                    loc, _, _, dist = bvh.ray_cast(origin, ray_dir, 1.35)
                    if loc is not None:
                        hits += (1.0 - dist / 1.35)
                vert_ao[v.index] = max(0.18, 1.0 - (hits / len(hemi_dirs)) * 0.85)

        col_layer = bm.loops.layers.color.new("Col")
        rng_f = random.Random(hash(obj.name) & 0xFFFFFFFF)

        for f in bm.faces:
            facet_var = rng_f.uniform(-0.045, 0.045)
            f_center_z = (mw @ f.calc_center_median()).z
            v_grad = max(0.10, min(0.95, 0.58 + f_center_z * 0.09 + facet_var))
            for loop in f.loops:
                vi = loop.vert.index
                if is_special:
                    loop[col_layer] = (1.0, 0.0, 0.55, 1.0)
                else:
                    ao_val = max(0.12, min(1.0, vert_ao[vi] * (1.0 - 0.35 * vert_concave[vi])))
                    cav_val = max(0.0, min(1.0, vert_convex[vi]))
                    loop[col_layer] = (ao_val, cav_val, v_grad, 1.0)

        bm.to_mesh(mesh)
        bm.free()
        for poly in mesh.polygons:
            poly.use_smooth = False


def render_verification_preview():
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'CYCLES'
    if scene.render.engine == 'CYCLES':
        scene.cycles.samples = 24

    scene.render.resolution_x = 1360
    scene.render.resolution_y = 880
    scene.render.filepath = PREVIEW_PNG

    world = bpy.data.worlds.new("StyleBWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg is None:
        bg = world.node_tree.nodes.new('ShaderNodeBackground')
        wout = next((n for n in world.node_tree.nodes if n.type == 'OUTPUT_WORLD'), None) or world.node_tree.nodes.new('ShaderNodeOutputWorld')
        world.node_tree.links.new(bg.outputs[0], wout.inputs[0])
    bg.inputs[0].default_value = (0.042, 0.076, 0.105, 1.0)
    bg.inputs[1].default_value = 1.2

    sun_data = bpy.data.lights.new("SunKey", type='SUN')
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.89, 0.72)
    sun_obj = bpy.data.objects.new("SunKey", sun_data)
    bpy.context.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = Euler((math.radians(50), math.radians(-20), math.radians(36)))

    fill_data = bpy.data.lights.new("CoolFill", type='SUN')
    fill_data.energy = 1.25
    fill_data.color = (0.42, 0.66, 0.88)
    fill_obj = bpy.data.objects.new("CoolFill", fill_data)
    bpy.context.collection.objects.link(fill_obj)
    fill_obj.rotation_euler = Euler((math.radians(125), math.radians(28), math.radians(-140)))

    # 35.5-degree isometric-style diorama camera (shows both the full 9x10 board AND the dramatic inverted rock cliff!)
    cam_data = bpy.data.cameras.new("DioramaCam")
    cam_data.lens = 85.0  # ~23.8 deg FOV
    cam_obj = bpy.data.objects.new("DioramaCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (-23.8, -24.5, 20.6)
    direction = Vector((0.0, 0.0, -1.15)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)


def main():
    reset_scene()
    mats = create_palette()
    all_objs = []

    all_objs.extend(build_mesa_and_cliff(mats))
    all_objs.extend(build_chessboard_markings(mats))

    # Two graceful arched wooden bridges at X = -2.5 and X = +2.5
    all_objs.extend(build_wooden_bridge("Bridge_West", -2.5, mats))
    all_objs.extend(build_wooden_bridge("Bridge_East", +2.5, mats))

    # Perimeter Autumn Trees (strictly outside [-4.35..+4.35] x [-5.0..+5.0])
    all_objs.extend(build_conifer_tree("Pine_SW1", (-5.15, -2.95, -0.02), 1.05, mats["PineAmber"], mats, 11))
    all_objs.extend(build_conifer_tree("Pine_SW2", (-4.85, -3.75, -0.02), 1.22, mats["FoliageOrange"], mats, 12))
    all_objs.extend(build_deciduous_tree("Tree_SW3", (-4.70, -2.05, -0.02), 0.94, mats["FoliageGold"], mats, 13))

    all_objs.extend(build_conifer_tree("Pine_NW1", (-2.05, +5.45, -0.02), 1.15, mats["FoliageOrange"], mats, 21))
    all_objs.extend(build_conifer_tree("Pine_NW2", (-1.25, +5.68, -0.02), 1.32, mats["PineAmber"], mats, 22))
    all_objs.extend(build_deciduous_tree("Tree_NW3", (-0.35, +5.42, -0.02), 1.04, mats["FoliageGold"], mats, 23))

    all_objs.extend(build_conifer_tree("Pine_NE1", (+4.75, +3.05, -0.02), 1.16, mats["PineAmber"], mats, 31))
    all_objs.extend(build_deciduous_tree("Tree_NE2", (+5.18, +2.15, -0.02), 1.08, mats["FoliageOrange"], mats, 32))
    all_objs.extend(build_deciduous_tree("Tree_SE1", (+4.95, -3.15, -0.02), 0.92, mats["FoliageGold"], mats, 33))

    # Two Skeletal Watchtowers positioned cleanly on solid banks overlooking the river outlets!
    all_objs.extend(build_watchtower("Watchtower_North", (-4.72, +1.52, -0.02), 0.22, 0.84, mats))
    all_objs.extend(build_watchtower("Watchtower_South", (+4.68, -1.48, -0.02), -0.35, 0.78, mats))

    # Two Crackling Campfires
    all_objs.extend(build_campfire("Campfire_West", (-4.92, -1.18, -0.02), mats, 0))
    all_objs.extend(build_campfire("Campfire_East", (+4.95, +1.15, -0.02), mats, 1))

    all_objs.extend(build_boulders_and_bushes(mats))

    bake_stylized_vertex_channels(all_objs)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print("EXPORTED_DIORAMA_V2_GLB:", OUT_GLB, "SIZE_BYTES:", os.path.getsize(OUT_GLB))

    render_verification_preview()
    print("RENDERED_DIORAMA_V2_PREVIEW:", PREVIEW_PNG)


if __name__ == "__main__":
    main()
