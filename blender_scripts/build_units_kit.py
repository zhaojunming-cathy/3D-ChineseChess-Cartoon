#!/usr/bin/env python3
"""
Style B Low-Poly Tactical Units Kit Generator — V2 (TA Character Lead Polished)
Upgrades over V1 based on high-res visual audit against Style B right-hand character sheet:
  1. Sleek athletic 5.3-head heroic proportions (longer legs Z=0.43, grounded wide A-stance, dark trousers contrasting against armored greaves & crimson/obsidian tassets).
  2. Fierce low-poly facial planes: sculpted angled brow/eyebrows, shadowed eye slits, crisp nose bridge, and clean beard/chin geometry.
  3. Clean outward-angled heroic weapon poses (General's Jian held in right hand angled heroically outward-downward just like Style B; Cavalry lance couched cleanly outward-forward with zero horse-neck clipping; clean infantry kettle-helm with zero flap clipping).
  4. Larger, more imposing 1.18x Wheeled Siege Cannon beside the Artillerist.
  5. Sleeker, balanced Sashimono tactical back-banner (0.26 x 0.40 with gold top/bottom trim & crisp [0..1]x[0..1] double-sided UVs).
"""

import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

WORKSPACE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(WORKSPACE_DIR, "public", "models", "units_kit.glb")
PREVIEW_PNG = "/Users/zhaojunming/.gemini/antigravity/brain/870e5136-be55-4204-9cd7-df84aabeb22e/scratch/preview_units_roster_v2.png"

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)


def reset_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for b in list(col):
            col.remove(b)


def make_mat(name: str, hex_color: str, roughness: float = 0.86, metallic: float = 0.0):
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
    return mat


def create_unit_materials():
    return {
        "FactionMain": make_mat("Mat_FactionMain", "#B82924", roughness=0.84, metallic=0.06),
        "FactionDark": make_mat("Mat_FactionDark", "#6B1816", roughness=0.88, metallic=0.04),
        "ArmorGold": make_mat("Mat_ArmorGold", "#DCA846", roughness=0.45, metallic=0.72),
        "DarkIron": make_mat("Mat_DarkIron", "#2A2F37", roughness=0.60, metallic=0.48),
        "BladeSteel": make_mat("Mat_BladeSteel", "#D5DDE6", roughness=0.28, metallic=0.88),
        "Skin": make_mat("Mat_Skin", "#DDA47E", roughness=0.88, metallic=0.0),
        "HairDark": make_mat("Mat_HairDark", "#231B18", roughness=0.92, metallic=0.0),
        "WoodPole": make_mat("Mat_WoodPole", "#8C5B32", roughness=0.88, metallic=0.0),
        "Leather": make_mat("Mat_Leather", "#462E1F", roughness=0.90, metallic=0.0),
        "HorseCoat": make_mat("Mat_HorseCoat", "#7E482A", roughness=0.86, metallic=0.0),
        "HorseMane": make_mat("Mat_HorseMane", "#291A12", roughness=0.92, metallic=0.0),
        "BannerCloth": make_mat("Mat_BannerCloth", "#A5231F", roughness=0.90, metallic=0.0),
    }


def make_empty(name: str, parent: bpy.types.Object = None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_size = 0.1
    bpy.context.collection.objects.link(emp)
    emp.location = loc
    emp.rotation_euler = rot
    if parent is not None:
        emp.parent = parent
    return emp


def make_multi_mat_mesh(name: str, parts: list[tuple[bmesh.types.BMesh, bpy.types.Material]],
                        parent: bpy.types.Object = None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)) -> bpy.types.Object:
    combined = bmesh.new()
    uv_combined = combined.loops.layers.uv.new("UVMap")
    mat_list = []

    for bm_part, mat in parts:
        if len(bm_part.faces) == 0:
            bm_part.free()
            continue
        if mat not in mat_list:
            mat_list.append(mat)
        m_idx = mat_list.index(mat)

        bmesh.ops.recalc_face_normals(bm_part, faces=bm_part.faces)
        uv_src = bm_part.loops.layers.uv.active

        vert_map = {}
        for v in bm_part.verts:
            vert_map[v.index] = combined.verts.new(v.co)

        for f in bm_part.faces:
            try:
                nf = combined.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = m_idx
                if uv_src is not None:
                    for lp_src, lp_dst in zip(f.loops, nf.loops):
                        lp_dst[uv_combined].uv = lp_src[uv_src].uv
            except ValueError:
                pass
        bm_part.free()

    mesh = bpy.data.meshes.new(name)
    combined.normal_update()
    combined.to_mesh(mesh)
    combined.free()

    for poly in mesh.polygons:
        poly.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in mat_list:
        obj.data.materials.append(m)
    obj.location = loc
    obj.rotation_euler = rot
    if parent is not None:
        obj.parent = parent
    return obj


def loft_sections(bm: bmesh.types.BMesh, sections: list[list[Vector]], cap_start=True, cap_end=True):
    rings = [[bm.verts.new(p) for p in pts] for pts in sections]
    n_pts = len(sections[0])
    for s_idx in range(len(rings) - 1):
        r0, r1 = rings[s_idx], rings[s_idx + 1]
        for i in range(n_pts):
            ni = (i + 1) % n_pts
            try:
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            except ValueError:
                pass
    if cap_start and len(rings[0]) >= 3:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_end and len(rings[-1]) >= 3:
        try:
            bm.faces.new(rings[-1])
        except ValueError:
            pass
    return rings


def poly_ring(center: Vector, rx: float, ry: float, sides: int = 8,
              front_bulge: float = 0.0, rot_x: float = 0.0, rot_y: float = 0.0, rot_z: float = 0.0) -> list[Vector]:
    pts = []
    rot = Euler((rot_x, rot_y, rot_z)).to_matrix()
    for i in range(sides):
        ang = math.tau * i / sides + math.pi / sides
        lx = math.cos(ang) * rx
        ly = math.sin(ang) * ry
        if ly < 0 and front_bulge != 0.0:
            ly -= front_bulge * (-ly / max(ry, 1e-4))
        pts.append(rot @ Vector((lx, ly, 0.0)) + center)
    return pts


