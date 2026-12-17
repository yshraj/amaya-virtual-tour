"""Denoise a float lightmap EXR with Blender's compositor Denoise node (OpenImageDenoise, CPU). Usage: Blender -b --factory-startup --python lm_denoise.py -- IN.exr OUT.exr"""
import bpy, sys, os
src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
sc = bpy.context.scene; img = bpy.data.images.load(src); W, H = img.size
sc.render.resolution_x = W; sc.render.resolution_y = H; sc.render.resolution_percentage = 100
tree = bpy.data.node_groups.new("dn", "CompositorNodeTree"); sc.compositing_node_group = tree
for n in list(tree.nodes): tree.nodes.remove(n)
im = tree.nodes.new("CompositorNodeImage"); im.image = img
dn = tree.nodes.new("CompositorNodeDenoise"); 
for k in ("use_hdr",): 
    if hasattr(dn, k): setattr(dn, k, True)
for i in dn.inputs:
    if i.name == "HDR": i.default_value = True
tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
go = tree.nodes.new("NodeGroupOutput")
tree.links.new(im.outputs["Image"], dn.inputs["Image"]); tree.links.new(dn.outputs["Image"], go.inputs[0])
os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
ims = sc.render.image_settings; ims.file_format = "OPEN_EXR"; ims.color_depth = "32"; ims.color_mode = "RGB"; ims.exr_codec = "ZIP"
sc.render.filepath = os.path.abspath(dst).replace(".exr", ""); sc.render.use_file_extension = True
import time; t0 = time.time(); bpy.ops.render.render(write_still=True); print("denoised in", round(time.time() - t0, 1), "s", flush=True)
print("files", os.listdir(os.path.dirname(os.path.abspath(dst))), flush=True)
