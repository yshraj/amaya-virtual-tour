/* Tile patches over the static panorama (P7-A1: split out of engine.ts, code unchanged). */
import * as THREE from "three";
import { chooseLevel, visibleTiles, type Level } from "./tiles";
import { tileUrl, type NodeMeta } from "./model";
import { fetchTexture, tileGeometry } from "./materials";
import { TextureLayer } from "./textures";
import { type TileEntry, FADE_TILE_S } from "./engine-types";

export abstract class TileLayer extends TextureLayer {

  // ------------------------------------------------------------------ tiles
  protected levelFor(id: string): Level {
    const a = this.nodeLru.peek(id);
    const meta = a?.meta;
    const info = { hasP4k: Boolean(meta?.hasP4k), hasTiles: Boolean(meta && meta.w >= 4096 && !this.opts.mobile), w: meta?.w ?? 2048, maxTexture: this.renderer.capabilities.maxTextureSize };
    return chooseLevel(info, this.view.fov, this.h, this.dpr, this.opts.mobile);
  }

  protected updateTiles(now: number) {
    void now;
    // tile meshes of any other node, or of a walk, come off the scene: a mesh keeps its texture in use, so a stale one would stop the eviction
    for (const key of this.tileLru.keys()) if (!this.curId || this.walk || !key.startsWith(`${this.curId}:`)) this.hideTile(key);
    if (!this.curId || this.walk) { this.tilesGroup.visible = false; return; }
    const a = this.nodeLru.peek(this.curId);
    const level = this.levelFor(this.curId);
    this.levelNow = level;
    if (!a?.meta || level !== "tiles") { this.tilesGroup.visible = false; this.hideTiles(); return; }
    this.tilesGroup.visible = true;
    const m = a.meta;
    const vis = visibleTiles(m.rows, m.cols, this.view.lon, this.view.lat, this.view.fov * (this.w < this.h ? 1.25 : 1), this.w / this.h);
    const want = new Set<string>();
    for (const { r, c } of vis) {
      const key = `${this.curId}:${r}:${c}`;
      want.add(key);
      const e = this.tileLru.touch(key);
      if (e) { if (!e.mesh) this.showTile(key, e, m, r, c); continue; }
      if (!this.tileLoading.has(key)) { this.tileLoading.add(key); this.tileQueue.push({ key, url: `/${tileUrl(m, r, c)}`, repeat: false, nodeId: this.curId, r, c }); }
    }
    for (const key of this.tileLru.keys()) if (!want.has(key) && key.startsWith(`${this.curId}:`)) this.hideTile(key);
    this.pumpTileQueue();
  }

  protected showTile(key: string, e: TileEntry, m: NodeMeta, r: number, c: number) {
    const gkey = `${m.rows}x${m.cols}:${r}:${c}`;
    let g = this.tileGeoms.get(gkey);
    if (!g) { g = tileGeometry(m.rows, m.cols, r, c); this.tileGeoms.set(gkey, g); }
    const mat = new THREE.MeshBasicMaterial({ map: e.tex, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(g, mat);
    mesh.renderOrder = 1;
    e.mesh = mesh; e.mat = mat; e.fadeFrom = performance.now() / 1000;
    this.tilesGroup.add(mesh);
    this.dirty = true;
    void key;
  }

  protected hideTile(key: string) {
    const e = this.tileLru.peek(key);
    if (!e?.mesh) return;
    this.tilesGroup.remove(e.mesh);
    e.mat?.dispose();
    e.mesh = undefined; e.mat = undefined;
  }
  protected hideTiles() { for (const key of this.tileLru.keys()) this.hideTile(key); }

  protected tileFading() {
    const now = performance.now() / 1000;
    let f = false;
    for (const key of this.tileLru.keys()) {
      const e = this.tileLru.peek(key);
      if (!e?.mat || e.fadeFrom === undefined) continue;
      const k = Math.min(1, (now - e.fadeFrom) / FADE_TILE_S);
      e.mat.opacity = k;
      if (k < 1) f = true;
    }
    return f;
  }

  protected tilesVisible() { let n = 0; for (const k of this.tileLru.keys()) if (this.tileLru.peek(k)?.mesh) n++; return n; }

  /** At most four tile downloads in flight; jobs for a node that is no longer shown are dropped. */
  protected pumpTileQueue() {
    while (this.tileQueue.length && this.tileInflight < 4) {
      const job = this.tileQueue.shift()!;
      if (!this.curId || job.nodeId !== this.curId) { this.tileLoading.delete(job.key); continue; }
      this.tileInflight++;
      void fetchTexture(job.url, false).then((tex) => {
        this.tileInflight--;
        this.tileLoading.delete(job.key);
        if (this.disposed) { tex.dispose(); return; }
        this.upload(tex);
        this.tileLru.set(job.key, { tex });
        this.dirty = true;
      }).catch(() => { this.tileInflight--; this.tileLoading.delete(job.key); });
    }
  }
}