def add_box(bm: bmesh.types.BMesh, center: tuple[float, float, float], size: tuple[float, float, float],
            rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def add_cone(bm: bmesh.types.BMesh, center: tuple[float, float, float], r1: float, r2: float, depth: float,
             segments: int = 6, rot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    m = Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=True, segments=segments, radius1=r1, radius2=r2, depth=depth, matrix=m)


# --- Note on Handedness when Character faces -Y (Front = -Y, Back = +Y):
#   Character's RIGHT side is -X (viewer's left when looking front-on!).
#   Character's LEFT  side is +X (viewer's right when looking front-on!).

def build_warrior_torso(parent: bpy.types.Object, mats: dict, scale_w: float = 1.0,
                        has_cape: bool = False, heavy_pauldrons: bool = False,
                        sash_trim: bool = False) -> bpy.types.Object:
    bm_main = bmesh.new()
    bm_dark = bmesh.new()
    bm_gold = bmesh.new()
    bm_leather = bmesh.new()
    bm_iron = bmesh.new()

    sw = scale_w
    # Athletic V-tapered Lamellar Cuirass (height 0.35)
    cuirass_secs = [
        poly_ring(Vector((0, 0.00, 0.00)), 0.090 * sw, 0.068, 8, front_bulge=0.008),
        poly_ring(Vector((0, 0.00, 0.10)), 0.104 * sw, 0.078, 8, front_bulge=0.015),
        poly_ring(Vector((0, -0.005, 0.22)), 0.136 * sw, 0.092, 8, front_bulge=0.024),
        poly_ring(Vector((0, 0.00, 0.31)), 0.126 * sw, 0.082, 8, front_bulge=0.012),
        poly_ring(Vector((0, 0.005, 0.35)), 0.076 * sw, 0.064, 8, front_bulge=0.004),
    ]
    loft_sections(bm_main, cuirass_secs)

    # Gold gorget collar & sculpted breastplate trim
    add_box(bm_gold, (0.0, -0.008, 0.344), (0.150 * sw, 0.130, 0.028))
    add_box(bm_dark, (0.0, -0.092, 0.22), (0.142 * sw, 0.032, 0.120), (-0.10, 0, 0))
    add_box(bm_gold, (0.0, -0.107, 0.22), (0.062 * sw, 0.020, 0.070), (-0.10, 0, 0))

    if sash_trim:
        add_box(bm_gold, (0.0, -0.100, 0.19), (0.195 * sw, 0.024, 0.024), (0, 0.52, 0))
        add_box(bm_gold, (0.0, -0.100, 0.19), (0.195 * sw, 0.024, 0.024), (0, -0.52, 0))

    # Leather Waist Belt + Gold Central Buckle + Dark Pelvis Under-Tunic
    loft_sections(bm_iron, [
        poly_ring(Vector((0, 0, -0.065)), 0.088 * sw, 0.068, 8),
        poly_ring(Vector((0, 0, -0.01)), 0.092 * sw, 0.070, 8),
    ])
    loft_sections(bm_leather, [
        poly_ring(Vector((0, 0, -0.022)), 0.100 * sw, 0.076, 8, front_bulge=0.008),
        poly_ring(Vector((0, 0, 0.030)), 0.100 * sw, 0.076, 8, front_bulge=0.008),
    ])
    add_box(bm_gold, (0.0, -0.084, 0.005), (0.060, 0.026, 0.056))

    # Flared 4-Panel Armored Tassets (腿裙甲 + 前挡)
    for sx in (-1, 1):
        add_box(bm_main, (sx * 0.110 * sw, 0.0, -0.090), (0.038, 0.142, 0.148), (0, -sx * 0.28, 0))
        add_box(bm_gold, (sx * 0.128 * sw, 0.0, -0.158), (0.042, 0.146, 0.022), (0, -sx * 0.28, 0))
        if heavy_pauldrons:
            add_box(bm_dark, (sx * 0.122 * sw, 0.0, -0.135), (0.036, 0.130, 0.092), (0, -sx * 0.34, 0))

    add_box(bm_dark, (0.0, -0.080, -0.098), (0.098 * sw, 0.024, 0.158), (0.18, 0, 0))
    add_box(bm_gold, (0.0, -0.094, -0.170), (0.102 * sw, 0.026, 0.022), (0.18, 0, 0))
    add_box(bm_dark, (0.0, +0.076, -0.092), (0.118 * sw, 0.024, 0.142), (-0.18, 0, 0))

    # Layered Curved Shoulder Pauldrons (吞肩甲)
    for sx in (-1, 1):
        px = sx * 0.154 * sw
        add_box(bm_main, (px, 0.0, 0.292), (0.096, 0.128, 0.068), (0, sx * 0.36, 0))
        add_box(bm_gold, (px + sx * 0.014, 0.0, 0.266), (0.102, 0.134, 0.020), (0, sx * 0.36, 0))
        if heavy_pauldrons:
            add_box(bm_dark, (px + sx * 0.024, 0.0, 0.236), (0.086, 0.118, 0.056), (0, sx * 0.44, 0))
            add_box(bm_gold, (px + sx * 0.030, 0.0, 0.210), (0.090, 0.122, 0.018), (0, sx * 0.44, 0))

    # Heroic Multi-Fold Faceted Battle Cape (for General)
    if has_cape:
        cape_secs = [
            [Vector((-0.12 * sw, 0.070, 0.32)), Vector((0.0, 0.088, 0.32)), Vector((0.12 * sw, 0.070, 0.32)),
             Vector((0.11 * sw, 0.058, 0.31)), Vector((-0.11 * sw, 0.058, 0.31))],
            [Vector((-0.16 * sw, 0.125, 0.12)), Vector((0.0, 0.152, 0.12)), Vector((0.16 * sw, 0.125, 0.12)),
             Vector((0.14 * sw, 0.105, 0.12)), Vector((-0.14 * sw, 0.105, 0.12))],
            [Vector((-0.21 * sw, 0.205, -0.22)), Vector((0.0, 0.240, -0.23)), Vector((0.21 * sw, 0.205, -0.22)),
             Vector((0.18 * sw, 0.180, -0.22)), Vector((-0.18 * sw, 0.180, -0.22))],
        ]
        loft_sections(bm_main, cape_secs)

    return make_multi_mat_mesh(
        f"{parent.name}_Torso",
        [
            (bm_main, mats["FactionMain"]),
            (bm_dark, mats["FactionDark"]),
            (bm_gold, mats["ArmorGold"]),
            (bm_leather, mats["Leather"]),
            (bm_iron, mats["DarkIron"]),
        ],
        parent=parent,
    )


def build_warrior_head(parent: bpy.types.Object, mats: dict, helm_style: str = "general") -> bpy.types.Object:
    bm_skin = bmesh.new()
    bm_hair = bmesh.new()
    bm_helm = bmesh.new()
    bm_dark = bmesh.new()
    bm_gold = bmesh.new()
    bm_iron = bmesh.new()

    # 1. Sculpted Faceted Face & Jaw
    head_secs = [
        poly_ring(Vector((0, 0.005, 0.00)), 0.044, 0.044, 8),
        poly_ring(Vector((0, -0.008, 0.032)), 0.060, 0.065, 8, front_bulge=0.014),
        poly_ring(Vector((0, -0.008, 0.080)), 0.070, 0.074, 8, front_bulge=0.010),
        poly_ring(Vector((0, -0.006, 0.122)), 0.070, 0.076, 8, front_bulge=0.013),
        poly_ring(Vector((0, 0.000, 0.165)), 0.060, 0.064, 8),
    ]
    loft_sections(bm_skin, head_secs)

    # Crisp 4-facet nose bridge
    add_cone(bm_skin, (0.0, -0.083, 0.086), 0.015, 0.005, 0.044, segments=4, rot=(0.25, 0, math.pi * 0.25))

    # Fierce low-poly angled eyebrows & dark eye slits on EVERY warrior (gives instant tactical character!)
    for sx in (-1, 1):
        add_box(bm_hair, (sx * 0.030, -0.079, 0.108), (0.030, 0.014, 0.010), (0, sx * 0.22, -sx * 0.12))
        add_box(bm_hair, (sx * 0.029, -0.077, 0.095), (0.020, 0.010, 0.008), (0, sx * 0.08, 0))

    # Facial Hair per veteran class
    if helm_style in ("general", "elephant", "chariot"):
        # Sculpted tapered goatee/beard + connected mustache bar
        add_cone(bm_hair, (0.0, -0.074, 0.020), 0.040, 0.010, 0.078, segments=5, rot=(math.pi + 0.18, 0, 0))
        add_box(bm_hair, (0.0, -0.080, 0.056), (0.068, 0.018, 0.015))
    elif helm_style == "cannon":
        # Connected veteran bombardier mustache & chin tuft
        add_box(bm_hair, (0.0, -0.079, 0.055), (0.060, 0.016, 0.013))
        add_box(bm_hair, (0.0, -0.076, 0.030), (0.024, 0.016, 0.022))

    # 2. Helmet Dome & Swept Neck/Cheek Guards (顿项)
    is_iron_helm = helm_style in ("soldier", "cannon", "chariot")
    bm_dome_target = bm_iron if is_iron_helm else bm_helm

    if helm_style == "soldier":
        # Clean wide-brimmed conical iron infantry kettle-helm (zero inner clipping!)
        add_cone(bm_iron, (0.0, 0.004, 0.168), 0.136, 0.024, 0.098, segments=8)
        add_cone(bm_gold, (0.0, 0.004, 0.125), 0.138, 0.130, 0.016, segments=8)  # Crisp gold rim ring
        add_cone(bm_gold, (0.0, 0.004, 0.228), 0.024, 0.006, 0.040, segments=6)
        # Compact tucked neck guard behind head only
        for sx in (-1, 1):
            add_box(bm_iron, (sx * 0.072, 0.016, 0.070), (0.020, 0.088, 0.082), (0, sx * 0.22, -sx * 0.12))
        add_box(bm_iron, (0.0, 0.080, 0.068), (0.122, 0.020, 0.082), (-0.24, 0, 0))
    else:
        helm_secs = [
            poly_ring(Vector((0, 0.004, 0.114)), 0.083, 0.088, 8, front_bulge=0.009),
            poly_ring(Vector((0, 0.004, 0.158)), 0.081, 0.086, 8, front_bulge=0.006),
            poly_ring(Vector((0, 0.004, 0.196)), 0.060, 0.064, 8),
            poly_ring(Vector((0, 0.004, 0.220)), 0.022, 0.022, 8),
        ]
        loft_sections(bm_dome_target, helm_secs)
        add_box(bm_gold, (0.0, -0.080, 0.122), (0.110, 0.032, 0.022), (-0.12, 0, 0))
        add_box(bm_gold, (0.0, 0.004, 0.170), (0.020, 0.170, 0.064))

        flap_bm = bm_dark if not is_iron_helm else bm_iron
        for sx in (-1, 1):
            add_box(flap_bm, (sx * 0.080, 0.012, 0.068), (0.022, 0.098, 0.088), (0, sx * 0.26, -sx * 0.14))
            add_box(bm_gold, (sx * 0.091, 0.012, 0.026), (0.024, 0.100, 0.015), (0, sx * 0.26, -sx * 0.14))
        add_box(flap_bm, (0.0, 0.084, 0.066), (0.128, 0.022, 0.088), (-0.26, 0, 0))

    # 3. Class-Specific Crests
    if helm_style == "general":
        for sx in (-1, 1):
            add_box(bm_gold, (sx * 0.065, -0.052, 0.165), (0.062, 0.020, 0.024), (0, -sx * 0.55, sx * 0.25))
            add_cone(bm_gold, (sx * 0.105, -0.046, 0.215), 0.019, 0.004, 0.095, segments=5, rot=(0.12, sx * 0.35, 0))
        add_cone(bm_gold, (0.0, 0.004, 0.236), 0.024, 0.013, 0.040, segments=6)
        add_cone(bm_helm, (0.0, 0.022, 0.282), 0.034, 0.008, 0.095, segments=6, rot=(-0.38, 0, 0))
    elif helm_style == "horse":
        add_box(bm_gold, (0.0, 0.005, 0.230), (0.024, 0.082, 0.036))
        add_box(bm_helm, (0.0, 0.018, 0.276), (0.030, 0.140, 0.072), (-0.22, 0, 0))
        add_cone(bm_helm, (0.0, 0.092, 0.242), 0.028, 0.006, 0.092, segments=5, rot=(-2.1, 0, 0))
    elif helm_style == "advisor":
        add_cone(bm_gold, (0.0, 0.004, 0.252), 0.022, 0.005, 0.082, segments=6)
        for sx in (-1, 1):
            add_cone(bm_helm, (sx * 0.052, 0.042, 0.290), 0.015, 0.004, 0.150, segments=5, rot=(-0.48, sx * 0.42, 0))
    elif helm_style == "elephant":
        add_box(bm_gold, (0.0, 0.004, 0.242), (0.036, 0.130, 0.058))
        for sx in (-1, 1):
            add_cone(bm_gold, (sx * 0.084, -0.054, 0.135), 0.020, 0.005, 0.090, segments=5, rot=(0.95, sx * 0.45, 0))
    elif helm_style == "chariot":
        add_box(bm_gold, (0.0, -0.084, 0.125), (0.138, 0.030, 0.034))
        add_box(bm_helm, (0.0, 0.004, 0.252), (0.138, 0.030, 0.064))
    elif helm_style == "cannon":
        add_cone(bm_gold, (0.0, 0.004, 0.242), 0.022, 0.005, 0.065, segments=6)

    return make_multi_mat_mesh(
        f"{parent.name}_Head",
        [
            (bm_skin, mats["Skin"]),
            (bm_hair, mats["HairDark"]),
            (bm_helm, mats["FactionMain"]),
            (bm_dark, mats["FactionDark"]),
            (bm_gold, mats["ArmorGold"]),
            (bm_iron, mats["DarkIron"]),
        ],
        parent=parent,
    )


def build_warrior_leg(parent: bpy.types.Object, side: int, mats: dict, leg_len: float = 0.42) -> bpy.types.Object:
    """
    Longer athletic 5.3-head leg (Z = 0 down to -leg_len = -0.42):
      - Dark charcoal pleated battle trousers (contrasting cleanly against crimson/obsidian tassets!)
      - Gold knee guard + compact upper shin armor + dark leather tactical war-boots!
    """
    bm_trouser = bmesh.new()
    bm_main = bmesh.new()
    bm_gold = bmesh.new()
    bm_boot = bmesh.new()

    z_knee = -leg_len * 0.46
    z_ankle = -leg_len * 0.80

    # Dark battle trouser thigh
    loft_sections(bm_trouser, [
        poly_ring(Vector((0, 0, 0.0)), 0.050, 0.052, 6),
        poly_ring(Vector((0, -0.005, z_knee)), 0.043, 0.045, 6),
    ])
    # Gold Knee Guard
    add_box(bm_gold, (0.0, -0.046, z_knee - 0.005), (0.056, 0.026, 0.048), (0.10, 0, 0))
    # Front shin plate + dark boot calf wrap (matching RED GENERAL in Style B!)
    loft_sections(bm_trouser, [
        poly_ring(Vector((0, -0.003, z_knee)), 0.044, 0.046, 6),
        poly_ring(Vector((0, 0.0, z_ankle)), 0.037, 0.040, 6),
    ])
    add_box(bm_main, (0.0, -0.042, 0.5 * (z_knee + z_ankle)), (0.046, 0.020, (z_knee - z_ankle) * 0.82))
    # Sturdy Dark Leather War-Boot (sole at Z = -leg_len)
    boot_h = leg_len + z_ankle
    add_box(bm_boot, (0.0, -0.022, -leg_len + boot_h * 0.5), (0.072, 0.132, boot_h))
    add_box(bm_gold, (0.0, -0.015, z_ankle), (0.075, 0.088, 0.018))
    add_box(bm_boot, (0.0, -0.086, -leg_len + 0.028), (0.062, 0.040, 0.044), (0.32, 0, 0))

    return make_multi_mat_mesh(
        f"{parent.name}_Leg_{'R' if side < 0 else 'L'}",
        [(bm_trouser, mats["HairDark"]), (bm_main, mats["FactionMain"]),
         (bm_gold, mats["ArmorGold"]), (bm_boot, mats["Leather"])],
        parent=parent,
    )


def build_warrior_arm_and_weapon(parent: bpy.types.Object, side_x: int, weapon_type: str, mats: dict) -> bpy.types.Object:
    """
    Note: Character faces -Y.
      side_x = -1 => Character's RIGHT arm (-X in Blender, viewer's left!)
      side_x = +1 => Character's LEFT  arm (+X in Blender, viewer's right!)
    Weapons angle cleanly OUTWARD (along side_x) & FORWARD (-Y) so they NEVER cross the belly or clip!
    """
    bm_dark = bmesh.new()
    bm_main = bmesh.new()
    bm_gold = bmesh.new()
    bm_skin = bmesh.new()
    bm_steel = bmesh.new()
    bm_iron = bmesh.new()
    bm_wood = bmesh.new()

    out_x = side_x * 0.024
    # Upper arm angled slightly outward
    loft_sections(bm_dark, [
        poly_ring(Vector((0, 0.0, 0.0)), 0.041, 0.041, 6),
        poly_ring(Vector((out_x * 0.6, -0.022, -0.125)), 0.036, 0.036, 6),
    ])
    # Armored Vambrace Forearm
    loft_sections(bm_main, [
        poly_ring(Vector((out_x * 0.6, -0.025, -0.125)), 0.041, 0.041, 6),
        poly_ring(Vector((out_x * 1.15, -0.078, -0.232)), 0.033, 0.034, 6),
    ])
    add_box(bm_gold, (out_x * 1.10, -0.076, -0.224), (0.072, 0.074, 0.022), (0.40, 0, 0))

    hx, hy, hz = out_x * 1.25, -0.094, -0.254
    add_box(bm_skin, (hx, hy, hz), (0.054, 0.058, 0.052), (0.35, 0, 0))

    if weapon_type == "jian_sword":
        # Broad Jian held heroically outward-forward-downward (exact match to RED GENERAL in Style B!)
        # In Blender local Z points up; rotating +1.88 rad around X tilts +Z forward & downward (-Y, -Z),
        # and rotating side_x * 0.42 around Y tilts +Z outward along side_x!
        w_rot = Euler((1.92, side_x * 0.44, 0.0))
        m_w = Matrix.Translation((hx, hy, hz)) @ w_rot.to_matrix().to_4x4()

        def w_pt(x, y, z):
            return m_w @ Vector((x, y, z))

        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.016, radius2=0.014, depth=0.125,
                              matrix=m_w @ Matrix.Translation((0, 0, -0.03)))
        bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=True, segments=6, radius1=0.026, radius2=0.012, depth=0.034,
                              matrix=m_w @ Matrix.Translation((0, 0, -0.102)))
        bmesh.ops.create_cube(bm_gold, size=1.0, matrix=m_w @ Matrix.Translation((0, 0, 0.040)) @ Matrix.Diagonal((0.122, 0.032, 0.026, 1)))

        blade_secs = [
            [w_pt(-0.033, 0, 0.052), w_pt(0, -0.012, 0.052), w_pt(0.033, 0, 0.052), w_pt(0, 0.012, 0.052)],
            [w_pt(-0.026, 0, 0.475), w_pt(0, -0.009, 0.475), w_pt(0.026, 0, 0.475), w_pt(0, 0.009, 0.475)],
            [w_pt(-0.002, 0, 0.600), w_pt(0, -0.002, 0.600), w_pt(0.002, 0, 0.600), w_pt(0, 0.002, 0.600)],
        ]
        loft_sections(bm_steel, blade_secs)

    elif weapon_type == "saber":
        # Twin Sabers angled outward & upward showing broad gleaming curved blade profile!
        w_rot = Euler((0.52, side_x * 0.52, side_x * 0.45))
        m_w = Matrix.Translation((hx, hy, hz)) @ w_rot.to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.015, radius2=0.014, depth=0.115,
                              matrix=m_w @ Matrix.Translation((0, 0, -0.02)))
        bmesh.ops.create_cube(bm_gold, size=1.0, matrix=m_w @ Matrix.Translation((0, 0, 0.042)) @ Matrix.Diagonal((0.080, 0.062, 0.020, 1)))

        def s_pt(x, y, z):
            return m_w @ Vector((x, y, z))

        saber_secs = [
            [s_pt(-0.007, -0.021, 0.052), s_pt(0.0, 0.021, 0.052), s_pt(0.007, -0.021, 0.052)],
            [s_pt(-0.006, -0.030, 0.275), s_pt(0.0, 0.016, 0.275), s_pt(0.006, -0.030, 0.275)],
            [s_pt(-0.005, -0.050, 0.440), s_pt(0.0, -0.002, 0.450), s_pt(0.005, -0.050, 0.440)],
            [s_pt(-0.001, -0.068, 0.530), s_pt(0.0, -0.058, 0.540), s_pt(0.001, -0.068, 0.530)],
        ]
        loft_sections(bm_steel, saber_secs)

    elif weapon_type == "guandao":
        m_w = Matrix.Translation((hx, hy, hz)) @ Euler((0.24, side_x * 0.14, 0.0)).to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.017, radius2=0.017, depth=0.96,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.20)))
        bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=True, segments=6, radius1=0.033, radius2=0.023, depth=0.072,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.69)))

        def g_pt(x, y, z):
            return m_w @ Vector((x, y, z))

        g_secs = [
            [g_pt(-0.008, -0.032, 0.72), g_pt(0.0, 0.034, 0.72), g_pt(0.008, -0.032, 0.72)],
            [g_pt(-0.008, -0.076, 0.88), g_pt(0.0, 0.040, 0.88), g_pt(0.008, -0.076, 0.88)],
            [g_pt(-0.006, -0.102, 1.02), g_pt(0.0, 0.015, 1.03), g_pt(0.006, -0.102, 1.02)],
            [g_pt(-0.002, -0.122, 1.12), g_pt(0.0, -0.092, 1.14), g_pt(0.002, -0.122, 1.12)],
        ]
        loft_sections(bm_steel, g_secs)

    elif weapon_type == "ji_halberd":
        m_w = Matrix.Translation((hx, hy, hz)) @ Euler((0.30, side_x * 0.14, 0.0)).to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.017, radius2=0.016, depth=0.98,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.22)))
        bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=True, segments=6, radius1=0.027, radius2=0.021, depth=0.058,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.72)))
        bmesh.ops.create_cone(bm_steel, cap_ends=True, cap_tris=True, segments=4, radius1=0.027, radius2=0.002, depth=0.26,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.88)))
        bmesh.ops.create_cube(bm_gold, size=1.0, matrix=m_w @ Matrix.Translation((0, -0.045, 0.78)) @ Matrix.Diagonal((0.018, 0.072, 0.024, 1)))
        bmesh.ops.create_cube(bm_steel, size=1.0, matrix=m_w @ Matrix.Translation((0, -0.086, 0.80)) @ Matrix.Diagonal((0.012, 0.040, 0.210, 1)))

    elif weapon_type == "cavalry_lance":
        # Couched war-lance pointing outward-forward-downward cleanly outside the horse's neck (matching RED CAVALRY in Style B!)
        m_w = Matrix.Translation((hx + side_x * 0.035, hy, hz)) @ Euler((1.76, side_x * 0.22, 0.0)).to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.017, radius2=0.015, depth=1.08,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.24)))
        bmesh.ops.create_cone(bm_main, cap_ends=True, cap_tris=True, segments=6, radius1=0.036, radius2=0.018, depth=0.07,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.78)))
        bmesh.ops.create_cone(bm_steel, cap_ends=True, cap_tris=True, segments=4, radius1=0.028, radius2=0.002, depth=0.24,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.93)))

    elif weapon_type == "infantry_spear":
        m_w = Matrix.Translation((hx, hy, hz)) @ Euler((0.46, side_x * 0.14, 0.0)).to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.015, radius2=0.014, depth=0.88,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.20)))
        bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=True, segments=6, radius1=0.024, radius2=0.016, depth=0.04,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.65)))
        bmesh.ops.create_cone(bm_steel, cap_ends=True, cap_tris=True, segments=4, radius1=0.025, radius2=0.002, depth=0.20,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.77)))

    elif weapon_type == "tower_shield":
        sx_off = side_x * 0.068
        sy_off = -0.142
        sz_off = -0.195
        add_box(bm_main, (sx_off, sy_off, sz_off), (0.245, 0.034, 0.435), (0.15, -side_x * 0.35, side_x * 0.22))
        add_box(bm_gold, (sx_off, sy_off - 0.004, sz_off), (0.268, 0.026, 0.458), (0.15, -side_x * 0.35, side_x * 0.22))
        add_cone(bm_gold, (sx_off + side_x * 0.01, sy_off - 0.026, sz_off), 0.072, 0.012, 0.046, segments=8,
                 rot=(math.pi * 0.5 + 0.15, -side_x * 0.35, side_x * 0.22))

    elif weapon_type == "oct_shield":
        sx_off, sy_off, sz_off = side_x * 0.065, -0.135, -0.205
        add_cone(bm_gold, (sx_off, sy_off, sz_off), 0.162, 0.152, 0.025, segments=8,
                 rot=(math.pi * 0.5 + 0.18, -side_x * 0.32, side_x * 0.2))
        add_cone(bm_dark, (sx_off, sy_off - 0.008, sz_off), 0.138, 0.124, 0.027, segments=8,
                 rot=(math.pi * 0.5 + 0.18, -side_x * 0.32, side_x * 0.2))
        add_cone(bm_gold, (sx_off, sy_off - 0.025, sz_off), 0.046, 0.008, 0.036, segments=6,
                 rot=(math.pi * 0.5 + 0.18, -side_x * 0.32, side_x * 0.2))

    elif weapon_type == "linstock":
        m_w = Matrix.Translation((hx, hy, hz)) @ Euler((0.68, side_x * 0.18, 0.0)).to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_wood, cap_ends=True, cap_tris=True, segments=6, radius1=0.014, radius2=0.013, depth=0.60,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.12)))
        bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=True, segments=6, radius1=0.030, radius2=0.016, depth=0.072,
                              matrix=m_w @ Matrix.Translation((0, 0, 0.44)))

    return make_multi_mat_mesh(
        f"{parent.name}_Arm_{'R' if side_x < 0 else 'L'}",
        [
            (bm_dark, mats["HairDark"]),
            (bm_main, mats["FactionMain"]),
            (bm_gold, mats["ArmorGold"]),
            (bm_skin, mats["Skin"]),
            (bm_steel, mats["BladeSteel"]),
            (bm_iron, mats["DarkIron"]),
            (bm_wood, mats["WoodPole"]),
        ],
        parent=parent,
    )


