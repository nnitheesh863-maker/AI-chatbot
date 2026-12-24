"""
JARVIS AI - Blender 3D Neural Arc Core Generator
================================================
Run this script inside Blender (3.6+ or 4.x) to generate the high-detail
JARVIS holographic core model, PBR materials, glowing emissive shaders,
orbital animations, and export both a `.blend` project and a WebGL-ready `.glb`.

Usage (headless):
    blender --background --python blender/generate_jarvis_core.py

Outputs:
    blender/jarvis_core.blend
    frontend/assets/jarvis_core.glb
"""

import math
import os
import sys

try:
    import bpy
    import bmesh
    from mathutils import Euler, Vector
except ImportError:
    print("ERROR: This script must be run inside Blender's Python environment.")
    print("Run: blender --background --python blender/generate_jarvis_core.py")
    sys.exit(1)


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
BLEND_OUT = os.path.join(SCRIPT_DIR, "jarvis_core.blend")
GLB_OUT = os.path.join(PROJECT_ROOT, "frontend", "assets", "jarvis_core.glb")


def clear_scene():
    """Remove all default objects, meshes, and materials."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_pbr_material(name, base_color, metallic=0.8, roughness=0.25, emission_color=(0, 0, 0, 1), emission_strength=0.0):
    """Create a glTF-friendly Principled BSDF material."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")

    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emission_color
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_beveled_ring(name, major_radius, minor_radius, major_segments, minor_segments, mat, tilt=(0, 0, 0)):
    """Create a precision beveled gimbal ring."""
    bpy.ops.mesh.primitive_torus_add(
        align="WORLD",
        location=(0, 0, 0),
        rotation=tilt,
        major_segments=major_segments,
        minor_segments=minor_segments,
        major_radius=major_radius,
        minor_radius=minor_radius,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def build_jarvis_core():
    """Construct all geometric layers of the JARVIS Neural Arc Core."""
    clear_scene()

    # Palette & PBR Materials
    mat_plasma = create_pbr_material(
        "Mat_PlasmaCore",
        base_color=(0.14, 0.85, 1.0, 1.0),
        metallic=0.1,
        roughness=0.12,
        emission_color=(0.18, 0.88, 1.0, 1.0),
        emission_strength=6.0,
    )
    mat_lattice = create_pbr_material(
        "Mat_EnergyLattice",
        base_color=(0.48, 0.56, 1.0, 1.0),
        metallic=0.85,
        roughness=0.18,
        emission_color=(0.35, 0.52, 1.0, 1.0),
        emission_strength=2.5,
    )
    mat_titanium = create_pbr_material(
        "Mat_DarkTitanium",
        base_color=(0.12, 0.17, 0.27, 1.0),
        metallic=0.95,
        roughness=0.28,
        emission_color=(0.04, 0.22, 0.42, 1.0),
        emission_strength=0.35,
    )
    mat_cyan_rim = create_pbr_material(
        "Mat_CyanRim",
        base_color=(0.08, 0.72, 0.96, 1.0),
        metallic=0.75,
        roughness=0.2,
        emission_color=(0.14, 0.82, 0.98, 1.0),
        emission_strength=3.5,
    )
    mat_violet_node = create_pbr_material(
        "Mat_VioletNode",
        base_color=(0.62, 0.45, 1.0, 1.0),
        metallic=0.4,
        roughness=0.15,
        emission_color=(0.55, 0.36, 1.0, 1.0),
        emission_strength=4.5,
    )

    # 1. Inner Geodesic Plasma Core
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.48, location=(0, 0, 0))
    core = bpy.context.active_object
    core.name = "inner_plasma_core"
    core.data.materials.append(mat_plasma)
    bpy.ops.object.shade_smooth()

    # 2. Wireframe Energy Lattice Cage
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.70, location=(0, 0, 0))
    lattice = bpy.context.active_object
    lattice.name = "energy_lattice"
    wire_mod = lattice.modifiers.new(name="Wireframe", type="WIREFRAME")
    wire_mod.thickness = 0.022
    wire_mod.use_even_offset = True
    bpy.ops.object.modifier_apply(modifier=wire_mod.name)
    lattice.data.materials.append(mat_lattice)

    # 3. Primary Gimbal Ring
    ring_primary = create_beveled_ring(
        "gyro_ring_primary",
        major_radius=1.08,
        minor_radius=0.055,
        major_segments=64,
        minor_segments=12,
        mat=mat_titanium,
        tilt=(math.radians(24), math.radians(12), 0),
    )

    # 4. Secondary Counter-Rotating Ring
    ring_secondary = create_beveled_ring(
        "gyro_ring_secondary",
        major_radius=1.32,
        minor_radius=0.032,
        major_segments=64,
        minor_segments=10,
        mat=mat_cyan_rim,
        tilt=(math.radians(-42), math.radians(32), 0),
    )

    # 5. Outer Segmented Arc Ring
    ring_outer = create_beveled_ring(
        "gyro_ring_outer",
        major_radius=1.58,
        minor_radius=0.048,
        major_segments=72,
        minor_segments=8,
        mat=mat_titanium,
        tilt=(math.radians(8), math.radians(-18), 0),
    )

    # 6. 12 Radial Arc Capacitor Blades
    blades = []
    for i in range(12):
        angle = (2.0 * math.pi * i) / 12.0
        radius = 1.58
        x = math.cos(angle) * radius
        y = math.sin(angle) * radius
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, y, 0))
        blade = bpy.context.active_object
        blade.name = f"capacitor_blade_{i:02d}"
        blade.scale = (0.14, 0.055, 0.16)
        blade.rotation_euler = (0, 0, angle)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        bevel = blade.modifiers.new(name="Bevel", type="BEVEL")
        bevel.width = 0.015
        bevel.segments = 2
        bpy.ops.object.modifier_apply(modifier=bevel.name)
        blade.data.materials.append(mat_cyan_rim if i % 2 == 0 else mat_titanium)
        blades.append(blade)

    # Join blades under a single mesh for clean WebGL draw calls
    bpy.ops.object.select_all(action="DESELECT")
    for blade in blades:
        blade.select_set(True)
    bpy.context.view_layer.objects.active = blades[0]
    bpy.ops.object.join()
    blade_group = bpy.context.active_object
    blade_group.name = "capacitor_blades"
    blade_group.rotation_euler = ring_outer.rotation_euler

    # 7. Floating Neural Satellite Nodes
    satellites = []
    for i in range(8):
        angle = (2.0 * math.pi * i) / 8.0
        elev = math.sin(angle * 2.0) * 0.78
        dist = 1.92
        x = math.cos(angle) * math.sqrt(max(0.1, dist * dist - elev * elev))
        y = math.sin(angle) * math.sqrt(max(0.1, dist * dist - elev * elev))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.075, location=(x, y, elev))
        sat = bpy.context.active_object
        sat.name = f"satellite_node_{i:02d}"
        sat.data.materials.append(mat_violet_node if i % 2 == 0 else mat_cyan_rim)
        satellites.append(sat)

    bpy.ops.object.select_all(action="DESELECT")
    for sat in satellites:
        sat.select_set(True)
    bpy.context.view_layer.objects.active = satellites[0]
    bpy.ops.object.join()
    sat_group = bpy.context.active_object
    sat_group.name = "satellite_nodes"

    # Keyframe idle spin animations (1..240 frames @ 60fps = 4s seamless loop)
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 240
    scene.render.fps = 60

    def keyframe_spin(obj, axis_turns):
        obj.rotation_mode = "XYZ"
        base = tuple(obj.rotation_euler)
        obj.keyframe_insert(data_path="rotation_euler", frame=1)
        obj.rotation_euler = (
            base[0] + axis_turns[0] * 2.0 * math.pi,
            base[1] + axis_turns[1] * 2.0 * math.pi,
            base[2] + axis_turns[2] * 2.0 * math.pi,
        )
        obj.keyframe_insert(data_path="rotation_euler", frame=240)
        if obj.animation_data and obj.animation_data.action:
            for fc in obj.animation_data.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"

    keyframe_spin(core, (0, 0, 1))
    keyframe_spin(lattice, (1, -1, 0))
    keyframe_spin(ring_primary, (1, 0, 1))
    keyframe_spin(ring_secondary, (-1, 1, 0))
    keyframe_spin(ring_outer, (0, 0, 1))
    keyframe_spin(blade_group, (0, 0, 1))
    keyframe_spin(sat_group, (0, 1, -1))

    # Add cinematic lighting and camera for preview renders inside Blender
    bpy.ops.object.light_add(type="AREA", location=(4.0, -4.0, 3.5))
    key_light = bpy.context.active_object
    key_light.data.energy = 180
    key_light.data.color = (0.35, 0.85, 1.0)

    bpy.ops.object.light_add(type="AREA", location=(-4.0, 3.0, -2.5))
    rim_light = bpy.context.active_object
    rim_light.data.energy = 140
    rim_light.data.color = (0.58, 0.36, 1.0)

    bpy.ops.object.camera_add(location=(0, -5.2, 0.8), rotation=(math.radians(82), 0, 0))
    scene.camera = bpy.context.active_object

    # Ensure output directory exists
    os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)

    # Save Blender source project
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print(f"Saved Blender project: {BLEND_OUT}")

    # Export WebGL-ready glTF 2.0 binary (.glb)
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_lights=False,
        export_cameras=False,
        export_animations=True,
    )
    print(f"Exported glTF 2.0 model: {GLB_OUT}")


if __name__ == "__main__":
    build_jarvis_core()
