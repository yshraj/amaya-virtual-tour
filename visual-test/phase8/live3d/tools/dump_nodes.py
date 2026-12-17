import bpy, sys
want = sys.argv[sys.argv.index("--") + 1].split(",")
for m in bpy.data.materials:
    if m.name not in want or not m.use_nodes: continue
    print("=== ", m.name)
    for n in m.node_tree.nodes:
        extra = ""
        if n.type in ("MIX", "MIX_RGB"):
            extra = f" blend={getattr(n,'blend_type',None)} dt={getattr(n,'data_type',None)}"
        ins = []
        for i in n.inputs:
            if i.is_linked: ins.append(f"{i.name}<-{i.links[0].from_node.name}")
            elif hasattr(i, "default_value") and n.type in ("MIX", "MIX_RGB", "RGB", "VALTORGB", "BSDF_PRINCIPLED", "TEX_IMAGE", "MAP_RANGE", "MAPPING") and i.name in ("Factor", "A", "B", "Color1", "Color2", "Fac", "Base Color", "Alpha", "Transmission Weight", "Scale", "Roughness"):
                v = i.default_value; ins.append(f"{i.name}={[round(x,3) for x in v] if hasattr(v,'__len__') else round(v,3)}")
        if n.type == "VALTORGB": ins.append("ramp=" + str([(round(e.position,2), [round(c,2) for c in e.color]) for e in n.color_ramp.elements]))
        if n.type == "RGB": ins.append("rgb=" + str([round(c, 3) for c in n.outputs[0].default_value]))
        if n.type == "TEX_IMAGE": ins.append("img=" + (n.image.name if n.image else "None"))
        print(f"  {n.type:16s} {n.name:24s}{extra} {' | '.join(ins)}")