def build_sashimono_banner(parent: bpy.types.Object, mats: dict, banner_scale: float = 1.0) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Sleek, high-contrast tactical Sashimono back-banner matching Style B's exact proportions!"""
    s = banner_scale
    bm_wood = bmesh.new()
    bm_gold = bmesh.new()

    pole_h = 0.96 * s
    add_cone(bm_wood, (0.0, 0.0, pole_h * 0.5), 0.016, 0.014, pole_h, segments=6)
    add_cone(bm_gold, (0.0, 0.0, pole_h + 0.050), 0.024, 0.003, 0.10, segments=4)

    bw = 0.255 * s
    bh = 0.395 * s
    cx_flag = 0.022 + bw * 0.5
    z_top = pole_h - 0.018
    add_box(bm_wood, (cx_flag - 0.008, 0.0, z_top), (bw + 0.05, 0.022, 0.022))
    add_cone(bm_gold, (cx_flag + bw * 0.5 + 0.018, 0.0, z_top), 0.018, 0.004, 0.032, segments=6, rot=(0, math.pi * 0.5, 0))

    pole_obj = make_multi_mat_mesh(
        f"{parent.name}_BannerFrame",
        [(bm_wood, mats["WoodPole"]), (bm_gold, mats["ArmorGold"])],
        parent=parent,
    )

    bm_cloth = bmesh.new()
    uv_layer = bm_cloth.loops.layers.uv.new("UVMap")
    NX_B, NZ_B = 3, 4
    x0, x1 = 0.026, 0.026 + bw
    z1 = z_top - 0.012
    z0 = z1 - bh

    for side_y in (-0.006, +0.006):
        g_verts = {}
        for ix in range(NX_B + 1):
            u = ix / NX_B
            px = x0 + (x1 - x0) * u
            for iz in range(NZ_B + 1):
                v = iz / NZ_B
                notch = 0.022 * s * (1.0 - abs(2.0 * u - 1.0)) * (1.0 - v)
                pz = z0 + notch + (z1 - (z0 + notch)) * v
                wave_y = side_y + 0.012 * math.sin(u * math.pi) * (1.0 - 0.5 * v)
                g_verts[(ix, iz)] = (bm_cloth.verts.new((px, wave_y, pz)), u, v)

        for ix in range(NX_B):
            for iz in range(NZ_B):
                v00, u00, w00 = g_verts[(ix, iz)]
                v10, u10, w10 = g_verts[(ix + 1, iz)]
                v11, u11, w11 = g_verts[(ix + 1, iz + 1)]
                v01, u01, w01 = g_verts[(ix, iz + 1)]
                if side_y < 0:
                    face = bm_cloth.faces.new((v00, v10, v11, v01))
                    uvs = [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]
                else:
                    face = bm_cloth.faces.new((v10, v00, v01, v11))
                    uvs = [(1.0 - u10, w10), (1.0 - u00, w00), (1.0 - u01, w01), (1.0 - u11, w11)]
                for lp, uv_pt in zip(face.loops, uvs):
                    lp[uv_layer].uv = uv_pt

    cloth_obj = make_multi_mat_mesh(
        f"{parent.name}_BannerCloth",
        [(bm_cloth, mats["BannerCloth"])],
        parent=parent,
    )
    return pole_obj, cloth_obj


