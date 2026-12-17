#!/usr/bin/env python3
"""Footprints from the REAL simplex scene code, without Blender.

Runs home_simplex.py (which exec's rooms2.py) under stub bpy / mathutils / bpy_extras / kit2 modules with --dry. The stub
box(), cyl(), lathe(), torus(), sphere() record footprints; every other kit2 call is a no-op. Asset placements (place() ->
import_gltf, gltf()) are NOT loaded: they are approximated from their fit/tag (flagged approx=True) and are the only hand-made
geometry left. Pure python, no GPU, no files written except the JSON given on the command line.

  python3 simplex_scene_dump.py SCENE_DIR SHELL_JSON OUT_JSON
"""
import builtins, importlib, json, math, os, re, runpy, sys, types
from collections import defaultdict
from unittest.mock import MagicMock

SCENE, SHELL, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
BOXES, CYLS, APPROX = [], [], []


class Node:
    def __init__(self):
        self.type = "BSDF_PRINCIPLED"
        self.inputs = defaultdict(lambda: types.SimpleNamespace(default_value=0.0))
        self.outputs = {}


class Mat:
    def __init__(self):
        self.node_tree = types.SimpleNamespace(nodes=[Node()], links=MagicMock(), nodes_new=None)


def _poly_rect(x0, y0, x1, y1, rot=0.0, pivot=None):
    x0, x1 = min(x0, x1), max(x0, x1); y0, y1 = min(y0, y1), max(y0, y1)
    pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    if rot:
        cx, cy = pivot or ((x0 + x1) / 2, (y0 + y1) / 2); c, s = math.cos(rot), math.sin(rot)
        pts = [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in pts]
    return pts


def _box(name, mat, x0, y0, z0, x1, y1, z1, bevel=0.004, seg=3, rot=0.0, pivot=None, sub=0, coll=None, **k):
    BOXES.append(dict(name=name, poly=_poly_rect(x0, y0, x1, y1, rot, pivot), z0=min(z0, z1), z1=max(z0, z1), rot_deg=round(math.degrees(rot), 3)))
    return MagicMock()


def _circle(name, cx, cy, r, z0, z1, approx=False):
    pts = [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in [i * math.pi / 8 for i in range(16)]]
    BOXES.append(dict(name=name, poly=pts, z0=min(z0, z1), z1=max(z0, z1), rot_deg=0.0, approx=approx))


def _cyl(name, mat, x, y, z0, z1, r, bevel=0.0, r_top=None, coll=None, **k):
    _circle(name, x, y, r, z0, z1)
    return MagicMock()


def _lathe(name, mat, x, y, profile, **k):
    r = max((p[0] for p in profile), default=0.05) if profile and isinstance(profile[0], (list, tuple)) else 0.05
    z = [p[1] for p in profile] if profile else [0, 0.1]
    _circle(name, x, y, max(r, 0.03), min(z), max(z))
    return MagicMock()


def _torus(name, mat, x, y, z, R, r, **k):
    _circle(name, x, y, R + r, z, z + 2 * r)
    return MagicMock()


def _sphere(name, mat, x, y, z, r, **k):
    _circle(name, x, y, r, z - r, z + r)
    return MagicMock()


def _import_gltf(path, x, y, rot, z, fit, scale, _n, tag, head):
    """Approximate footprint of a loaded asset (the asset itself is not read)."""
    t = (tag or path).lower(); L = W = 0.6
    if "bed" in t: L, W = 2.1, 1.6
    elif "ns" in t or "nightstand" in path: L = W = 0.5
    elif "sofa" in t or "sofa" in path:
        L = fit[1] if fit and fit[0] == "x" else 2.2; W = 0.95
    elif "chair" in t or "armchair" in t or "lounge" in t: L = W = 0.8 if "lounge" in t or "armchair" in t else 0.6
    elif "coffee" in t or "table" in t: L, W = 1.2, 0.6
    elif "side" in t: L = W = 0.45
    _circle_or_rect = _poly_rect(x - L / 2, y - W / 2, x + L / 2, y + W / 2, rot, (x, y))
    BOXES.append(dict(name=f"asset:{t}", poly=_circle_or_rect, z0=z, z1=z + 0.8, rot_deg=round(math.degrees(rot), 2), approx=True))
    APPROX.append(dict(tag=t, x=x, y=y, L=L, W=W))
    return MagicMock(), (L, W, 0.8), []


def _gltf(name, x, y, rot=0.0, z=0.0, pick=None, **k):
    _circle(f"asset:{name}", x, y, 0.25, z, z + 1.0, approx=True); APPROX.append(dict(tag=name, x=x, y=y, L=0.5, W=0.5))
    return MagicMock()


def install():
    sys.modules["bpy"] = MagicMock(); sys.modules["bmesh"] = MagicMock()
    sys.modules["mathutils"] = MagicMock(); sys.modules["bpy_extras"] = MagicMock()
    sys.modules["bpy_extras.object_utils"] = MagicMock()
    k2 = types.ModuleType("kit2")
    k2.load_shell = lambda home: json.load(open(SHELL))
    k2.P2 = k2.P6 = k2.P7 = "/nonexistent-asset-root"
    k2.ROOT = "/Users/yashdarji/finley-re"
    k2.box, k2.cyl, k2.lathe, k2.torus, k2.sphere, k2.gltf = _box, _cyl, _lathe, _torus, _sphere, _gltf
    k2.import_gltf = _import_gltf
    def mat(*a, **k):
        return Mat()
    kitm = types.ModuleType("kit")
    kitm.P2 = "/nonexistent-asset-root"
    kitm.material = lambda *a, **k: (Mat(), MagicMock(), Node())
    kitm.coords = lambda *a, **k: MagicMock(); kitm.ramp = lambda *a, **k: MagicMock()
    k2.kit = kitm; sys.modules["kit"] = kitm
    for nm in ("mat_arm", "mat_marble", "mat_image", "mat_flat", "mat_fabric", "mat_glass2", "mat_sheer2", "mat_emit"):
        setattr(k2, nm, mat)
    k2.config_hash = lambda *a: "hash"
    src = open(os.path.join(SCENE, "home_simplex.py")).read() + open(os.path.join(SCENE, "rooms2.py")).read()
    called = set(re.findall(r"(?<![\w.])([a-z_][a-z0-9_]*)\(", src))
    for nm in called:
        if not hasattr(k2, nm) and not hasattr(builtins, nm):
            setattr(k2, nm, lambda *a, **k: MagicMock())
    sys.modules["kit2"] = k2
    importlib.reload = lambda m: m          # home_simplex reloads kit2; keep the stub


def main():
    install()
    sys.path.insert(0, SCENE)
    sys.argv = [os.path.join(SCENE, "home_simplex.py"), "--", "--dry"]
    try:
        runpy.run_path(os.path.join(SCENE, "home_simplex.py"), run_name="__main__")
        status = "no-exit"
    except SystemExit:
        status = "dry-exit"
    json.dump(dict(scene=SCENE, shell=SHELL, status=status, boxes=BOXES, approx=APPROX), open(OUT, "w"))
    print("boxes", len(BOXES), "approx assets", len(APPROX), status)


if __name__ == "__main__":
    main()
