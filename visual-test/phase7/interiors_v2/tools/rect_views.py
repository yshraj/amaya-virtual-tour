#!/usr/bin/env python3
"""Rectilinear views from an equirect master (heading contract: u=0.5 east, u grows to the south). python3 rect_views.py master.png OUTPREFIX [fov=90]"""
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
src, pre = sys.argv[1], sys.argv[2]; fov=float(sys.argv[3]) if len(sys.argv)>3 else 90
im=np.asarray(Image.open(src).convert("RGB").resize((4096,2048),Image.LANCZOS)).astype(np.float32); H,W,_=im.shape
w,h=1600,900; f=(w/2)/np.tan(np.radians(fov)/2)
xs=(np.arange(w)-w/2+.5)/f; ys=-(np.arange(h)-h/2+.5)/f
X,Y=np.meshgrid(xs,ys); 
for lab,lon0 in ([("east",0),("south",90),("west",180),("north",-90)] if len(sys.argv) < 5 else [(f"lon{int(float(a))}", float(a)) for a in sys.argv[4].split(",")]):
    # camera looks along lon0 (deg, positive to the right/south); forward=(cos,..)
    a=np.radians(lon0); fwd=np.array([np.cos(a),-np.sin(a),0]); right=np.array([np.sin(a),np.cos(a),0]) # x east,y north: right of east-looking is south(-y)
    d=fwd[None,None,:]+X[...,None]*(-np.array([0,-1,0])*np.cos(a)+np.array([np.sin(a),0,0])*0) if False else None
    # direction = fwd + X*right_vec + Y*up, right_vec points to larger lon
    rv=np.array([np.sin(a)*1.0,np.cos(a),0]); rv=np.array([ -(-np.sin(a))*-1, 0,0]) if False else np.array([np.sin(a),np.cos(a),0])
    # lon=atan2(-dy,dx): increasing lon turns toward -y. fwd(lon)=(cos,-sin); d(fwd)/dlon=(-sin,-cos)
    rv=np.array([-np.sin(a),-np.cos(a),0]); up=np.array([0,0,1])
    D=fwd[None,None,:]+X[...,None]*rv[None,None,:]+Y[...,None]*up[None,None,:]
    lon=np.arctan2(-D[...,1],D[...,0]); lat=np.arctan2(D[...,2],np.hypot(D[...,0],D[...,1]))
    u=(0.5+lon/(2*np.pi))%1.0; v=0.5-lat/np.pi
    px=np.clip((u*W).astype(int),0,W-1); py=np.clip((v*H).astype(int),0,H-1)
    Image.fromarray(im[py,px].astype(np.uint8)).save(f"{pre}_{lab}.jpg",quality=90)
print("ok")