def assemble_foot_unit(unit_name: str, mats: dict, helm_style: str, r_weapon: str, l_weapon: str = "none",
                       scale_all: float = 1.0, scale_w: float = 1.0, has_cape: bool = False,
                       heavy_pauldrons: bool = False, sash_trim: bool = False,
                       banner_scale: float = 1.0) -> bpy.types.Object:
    """
    Assembles a 5.3-head warrior facing -Y:
      Right Weapon Arm = ArmR_Pivot at X = -0.162 (character's right hand!)
      Left  Offhand Arm = ArmL_Pivot at X = +0.162 (character's left hand!)
      Hip Scabbard on left hip (X = +0.118)!
      Grounded heroic A-stance legs!
    """
    leg_len = 0.42
    root = make_empty(f"Unit_{unit_name}")
    body_piv = make_empty(f"Unit_{unit_name}_BodyPivot", parent=root, loc=(0.0, 0.0, leg_len * scale_all))
    body_piv.scale = (scale_all, scale_all, scale_all)

    build_warrior_torso(body_piv, mats, scale_w=scale_w, has_cape=has_cape,
                        heavy_pauldrons=heavy_pauldrons, sash_trim=sash_trim)

    if r_weapon in ("jian_sword", "saber"):
        bm_scab = bmesh.new()
        bm_sgold = bmesh.new()
        # Left hip (+X) scabbard sweeping backward (+Y, -Z) just like RED GENERAL in Style B!
        add_box(bm_scab, (+0.118 * scale_w, 0.05, -0.09), (0.024, 0.42, 0.038), (-0.48, -0.16, -0.16))
        add_box(bm_sgold, (+0.130 * scale_w, 0.22, -0.18), (0.030, 0.052, 0.044), (-0.48, -0.16, -0.16))
        make_multi_mat_mesh(f"Unit_{unit_name}_Scabbard",
                            [(bm_scab, mats["Leather"]), (bm_sgold, mats["ArmorGold"])], parent=body_piv)

    head_piv = make_empty(f"Unit_{unit_name}_HeadPivot", parent=body_piv, loc=(0.0, 0.0, 0.35))
    build_warrior_head(head_piv, mats, helm_style=helm_style)

    # Character's Right Arm (-X) holds primary weapon!
    arm_r_piv = make_empty(f"Unit_{unit_name}_ArmR_Pivot", parent=body_piv, loc=(-0.160 * scale_w, 0.0, 0.28))
    build_warrior_arm_and_weapon(arm_r_piv, -1, r_weapon, mats)

    # Character's Left Arm (+X) holds shield / off-hand weapon!
    arm_l_piv = make_empty(f"Unit_{unit_name}_ArmL_Pivot", parent=body_piv, loc=(+0.160 * scale_w, 0.0, 0.28))
    build_warrior_arm_and_weapon(arm_l_piv, +1, l_weapon, mats)

    # Confident Grounded A-Stance Legs (slight outward roll ±0.085 & toe turnout ±0.14)!
    leg_r_piv = make_empty(f"Unit_{unit_name}_LegR_Pivot", parent=body_piv,
                           loc=(-0.068 * scale_w, 0.0, 0.0), rot=(0.0, +0.085, +0.14))
    build_warrior_leg(leg_r_piv, -1, mats, leg_len=leg_len)

    leg_l_piv = make_empty(f"Unit_{unit_name}_LegL_Pivot", parent=body_piv,
                           loc=(+0.068 * scale_w, 0.0, 0.0), rot=(0.0, -0.085, -0.14))
    build_warrior_leg(leg_l_piv, +1, mats, leg_len=leg_len)

    banner_piv = make_empty(f"Unit_{unit_name}_BannerPivot", parent=body_piv,
                            loc=(+0.035, 0.095, 0.18), rot=(0.0, 0.0, -0.18))
    build_sashimono_banner(banner_piv, mats, banner_scale=banner_scale)

    return root


