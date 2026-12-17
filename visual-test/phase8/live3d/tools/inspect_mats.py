import bpy, sys, json
out = sys.argv[sys.argv.index("--") + 1]
dg = bpy.context.evaluated_depsgraph_get()
tris_eval = 0; per_mat = {}; ident = 0; nonident = []
for o in bpy.data.objects:
    if o.type != "MESH": continue
    if (o.matrix_world - o.matrix_world.Identity(4)).to_3x3().is_orthogonal and all(abs(v) < 1e-6 for v in o.location) and all(abs(v-1) < 1e-6 for v in o.scale): ident += 1
    else: nonident.append(o.name)
    ev = o.evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
    n = len(me.loop_triangles); tris_eval += n
    for t in me.loop_triangles:
        m = o.material_slots[t.material_index].material.name if o.material_slots and t.material_index < len(o.material_slots) and o.material_slots[t.material_index].material else None
        per_mat[m] = per_mat.get(m, 0) + 1
    ev.to_mesh_clear()
def chain(sock, depth=0):
    if not sock.is_linked: return "val"
    n = sock.links[0].from_node
    return n.type + ("(" + ",".join(chain(i, depth+1) for i in n.inputs if i.is_linked and depth < 2) + ")" if depth < 2 else "")
rows = {}
for m in bpy.data.materials:
    if not m.users or not m.use_nodes: continue
    p = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not p: rows[m.name] = dict(principled=False, types=sorted({n.type for n in m.node_tree.nodes})); continue
    g = lambda k: (list(p.inputs[k].default_value)[:4] if hasattr(p.inputs[k].default_value, "__len__") else p.inputs[k].default_value) if k in p.inputs else None
    rows[m.name] = dict(base=[round(x, 3) for x in g("Base Color")], base_link=chain(p.inputs["Base Color"]), rough=round(g("Roughness"), 3), rough_link=chain(p.inputs["Roughness"]), metal=round(g("Metallic"), 3),
        alpha=g("Alpha"), trans=g("Transmission Weight"), emis=[round(x, 3) for x in g("Emission Color")], emis_str=g("Emission Strength"), normal_link=chain(p.inputs["Normal"]), tris=per_mat.get(m.name, 0), users=m.users)
json.dump(dict(tris_eval=tris_eval, identity_objs=ident, nonidentity=nonident[:20], n_nonidentity=len(nonident), per_mat_tris=per_mat, mats=rows), open(out, "w"), indent=1)
print("INSPECT_DONE", tris_eval, ident, len(nonident))
