/* Node and tile textures: loading, GPU upload, eviction (P7-A1: split out of engine.ts, code unchanged). */
import * as THREE from "three";
import { type Level } from "./tiles";
import { nodeMeta } from "./model";
import { fetchTexture } from "./materials";
import { EngineCore } from "./core";
import { type NodeAssets, type TileEntry } from "./engine-types";
import { boundTextures } from "./materials";
import { nodePos } from "./graph";

export abstract class TextureLayer extends EngineCore {
  /** Level of detail the view needs for a node (tile layer decides). */
  protected abstract levelFor(id: string): Level;


  protected async refineFromP2k(id: string) {
    const a = this.nodeLru.peek(id);
    if (!a?.p4k || !this.curSlot || this.curId !== id) return;
    if (this.curSlot.tex === a.p4k) return;
    // the refinement binds p4k only once it is on the GPU (otherwise the first frame would upload it)
    if (!this.uploaded.has(a.p4k)) { window.setTimeout(() => void this.refineFromP2k(id), 200); return; }
    this.refine = { from: { ...this.curSlot }, to: { key: id, tex: a.p4k, pos: nodePos(this.nodes.get(id)!), w: 0 }, start: performance.now() / 1000 };
    this.dirty = true;
  }
  // ------------------------------------------------------------------ nodes and textures
  protected bestTex(id: string): THREE.Texture | null {
    const a = this.nodeLru.peek(id);
    if (a?.p4k && this.uploaded.has(a.p4k)) return a.p4k;
    if (a?.p2k && this.uploaded.has(a.p2k)) return a.p2k;
    return null;
  }

  protected nodeInUse(id: string) {
    return id === this.curId || id === this.walk?.target || id === this.pending?.id || this.walk?.old.some((s) => s.key === id) === true;
  }

  protected assets(id: string): NodeAssets {
    let a = this.nodeLru.touch(id);
    if (!a) { a = { id, busy: new Set() }; this.nodeLru.set(id, a); }
    return a;
  }

  /** Loads a node's metadata and the pano at `level` (p2k or p4k). */
  protected async ensurePano(id: string, level: "p2k" | "p4k", urgent = false): Promise<THREE.Texture> {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`no node ${id}`);
    const a = this.assets(id);
    const have = a[level];
    if (have) { if (urgent) this.upload(have); return have; }
    if (!a.meta) {
      const r = await fetch(`/${n.tiles}/meta.json`);
      if (!r.ok) throw new Error(`meta ${id} ${r.status}`);
      a.meta = nodeMeta(await r.json(), n.tiles);
    }
    if (level === "p4k" && !a.meta.hasP4k) throw new Error(`no p4k for ${id}`);
    if (!a.busy.has(level)) {
      a.busy.add(level);
      const url = `/${level === "p2k" ? a.meta.p2k : a.meta.p4k!}`;
      const p = fetchTexture(url, true).then((tex) => {
        a.busy.delete(level);
        if (this.disposed || this.nodeLru.peek(id) !== a) { tex.dispose(); throw new Error("evicted"); }
        if (!urgent) { this.idleQueue.push(tex); this.scheduleIdle(); }
        a[level] = tex;
        this.dirty = true;
        this.nodeLru.trim();
        return tex;
      }, (e) => { a.busy.delete(level); throw e; });
      a.loading = p;
    }
    const tex = await (a.loading as Promise<THREE.Texture>);
    if (urgent) this.upload(tex);
    return tex;
  }

  /** Neighbour preloads start 400 ms after a landing (not in it), skip what is resident, and on phones are capped at two (the LRU holds three nodes). */
  protected ensureNeighbours(id: string) {
    const n = this.nodes.get(id);
    if (!n) return;
    window.setTimeout(() => {
      if (this.disposed || this.curId !== id) return;
      const links = (this.opts.mobile ? n.links.slice(0, 2) : n.links).map((l) => this.keyFor(l.to));
      for (const k of links) if (!this.nodeLru.peek(k)?.p2k) void this.ensurePano(k, "p2k").catch(() => {});
      // desktop only, idle: the neighbours' p4k (6 nodes x 40 MB at most)
      if (!this.opts.mobile) window.setTimeout(() => {
        if (this.disposed || this.curId !== id) return;
        for (const l of n.links) { const k = this.keyFor(l.to); if (!this.nodeLru.peek(k)?.p4k) void this.ensurePano(k, "p4k").catch(() => {}); }
      }, 3000);
    }, 400);
  }

  /** On a screen that needs the 8K level, the static panorama is refined from p2k to p4k once p4k is in (a 250 ms cross-fade). */
  protected maybeRefine(id: string) {
    const a = this.nodeLru.peek(id);
    if (!a?.meta?.hasP4k || this.levelFor(id) === "p2k") return;
    if (a.p4k) { if (this.curSlot?.tex !== a.p4k) void this.refineFromP2k(id); return; }
    if (a.busy.has("p4k")) return;
    // the 4096 x 2048 upload waits until the landing is over (the first 600 ms after a landing stay free of it)
    window.setTimeout(() => {
      if (this.disposed || this.curId !== id) return;
      void this.ensurePano(id, "p4k").then(() => { if (!this.disposed && this.curId === id) void this.refineFromP2k(id); }).catch(() => {});
    }, 600);
  }

  protected disposeAssets(a: NodeAssets) {
    for (const t of [a.p2k, a.p4k]) if (t) this.release(t);
  }

  protected disposeTile(e: TileEntry) {
    if (e.mesh) this.tilesGroup.remove(e.mesh);
    e.mat?.dispose();
    this.release(e.tex);
  }

  /** Disposes a texture now if nothing binds it; otherwise when the last binding is replaced (see flushPending). */
  protected release(t: THREE.Texture) {
    this.idleQueue = this.idleQueue.filter((x) => x !== t);
    if (this.usedTextures().has(t)) this.pendingDispose.add(t);
    else { this.pendingDispose.delete(t); t.dispose(); }
  }

  protected flushPending() {
    if (this.pendingDispose.size === 0) return;
    const used = this.usedTextures();
    for (const t of [...this.pendingDispose]) if (!used.has(t)) { this.pendingDispose.delete(t); t.dispose(); }
  }


  protected usedTextures(): Set<THREE.Texture> {
    const s = new Set<THREE.Texture>();
    for (const t of boundTextures(this.baseMat)) s.add(t);
    for (const t of boundTextures(this.proxyMat)) s.add(t);
    return s;
  }
}