def build_cavalry_unit(mats: dict) -> bpy.types.Object:
    root = make_empty("Unit_horse")
    horse_piv = make_empty("Unit_horse_HorseBodyPivot", parent=root, loc=(0.0, 0.0, 0.45))

    bm_coat = bmesh.new()
    bm_armor = bmesh.new()
    bm_gold = bmesh.new()
    bm_leather = bmesh.new()

    torso_secs = [
        poly_ring(Vector((0, -0.30, 0.04)), 0.094, 0.098, 8, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.18, 0.03)), 0.135, 0.148, 8, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, 0.00, 0.015)), 0.126, 0.130, 8, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, +0.19, 0.035)), 0.138, 0.140, 8, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, +0.30, 0.02)), 0.076, 0.082, 8, rot_x=math.pi * 0.5),
    ]
    loft_sections(bm_coat, torso_secs)

    add_box(bm_armor, (0.0, -0.295, 0.025), (0.240, 0.065, 0.198), (-0.18, 0, 0))
    add_box(bm_gold, (0.0, -0.322, 0.025), (0.098, 0.028, 0.148), (-0.18, 0, 0))
    for sx in (-1, 1):
        add_box(bm_gold, (sx * 0.138, -0.180, -0.015), (0.036, 0.230, 0.208), (0, -sx * 0.18, -sx * 0.12))
        add_box(bm_armor, (sx * 0.145, -0.180, -0.015), (0.032, 0.190, 0.168), (0, -sx * 0.18, -sx * 0.12))
        add_box(bm_armor, (sx * 0.136, +0.058, 0.015), (0.028, 0.270, 0.178), (0, -sx * 0.14, 0))
        add_box(bm_gold, (sx * 0.140, +0.058, -0.066), (0.030, 0.275, 0.024), (0, -sx * 0.14, 0))

    add_box(bm_leather, (0.0, 0.01, 0.138), (0.205, 0.238, 0.055))
    add_box(bm_leather, (0.0, -0.10, 0.188), (0.145, 0.042, 0.085), (0.25, 0, 0))
    add_box(bm_leather, (0.0, +0.11, 0.198), (0.165, 0.045, 0.095), (-0.25, 0, 0))

    make_multi_mat_mesh(
        "Unit_horse_Torso",
        [(bm_coat, mats["HorseCoat"]), (bm_armor, mats["FactionMain"]),
         (bm_gold, mats["ArmorGold"]), (bm_leather, mats["Leather"])],
        parent=horse_piv,
    )

    neck_piv = make_empty("Unit_horse_NeckPivot", parent=horse_piv, loc=(0.0, -0.23, 0.08))
    bm_hcoat, bm_hmane, bm_hgold, bm_harmor = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()

    loft_sections(bm_hcoat, [
        poly_ring(Vector((0, 0.0, 0.0)), 0.082, 0.106, 6, rot_x=0.35),
        poly_ring(Vector((0, -0.078, 0.168)), 0.068, 0.092, 6, rot_x=0.45),
        poly_ring(Vector((0, -0.138, 0.310)), 0.055, 0.076, 6, rot_x=0.55),
    ])
    loft_sections(bm_hcoat, [
        poly_ring(Vector((0, -0.134, 0.320)), 0.058, 0.068, 6, rot_x=1.05),
        poly_ring(Vector((0, -0.230, 0.248)), 0.048, 0.056, 6, rot_x=1.10),
        poly_ring(Vector((0, -0.330, 0.168)), 0.034, 0.040, 6, rot_x=1.12),
    ])
    for sx in (-1, 1):
        add_cone(bm_hcoat, (sx * 0.038, -0.128, 0.388), 0.018, 0.003, 0.075, segments=4, rot=(0.22, sx * 0.18, 0))
    add_box(bm_hmane, (0.0, -0.035, 0.188), (0.032, 0.062, 0.288), (-0.42, 0, 0))
    add_box(bm_hgold, (0.0, -0.242, 0.272), (0.088, 0.198, 0.022), (0.66, 0, 0))
    add_box(bm_harmor, (0.0, -0.236, 0.280), (0.056, 0.148, 0.024), (0.66, 0, 0))

    make_multi_mat_mesh(
        "Unit_horse_NeckHead",
        [(bm_hcoat, mats["HorseCoat"]), (bm_hmane, mats["HorseMane"]),
         (bm_hgold, mats["ArmorGold"]), (bm_harmor, mats["FactionMain"])],
        parent=neck_piv,
    )

    tail_piv = make_empty("Unit_horse_TailPivot", parent=horse_piv, loc=(0.0, +0.30, 0.06))
    bm_tail = bmesh.new()
    loft_sections(bm_tail, [
        poly_ring(Vector((0, 0.0, 0.0)), 0.028, 0.028, 5),
        poly_ring(Vector((0, 0.065, -0.140)), 0.044, 0.038, 5),
        poly_ring(Vector((0, 0.095, -0.315)), 0.016, 0.016, 5),
    ])
    make_multi_mat_mesh("Unit_horse_Tail", [(bm_tail, mats["HorseMane"])], parent=tail_piv)

    leg_specs = [
        ("HorseLegFL_Pivot", (-0.090, -0.21, -0.04), -0.08),
        ("HorseLegFR_Pivot", (+0.090, -0.19, -0.04), +0.06),
        ("HorseLegBL_Pivot", (-0.094, +0.21, -0.03), +0.07),
        ("HorseLegBR_Pivot", (+0.094, +0.19, -0.03), -0.05),
    ]
    for lname, lpos, pitch in leg_specs:
        lpiv = make_empty(f"Unit_horse_{lname}", parent=horse_piv, loc=lpos, rot=(pitch, 0, 0))
        bm_lc, bm_lh = bmesh.new(), bmesh.new()
        loft_sections(bm_lc, [
            poly_ring(Vector((0, 0, 0.0)), 0.048, 0.056, 6),
            poly_ring(Vector((0, 0.01, -0.185)), 0.034, 0.038, 6),
            poly_ring(Vector((0, -0.005, -0.350)), 0.025, 0.028, 6),
        ])
        loft_sections(bm_lh, [
            poly_ring(Vector((0, -0.006, -0.350)), 0.028, 0.030, 6),
            poly_ring(Vector((0, -0.014, -0.410)), 0.036, 0.040, 6),
        ])
        make_multi_mat_mesh(f"Unit_horse_{lname}_Mesh",
                            [(bm_lc, mats["HorseCoat"]), (bm_lh, mats["HorseMane"])], parent=lpiv)

    rider_piv = make_empty("Unit_horse_RiderPivot", parent=horse_piv, loc=(0.0, 0.02, 0.175))
    rider_piv.scale = (0.88, 0.88, 0.88)
    build_warrior_torso(rider_piv, mats, scale_w=0.98)

    r_head = make_empty("Unit_horse_HeadPivot", parent=rider_piv, loc=(0.0, 0.0, 0.35))
    build_warrior_head(r_head, mats, helm_style="horse")

    # Right arm (-X) holds couched cavalry lance cleanly outside horse's right shoulder!
    r_arm_r = make_empty("Unit_horse_ArmR_Pivot", parent=rider_piv, loc=(-0.162, 0.0, 0.28))
    build_warrior_arm_and_weapon(r_arm_r, -1, "cavalry_lance", mats)

    # Left arm (+X) holds reins!
    r_arm_l = make_empty("Unit_horse_ArmL_Pivot", parent=rider_piv, loc=(+0.162, 0.0, 0.28), rot=(0.28, -0.18, 0))
    build_warrior_arm_and_weapon(r_arm_l, +1, "none", mats)

    for sx, sname in ((-1, "R"), (+1, "L")):
        r_leg = make_empty(f"Unit_horse_RiderLeg{sname}", parent=rider_piv,
                           loc=(sx * 0.118, -0.03, -0.02), rot=(0.45, sx * 0.28, 0))
        build_warrior_leg(r_leg, sx, mats, leg_len=0.38)

    banner_piv = make_empty("Unit_horse_BannerPivot", parent=rider_piv,
                            loc=(+0.035, 0.095, 0.18), rot=(0.0, 0.0, -0.18))
    build_sashimono_banner(banner_piv, mats, banner_scale=0.98)

    return root


