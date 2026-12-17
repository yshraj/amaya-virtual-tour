"""AMAYA interiors v2 kit (2026-11-27). Extends the phase-6 concept kit (visual-test/phase6/interior_concept/kit.py, untouched).

Adds: shell JSON loading, arbitrary glTF import with metric fitting and recolouring (Poly Haven p6, Sketchfab p7),
ARM-packed PBR materials (veneers, plaster, tiles), irregular sheers, panorama camera with one shared heading,
resumable render helper. Nothing here downloads anything; assets come from visual-test/assets (logged in docs/amaya-interior-v2/assets).
"""
import bpy, bmesh, math, os, sys, json, random, time, hashlib
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "visual-test", "phase6", "interior_concept"))
import kit
from kit import *          # noqa: F401,F403  (box, cyl, lathe, torus, sphere, mat_*, curtain, spot, point, area_light, world, render_setup, ...)

P6 = os.path.join(ROOT, "visual-test", "assets", "p6")
P7 = os.path.join(ROOT, "visual-test", "assets", "p7_sketchfab", "zips")
SHELL_DIR = os.path.join(ROOT, "docs", "amaya-interior-v2", "shell")


def load_shell(home):
    return json.load(open(os.path.join(SHELL_DIR, f"{home}.json")))


# ------------------------------------------------------------------ materials
def mat_arm(name, folder, scale_m=1.0, tint=(1, 1, 1), tint_mix=0.0, nstr=0.6, rough_mul=1.0, rotate=0.0, metal=False, blend=0.25):
    """Poly Haven set with packed ARM (ao, rough, metal): <folder>_diff_2k.jpg, _arm_2k.jpg, _nor_gl_2k.jpg, box-projected at physical size.
    tint_mix 0 = photo colours, 1 = flat tint (relief and roughness stay). rotate turns the grain about Z (radians).
    blend = box-projection blend width (default 0.25, the value every approved scene uses; WP-S1 F-A test variable for thin members)."""
    m, nt, b = kit.material(name)
    d = os.path.join(P6, folder)
    files = os.listdir(d)
    pick = lambda key: next((os.path.join(d, f) for f in files if key in f and f.endswith(".jpg")), None)
    v = kit.coords(nt, (1 / scale_m,) * 3)
    if rotate:
        # float = turn about Z; tuple = full Euler. Vertical grain on +-x faces: rotate=(pi/2,0,0); on +-y faces: (0,pi/2,0)  (box projection uses the unrotated normal)
        rot3 = (0, 0, rotate) if not isinstance(rotate, (tuple, list)) else tuple(rotate)
        mp = nt.nodes.new("ShaderNodeMapping"); mp.vector_type = "POINT"; mp.inputs["Rotation"].default_value = rot3
        nt.links.new(v, mp.inputs["Vector"]); v = mp.outputs["Vector"]

    def img(path, data):
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(path, check_existing=True)
        t.image.colorspace_settings.name = "Non-Color" if data else "sRGB"; t.projection = "BOX"; t.projection_blend = blend
        nt.links.new(v, t.inputs["Vector"]); return t
    dif, arm, nor = pick("_diff_"), pick("_arm_"), pick("_nor_gl_")
    if dif:
        col = img(dif, False).outputs["Color"]
        if tint_mix > 0: col = kit.mix_rgb(nt, tint_mix, col, tuple(tint[:3]))
        elif tint != (1, 1, 1): col = kit.mix_rgb(nt, 1.0, col, tuple(tint[:3]), "MULTIPLY")
        nt.links.new(col, b.inputs["Base Color"])
    if arm:
        sp = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(img(arm, True).outputs["Color"], sp.inputs["Color"])
        rr = kit.math_n(nt, "MULTIPLY", sp.outputs["Green"], rough_mul); nt.links.new(rr, b.inputs["Roughness"])
        if metal: nt.links.new(sp.outputs["Blue"], b.inputs["Metallic"])
    if nor:
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = nstr
        nt.links.new(img(nor, True).outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m


# ------------------------------------------------------------------ glTF import (any path), metric fit, recolour
def import_gltf(path, x, y, rot=0.0, z=0.0, fit=None, scale=None, coll=None, tag=None, head=None):
    """Import a glTF. fit=("x"|"y"|"z", metres) scales uniformly to that bounding-box extent; scale=k multiplies; returns (root, size_m, objs).
    The model is placed with its bounding-box centre at (x, y) and its lowest point at z (so every asset stands on the floor)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    # parent everything under one empty so scale/rotation are clean
    root = bpy.data.objects.new((tag or os.path.basename(os.path.dirname(path))) + "_root", None)
    kit.link(root, coll)
    for o in new:
        if o.parent is None and o is not root: o.parent = root
    bpy.context.view_layer.update()

    def bounds():
        pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
        return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
                Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))
    mn, mx = bounds(); size = mx - mn
    s = 1.0
    if fit: ax, metres = fit; s = metres / {"x": size.x, "y": size.y, "z": size.z, "max": max(size.x, size.y)}[ax]
    if scale: s *= scale
    root.scale = (s, s, s); bpy.context.view_layer.update()
    mn, mx = bounds(); c = (mn + mx) / 2
    if head is not None:
        # turn the model about Z so that its tallest part (a bed's headboard) lies in direction `head` (hx, hy) from the centre
        zs = (mx.z - mn.z) * 0.62 + mn.z; sx = sy = n = 0.0
        for o in new:
            if o.type != "MESH": continue
            mw = o.matrix_world
            for v in o.data.vertices:
                p = mw @ v.co
                if p.z > zs: sx += p.x; sy += p.y; n += 1
        if n:
            cur = math.atan2(sy / n - c.y, sx / n - c.x); want = math.atan2(head[1], head[0]); rot = rot + (want - cur)
            print("V2_HEAD", tag, "cur_deg", round(math.degrees(cur), 1), "n", int(n), flush=True)
    root.rotation_euler = (0, 0, rot); bpy.context.view_layer.update()
    mn, mx = bounds(); c = (mn + mx) / 2
    root.location += Vector((x - c.x, y - c.y, z - mn.z))
    bpy.context.view_layer.update()
    for o in new:
        for cc in o.users_collection:
            if coll and cc != coll: cc.objects.unlink(o)
        if coll and o.name not in coll.objects: coll.objects.link(o)
    mn, mx = bounds()
    print("V2_GLTF", tag or os.path.basename(path), "size_m", [round(v, 2) for v in (mx - mn)], flush=True)
    return root, mx - mn, new


def tint_materials(objs, tint, mix=1.0, rough=None, only=None):
    """Multiply (mix=1) or blend the base colour of imported materials towards `tint`. only = substring filter on material names."""
    seen = set()
    for o in objs:
        if o.type != "MESH": continue
        for slot in o.material_slots:
            m = slot.material
            if not m or m.name in seen or not m.use_nodes: continue
            if only and not any(k in m.name.lower() for k in only): continue
            seen.add(m.name); nt = m.node_tree
            b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not b: continue
            inp = b.inputs["Base Color"]
            if inp.is_linked:
                src = inp.links[0].from_socket; nt.links.remove(inp.links[0])
                mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
                mx.inputs["Factor"].default_value = mix
                nt.links.new(src, mx.inputs["A"]); mx.inputs["B"].default_value = (*tint[:3], 1); nt.links.new(mx.outputs["Result"], inp)
            else:
                c = inp.default_value; inp.default_value = tuple(c[i] * (1 - mix) + c[i] * tint[i] * mix for i in range(3)) + (1,)
            if rough is not None: b.inputs["Roughness"].default_value = rough
    return seen


def retarget_material(objs, material_name_contains, new_mat):
    n = 0
    for o in objs:
        if o.type != "MESH": continue
        for i, slot in enumerate(o.material_slots):
            if slot.material and any(k in slot.material.name.lower() for k in material_name_contains):
                o.material_slots[i].material = new_mat; n += 1
    return n


def list_materials(objs):
    return sorted({s.material.name for o in objs if o.type == "MESH" for s in o.material_slots if s.material})


# ------------------------------------------------------------------ sheers with irregular folds
def curtain2(name, mat, p0, p1, z0, z1, wave=0.11, amp=0.035, seed=1, gather=0.0, coll=None):
    """Sheer: fold spacing and depth vary along the track (no regular blind look); hem sways a little; optional gather (0..1) crowds the folds."""
    rnd = random.Random(seed)
    (ax, ay), (bx, by) = p0, p1; L = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / L, (by - ay) / L; nx, ny = -uy, ux
    n = max(16, int(L / 0.01)); rows = 10
    ph = [rnd.uniform(0, 6.28) for _ in range(4)]
    me = bpy.data.meshes.new(name); bm = bmesh.new(); grid = []
    s_phase = 0.0
    for i in range(n + 1):
        t = i / n; s = t * L
        local_wave = wave * (1.0 + 0.45 * math.sin(s * 1.7 + ph[0]) + 0.2 * math.sin(s * 4.1 + ph[1]))
        s_phase += (2 * math.pi * (L / n)) / max(0.03, local_wave)
        depth = amp * (1.0 + 0.5 * math.sin(s * 2.3 + ph[2]) + 0.25 * math.sin(s * 5.9 + ph[3]))
        col = []
        for k in range(rows + 1):
            f = k / rows; z = z0 + (z1 - z0) * f
            a = depth * (1.0 + 0.35 * (1 - f))
            sway = 0.012 * (1 - f) ** 2 * math.sin(s * 3.3 + ph[1])
            d = a * math.sin(s_phase + 0.35 * math.sin(f * 4 + ph[0])) + sway
            hem = 0.01 * math.sin(s * 9.0 + ph[2]) * (1 - f) ** 3
            col.append(bm.verts.new((ax + ux * s + nx * d, ay + uy * s + ny * d, z + hem)))
        grid.append(col)
    for i in range(n):
        for k in range(rows):
            bm.faces.new((grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1]))
    bm.to_mesh(me); bm.free()
    return kit.finish(kit.link(bpy.data.objects.new(name, me), coll), mat, smooth=True)


def mat_sheer2(name="sheer2", color=(0.95, 0.93, 0.88), opacity=0.52):
    """Voile: translucent with a fine slub/weave noise so the see-through varies, denser where folds turn away."""
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tl = nt.nodes.new("ShaderNodeBsdfTranslucent"); tl.inputs["Color"].default_value = (*color, 1)
    df = nt.nodes.new("ShaderNodeBsdfDiffuse"); df.inputs["Color"].default_value = (*color, 1)
    tp = nt.nodes.new("ShaderNodeBsdfTransparent")
    a = nt.nodes.new("ShaderNodeMixShader"); a.inputs[0].default_value = 0.35; nt.links.new(tl.outputs[0], a.inputs[1]); nt.links.new(df.outputs[0], a.inputs[2])
    lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.4
    tc = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 90.0; nz.inputs["Detail"].default_value = 4
    nz.noise_dimensions = "3D"; nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    slub = kit.math_n(nt, "MULTIPLY_ADD", nz.outputs["Fac"], 0.22, -0.11)
    base = kit.math_n(nt, "MULTIPLY_ADD", lw.outputs["Facing"], -0.35, 1 - opacity)
    op = kit.math_n(nt, "ADD", base, slub)
    c = nt.nodes.new("ShaderNodeMixShader"); nt.links.new(op, c.inputs[0]); nt.links.new(a.outputs[0], c.inputs[1]); nt.links.new(tp.outputs[0], c.inputs[2])
    nt.links.new(c.outputs[0], out.inputs["Surface"])
    return m


# ------------------------------------------------------------------ panorama camera, shared heading
def pano_camera(name, x, y, z=1.5):
    """Equirectangular camera. Image centre faces +x (east) for EVERY node: one shared world heading. lon increases to the right (towards -y... see docs)."""
    cd = bpy.data.cameras.new(name); cd.type = "PANO"
    try: cd.panorama_type = "EQUIRECTANGULAR"
    except (AttributeError, TypeError): cd.cycles.panorama_type = "EQUIRECTANGULAR"
    cd.clip_start = 0.05
    for a, v in (("latitude_min", -math.pi / 2), ("latitude_max", math.pi / 2), ("longitude_min", -math.pi), ("longitude_max", math.pi)):
        try: setattr(cd, a, v)
        except Exception:
            try: setattr(cd.cycles, a, v)
            except Exception: pass
    co = kit.link(bpy.data.objects.new(name, cd)); co.location = (x, y, z)
    co.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
    return co


def config_hash(*parts):
    h = hashlib.sha1()
    for p in parts: h.update(str(p).encode())
    return h.hexdigest()[:10]


def mean_lum(mat):
    """Average luminance of the image feeding Base Color (0..1), or None. Used to leave dark parts (feet, metal) alone when recolouring."""
    if not mat.use_nodes: return None
    b = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not b or not b.inputs["Base Color"].is_linked: return None
    n = b.inputs["Base Color"].links[0].from_node
    img = getattr(n, "image", None)
    if img is None or not img.size[0]: return None
    px = img.pixels[:]
    step = max(1, len(px) // (4 * 4000)) * 4
    s = [0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] for i in range(0, len(px) - 3, step)]
    return sum(s) / len(s)


def recolor(objs, dark, light, min_lum=0.0, gain=1.0, rough=None):
    """Replace an imported material's colour with a luminance-driven ramp dark->light: keeps the weave/grain detail but sets the hue.
    Materials whose mean image luminance is below min_lum (feet, metal) are left alone."""
    seen = {}
    for o in objs:
        if o.type != "MESH": continue
        for slot in o.material_slots:
            m = slot.material
            if not m or m.name in seen or not m.use_nodes: continue
            lum = mean_lum(m); seen[m.name] = lum
            if lum is None or lum < min_lum: continue
            nt = m.node_tree; b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"); inp = b.inputs["Base Color"]
            src = inp.links[0].from_socket; nt.links.remove(inp.links[0])
            bw = nt.nodes.new("ShaderNodeRGBToBW"); nt.links.new(src, bw.inputs["Color"])
            g = nt.nodes.new("ShaderNodeMath"); g.operation = "MULTIPLY"; g.inputs[1].default_value = gain; nt.links.new(bw.outputs["Val"], g.inputs[0])
            cr = nt.nodes.new("ShaderNodeValToRGB"); cr.color_ramp.elements[0].color = (*dark, 1); cr.color_ramp.elements[1].color = (*light, 1)
            nt.links.new(g.outputs["Value"], cr.inputs["Fac"]); nt.links.new(cr.outputs["Color"], inp)
            if rough is not None: b.inputs["Roughness"].default_value = rough
    return seen


def _devices():
    """AMAYA_DEVICES=gpu (default; measured 14% faster than hybrid and leaves the CPU free) -> Metal GPU only; cpu -> CPU only; hybrid = every device. Prints what Cycles will use."""
    mode = os.environ.get("AMAYA_DEVICES", "gpu").lower()
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"; prefs.get_devices()
    except Exception as e:
        print("V2_DEVICE metal-unavailable", e, flush=True); bpy.context.scene.cycles.device = "CPU"; return
    for dv in prefs.devices:
        dv.use = (mode == "hybrid") or (mode == "gpu" and dv.type != "CPU") or (mode == "cpu" and dv.type == "CPU")
    bpy.context.scene.cycles.device = "CPU" if mode == "cpu" else "GPU"
    print("V2_DEVICE", mode, [(dv.name, dv.type, dv.use) for dv in prefs.devices], flush=True)


_kit_render_setup = kit.render_setup


def render_setup(*a, **k):
    _kit_render_setup(*a, **k); _devices()
    r = bpy.context.scene.render
    r.image_settings.color_depth = "8"; r.image_settings.color_mode = "RGB"; r.dither_intensity = 1.0     # 8-bit master, dithered by Blender (see tools/make_tiles.py)


def mat_glass2(name="glass2", tint=(0.96, 0.97, 0.97), reflect=0.55):
    """Window glass: transparent + Fresnel reflection scaled down (archviz convention: keeps the view clean, still reads as glass)."""
    m = kit.mat_glass(name, tint)
    nt = m.node_tree
    mx = next(n for n in nt.nodes if n.type == "MIX_SHADER"); lk = mx.inputs[0].links[0]
    k = kit.math_n(nt, "MULTIPLY", lk.from_socket, reflect); nt.links.new(k, mx.inputs[0])
    return m


def world_multi(sun_elev, sun_az, sky_strength, envs, env_strength=1.0, sun_energy=4.0):
    """World with one N4 window panorama per side, chosen by direction (east +x, south -y, west -x, north +y), each rotated so its image centre
    faces its own side (derived rotations: east 0, south 90, west 180, north 270 - tools/env_heading_test.py). Camera, glossy and transmission rays see the
    panoramas; diffuse light comes from the sky model as before.  envs = {"E": path, "S": path, "W": path, "N": path} (any subset)."""
    so = kit.world(sun_elev, sun_az, sky_strength, env=None, sun_energy=sun_energy)
    w = bpy.context.scene.world; nt = w.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_WORLD")
    base = out.inputs["Surface"].links[0].from_node
    tc = next(n for n in nt.nodes if n.type == "TEX_COORD")
    sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Generated"], sp.inputs[0])
    AX = {"E": ("X", 0.0, 1.0), "W": ("X", 180.0, -1.0), "N": ("Y", 270.0, 1.0), "S": ("Y", 90.0, -1.0)}
    acc_w = None; col = None
    for side, path in envs.items():
        axis, rot, sign = AX[side]
        mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Rotation"].default_value = (0, 0, math.radians(rot)); nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        et = nt.nodes.new("ShaderNodeTexEnvironment"); et.image = bpy.data.images.load(path, check_existing=True); nt.links.new(mp.outputs["Vector"], et.inputs["Vector"])
        d = kit.math_n(nt, "MULTIPLY", sp.outputs[axis], sign)
        wgt = kit.math_n(nt, "SUBTRACT", d, 0.3); wgt = kit.math_n(nt, "MULTIPLY", wgt, 2.0)
        wgt = kit.math_n(nt, "MAXIMUM", wgt, 0.0); wgt = kit.math_n(nt, "MINIMUM", wgt, 1.0)
        if col is None:
            col, acc_w = et.outputs["Color"], wgt
        else:
            tot = kit.math_n(nt, "ADD", acc_w, wgt); tot_e = kit.math_n(nt, "ADD", tot, 1e-5); t = kit.math_n(nt, "DIVIDE", wgt, tot_e)
            mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; nt.links.new(t, mx.inputs["Factor"]); nt.links.new(col, mx.inputs["A"]); nt.links.new(et.outputs["Color"], mx.inputs["B"])
            col, acc_w = mx.outputs["Result"], tot
    be = nt.nodes.new("ShaderNodeBackground"); be.inputs["Strength"].default_value = env_strength; nt.links.new(col, be.inputs["Color"])
    lp = nt.nodes.new("ShaderNodeLightPath"); mxs = nt.nodes.new("ShaderNodeMixShader")
    cg = kit.math_n(nt, "MAXIMUM", lp.outputs["Is Camera Ray"], lp.outputs["Is Glossy Ray"]); cg = kit.math_n(nt, "MAXIMUM", cg, lp.outputs["Is Transmission Ray"])
    nt.links.new(cg, mxs.inputs[0]); nt.links.new(base.outputs[0], mxs.inputs[1]); nt.links.new(be.outputs[0], mxs.inputs[2])
    nt.links.new(mxs.outputs[0], out.inputs["Surface"])
    return so