def build_cannon_unit(mats: dict) -> bpy.types.Object:
    """Imposing 1.18x Wheeled Siege Cannon + Veteran Artillerist Crewman matching Style B bottom-right!"""
    root = make_empty("Unit_cannon")

    cs = 1.16
    carr_piv = make_empty("Unit_cannon_CarriagePivot", parent=root, loc=(-0.145, -0.03, 0.0))
    carr_piv.scale = (cs, cs, cs)

    bm_cwood, bm_ciron, bm_cgold = bmesh.new(), bmesh.new(), bmesh.new()
    for sx in (-1, 1):
        cx = sx * 0.088
        add_box(bm_cwood, (cx, -0.05, 0.175), (0.038, 0.27, 0.125))
        add_box(bm_cwood, (cx * 0.88, +0.15, 0.098), (0.035, 0.29, 0.078), (-0.46, 0, 0))
        add_box(bm_ciron, (cx, -0.05, 0.238), (0.044, 0.12, 0.022))

    add_box(bm_cwood, (0.0, -0.07, 0.135), (0.28, 0.058, 0.058))
    add_box(bm_cwood, (0.0, +0.26, 0.042), (0.20, 0.068, 0.048))
    add_cone(bm_ciron, (0.0, -0.07, 0.165), 0.024, 0.024, 0.36, segments=6, rot=(0, math.pi * 0.5, 0))

    make_multi_mat_mesh(
        "Unit_cannon_CarriageBody",
        [(bm_cwood, mats["WoodPole"]), (bm_ciron, mats["DarkIron"]), (bm_cgold, mats["ArmorGold"])],
        parent=carr_piv,
    )

    w_rad = 0.165
    for sx, wname in ((-1, "WheelL_Pivot"), (+1, "WheelR_Pivot")):
        wpiv = make_empty(f"Unit_cannon_{wname}", parent=carr_piv, loc=(sx * 0.158, -0.07, w_rad))
        bm_ww, bm_wi, bm_wg = bmesh.new(), bmesh.new(), bmesh.new()
        N_RIM = 10
        for k in range(N_RIM):
            am = math.tau * (k + 0.5) / N_RIM
            seg_l = 2.0 * w_rad * math.sin(math.pi / N_RIM) * 1.06
            ym, zm = math.cos(am) * (w_rad - 0.018), math.sin(am) * (w_rad - 0.018)
            add_box(bm_ww, (0.0, ym, zm), (0.040, seg_l, 0.032), (-am + math.pi * 0.5, 0, 0))
            ym_t, zm_t = math.cos(am) * (w_rad - 0.003), math.sin(am) * (w_rad - 0.003)
            add_box(bm_wi, (0.0, ym_t, zm_t), (0.044, seg_l * 1.02, 0.012), (-am + math.pi * 0.5, 0, 0))
        for k in range(8):
            add_box(bm_ww, (0.0, 0.0, 0.0), (0.024, w_rad * 1.82, 0.022), (math.pi * k / 4.0, 0, 0))
        add_cone(bm_ww, (0.0, 0.0, 0.0), 0.046, 0.046, 0.072, segments=8, rot=(0, math.pi * 0.5, 0))
        add_cone(bm_wg, (sx * 0.038, 0.0, 0.0), 0.032, 0.022, 0.028, segments=8, rot=(0, sx * math.pi * 0.5, 0))
        make_multi_mat_mesh(
            f"Unit_cannon_{wname}_Mesh",
            [(bm_ww, mats["WoodPole"]), (bm_wi, mats["DarkIron"]), (bm_wg, mats["ArmorGold"])],
            parent=wpiv,
        )

    barrel_piv = make_empty("Unit_cannon_CannonBarrel_Pivot", parent=carr_piv,
                            loc=(0.0, -0.05, 0.250), rot=(0.16, 0.0, 0.0))
    bm_bi, bm_bg = bmesh.new(), bmesh.new()
    barrel_secs = [
        poly_ring(Vector((0, +0.25, 0)), 0.036, 0.036, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, +0.20, 0)), 0.110, 0.110, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.02, 0)), 0.096, 0.096, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.28, 0)), 0.080, 0.080, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.33, 0)), 0.102, 0.102, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.36, 0)), 0.096, 0.096, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.36, 0)), 0.058, 0.058, 10, rot_x=math.pi * 0.5),
        poly_ring(Vector((0, -0.18, 0)), 0.052, 0.052, 10, rot_x=math.pi * 0.5),
    ]
    loft_sections(bm_bi, barrel_secs)
    bmesh.ops.create_icosphere(bm_bg, subdivisions=1, radius=0.042, matrix=Matrix.Translation((0, +0.275, 0)))
    for ry, rrad in ((+0.15, 0.115), (-0.04, 0.102), (-0.23, 0.088)):
        add_cone(bm_bg, (0, ry, 0), rrad, rrad, 0.024, segments=10, rot=(math.pi * 0.5, 0, 0))
    make_multi_mat_mesh("Unit_cannon_BarrelMesh", [(bm_bi, mats["DarkIron"]), (bm_bg, mats["ArmorGold"])], parent=barrel_piv)

    # Artillerist crewman on +X side of cannon
    leg_len = 0.42
    gunner_scale = 0.88
    gunner_piv = make_empty("Unit_cannon_BodyPivot", parent=root,
                            loc=(+0.215, +0.07, leg_len * gunner_scale), rot=(0, 0, 0.10))
    gunner_piv.scale = (gunner_scale, gunner_scale, gunner_scale)

    build_warrior_torso(gunner_piv, mats, scale_w=0.96)
    g_head = make_empty("Unit_cannon_HeadPivot", parent=gunner_piv, loc=(0, 0, 0.35))
    build_warrior_head(g_head, mats, helm_style="cannon")

    # Left hand (+X) holds linstock outward, right hand (-X) rests near cannon breech!
    g_arm_r = make_empty("Unit_cannon_ArmR_Pivot", parent=gunner_piv, loc=(-0.158, 0, 0.28), rot=(0.35, -0.18, 0))
    build_warrior_arm_and_weapon(g_arm_r, -1, "none", mats)

    g_arm_l = make_empty("Unit_cannon_ArmL_Pivot", parent=gunner_piv, loc=(+0.158, 0, 0.28))
    build_warrior_arm_and_weapon(g_arm_l, +1, "linstock", mats)

    g_leg_r = make_empty("Unit_cannon_LegR_Pivot", parent=gunner_piv, loc=(-0.066, 0, 0), rot=(0, +0.08, +0.12))
    build_warrior_leg(g_leg_r, -1, mats, leg_len=leg_len)

    g_leg_l = make_empty("Unit_cannon_LegL_Pivot", parent=gunner_piv, loc=(+0.066, 0, 0), rot=(0, -0.08, -0.12))
    build_warrior_leg(g_leg_l, +1, mats, leg_len=leg_len)

    banner_piv = make_empty("Unit_cannon_BannerPivot", parent=gunner_piv,
                            loc=(+0.035, 0.095, 0.18), rot=(0.0, 0.0, -0.18))
    build_sashimono_banner(banner_piv, mats, banner_scale=1.04)

    return root


def get_ancestors(obj: bpy.types.Object) -> list[bpy.types.Object]:
    res = []
    cur = obj.parent
    while cur is not None:
        res.append(cur)
        cur = cur.parent
    return res


def bake_unit_vertex_channels(unit_root: bpy.types.Object):
    mesh_objs = [o for o in bpy.data.objects if o.type == 'MESH' and (o == unit_root or unit_root in get_ancestors(o))]
    if not mesh_objs:
        return
    bpy.context.view_layer.update()

    all_verts, all_polys = [], []
    v_off = 0
    for obj in mesh_objs:
        if "BannerCloth" in obj.name:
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
        Vector((0.6, 0.0, 0.8)).normalized(),
        Vector((-0.6, 0.0, 0.8)).normalized(),
        Vector((0.0, 0.6, 0.8)).normalized(),
        Vector((0.0, -0.6, 0.8)).normalized(),
        Vector((0.7, -0.5, 0.5)).normalized(),
        Vector((-0.7, -0.5, 0.5)).normalized(),
        Vector((0.0, -0.9, 0.35)).normalized(),
    ]

    for obj in mesh_objs:
        is_cloth = "BannerCloth" in obj.name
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
                if ang > 0.14:
                    c = min(1.0, (ang - 0.14) / 1.1)
                    for v in e.verts:
                        vert_convex[v.index] = max(vert_convex[v.index], c)
                elif ang < -0.14:
                    c = min(1.0, (-ang - 0.14) / 1.0)
                    for v in e.verts:
                        vert_concave[v.index] = max(vert_concave[v.index], c)

        vert_ao = [1.0] * len(bm.verts)
        if bvh is not None and not is_cloth:
            for v in bm.verts:
                wco = mw @ v.co
                wnrm = (rot_m @ v.normal).normalized()
                if wnrm.length < 0.1:
                    wnrm = Vector((0, 0, 1))
                origin = wco + wnrm * 0.012
                hits = 0.0
                for hd in hemi_dirs:
                    rd = (wnrm * 0.65 + hd * 0.75).normalized()
                    if rd.dot(wnrm) < 0.05:
                        continue
                    loc, _, _, dist = bvh.ray_cast(origin, rd, 0.38)
                    if loc is not None:
                        hits += (1.0 - dist / 0.38)
                vert_ao[v.index] = max(0.24, 1.0 - (hits / len(hemi_dirs)) * 0.80)

        col_layer = bm.loops.layers.color.new("Col")
        for f in bm.faces:
            wz = (mw @ f.calc_center_median()).z
            v_grad = max(0.20, min(0.95, 0.36 + wz * 0.50))
            for lp in f.loops:
                vi = lp.vert.index
                if is_cloth:
                    lp[col_layer] = (1.0, 0.0, 0.62, 1.0)
                else:
                    ao_v = max(0.18, min(1.0, vert_ao[vi] * (1.0 - 0.32 * vert_concave[vi])))
                    cav_v = max(0.0, min(1.0, vert_convex[vi]))
                    lp[col_layer] = (ao_v, cav_v, v_grad, 1.0)

        bm.to_mesh(mesh)
        bm.free()
        for poly in mesh.polygons:
            poly.use_smooth = False


def render_roster_lineup_preview(unit_roots: list[bpy.types.Object]):
    spacing = 0.98
    start_x = -0.5 * spacing * (len(unit_roots) - 1)
    for idx, u in enumerate(unit_roots):
        u.location = (start_x + idx * spacing, 0.0, 0.0)
        # Rotate 3/4 view (+0.42 rad for Horse/Cannon so side profile of horse & cannon shows clearly!)
        u.rotation_euler = (0.0, 0.0, 0.48 if "horse" in u.name or "cannon" in u.name else 0.32)

    bm_fl = bmesh.new()
    add_box(bm_fl, (0.0, 0.0, -0.04), (8.4, 2.8, 0.08))
    mat_fl = make_mat("PreviewFloor", "#415666", roughness=0.92)
    make_multi_mat_mesh("PreviewPlinth", [(bm_fl, mat_fl)])

    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'CYCLES'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 680
    scene.render.filepath = PREVIEW_PNG

    world = bpy.data.worlds.new("RosterWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg is None:
        bg = world.node_tree.nodes.new('ShaderNodeBackground')
        wout = next((n for n in world.node_tree.nodes if n.type == 'OUTPUT_WORLD'), None) or world.node_tree.nodes.new('ShaderNodeOutputWorld')
        world.node_tree.links.new(bg.outputs[0], wout.inputs[0])
    bg.inputs[0].default_value = (0.055, 0.095, 0.125, 1.0)
    bg.inputs[1].default_value = 1.2

    sun_d = bpy.data.lights.new("SunKey", type='SUN')
    sun_d.energy = 3.8
    sun_d.color = (1.0, 0.91, 0.76)
    sun_o = bpy.data.objects.new("SunKey", sun_d)
    bpy.context.collection.objects.link(sun_o)
    sun_o.rotation_euler = Euler((math.radians(52), math.radians(-18), math.radians(32)))

    fill_d = bpy.data.lights.new("CoolFill", type='SUN')
    fill_d.energy = 1.35
    fill_d.color = (0.48, 0.72, 0.92)
    fill_o = bpy.data.objects.new("CoolFill", fill_d)
    bpy.context.collection.objects.link(fill_o)
    fill_o.rotation_euler = Euler((math.radians(118), math.radians(24), math.radians(-145)))

    cam_d = bpy.data.cameras.new("RosterCam")
    cam_d.lens = 90.0
    cam_o = bpy.data.objects.new("RosterCam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    cam_o.location = (0.0, -16.8, 3.65)
    direction = Vector((0.0, 0.0, 0.70)) - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_o

    bpy.ops.render.render(write_still=True)


def main():
    reset_scene()
    mats = create_unit_materials()

    u_general = assemble_foot_unit(
        "general", mats, helm_style="general", r_weapon="jian_sword", l_weapon="none",
        scale_all=1.05, scale_w=1.06, has_cape=True, heavy_pauldrons=True, banner_scale=1.06
    )
    u_advisor = assemble_foot_unit(
        "advisor", mats, helm_style="advisor", r_weapon="saber", l_weapon="saber",
        scale_all=0.98, scale_w=0.95, sash_trim=True, banner_scale=0.96
    )
    u_elephant = assemble_foot_unit(
        "elephant", mats, helm_style="elephant", r_weapon="guandao", l_weapon="oct_shield",
        scale_all=1.03, scale_w=1.12, heavy_pauldrons=True, banner_scale=1.02
    )
    u_chariot = assemble_foot_unit(
        "chariot", mats, helm_style="chariot", r_weapon="ji_halberd", l_weapon="tower_shield",
        scale_all=1.01, scale_w=1.08, heavy_pauldrons=True, banner_scale=1.02
    )
    u_horse = build_cavalry_unit(mats)
    u_cannon = build_cannon_unit(mats)
    u_soldier = assemble_foot_unit(
        "soldier", mats, helm_style="soldier", r_weapon="infantry_spear", l_weapon="none",
        scale_all=0.90, scale_w=0.92, banner_scale=0.92
    )

    unit_roots = [u_general, u_advisor, u_elephant, u_chariot, u_horse, u_cannon, u_soldier]

    for idx, u in enumerate(unit_roots):
        u.location = (idx * 5.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    for u in unit_roots:
        bake_unit_vertex_channels(u)
    for u in unit_roots:
        u.location = (0.0, 0.0, 0.0)
        u.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print("EXPORTED_UNITS_KIT_V2_GLB:", OUT_GLB, "SIZE_BYTES:", os.path.getsize(OUT_GLB))

    render_roster_lineup_preview(unit_roots)
    print("RENDERED_UNITS_ROSTER_V2_PREVIEW:", PREVIEW_PNG)


if __name__ == "__main__":
    main()
