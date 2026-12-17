/* The walk (glide, cross-fade, dissolve, clip) and the static view (P7-A1: split out of engine.ts, code unchanged). */
import * as THREE from "three";
import { arcAt, arrivalTurn, postTurnSeconds, proxyTurnStart, LEAD_TURN_START, blendWeights, brakeOffset, BRAKE_MS, buildWalkPath, capBlend, clampN, DISSOLVE_SECONDS, FADE_SECONDS_NOPROXY, FADE_SECONDS_REDUCED, glideSeconds, isLeadPath, leadHeadingTable, pathPosition3, PROXY_TURN_START, POST_TURN_S, retargetMode, smootherstep, smootherstepSpeed, tableAt, walkTurnAt, wrapDeg, type Pt2, type Weighted, type WalkPath } from "./glide";
import { clipAsset, CLIP_FOV, CLIP_LAT, isStairLink, stairMotion } from "./levels";
import type { TourNode } from "./model";
import { dbgEvent } from "@/lib/debug/transitions";
import { TileLayer } from "./tileview";
import { baseOf, evKey, nodePos } from "./graph";
import { type EngineState, type WalkOpts, type Brake, type Walk, type Slot, MAX_SLOTS, EVENING_FADE_S, FADE_REFINE_S } from "./engine-types";
import { setSlots } from "./materials";

export abstract class WalkLayer extends TileLayer {
  /** The public walk request (implemented by the engine). */
  abstract walkTo(id: string, opts?: WalkOpts): void;
  /** The public instant move and the landing probe capture (implemented by the engine). */
  abstract jump(id: string, lon?: number, source?: string): void;
  abstract capture(): ImageData | null;


  /** The room the viewer is going to: a request waiting for its panorama first, then the walk in progress. */
  target() { const t = this.pending?.id ?? this.walk?.target ?? null; return t ? baseOf(t) : null; }
  protected applyLight() {
    if (!this.curId) return;
    const want = this.keyFor(baseOf(this.curId));
    if (want === this.curId) return;
    void this.ensurePano(want, "p2k", true).then(() => { if (!this.disposed && !this.walk) this.startFadeTo(want); }).catch(() => {});
  }
  protected startFadeTo(key: string) {
    const n = this.nodes.get(key);
    const tex = this.bestTex(key);
    if (!n || !tex || !this.curSlot || this.walk) return;
    const from = this.cam.position.clone();
    const incoming: Slot = { key, tex, pos: from.clone(), w: 0 };
    const old: Slot[] = [{ ...this.curSlot, w: 1, pos: from.clone() }];
    this.dropAfterLand = this.curId;
    this.clipUrl = null;
    this.lastWalkKind = "fade";
    const dur = this.opts.reducedMotion() ? 0.2 : EVENING_FADE_S;
    this.walk = { target: key, kind: "fade", start: performance.now() / 1000, dur, from, to: from.clone(), old, incoming, level: Number(n.level),
      origin: this.curId, turn: 0, win0: 0, turnApplied: 0, brake: null, path: null, s0: 0, s1: 0, y0: from.y, y1: from.y, timeDist: 0, table: null };
    dbgEvent("tour2.walk-start", { target: key, kind: "fade", dur, reverse: false, brake_ms: 0, turn: 0, source: "light" });
    this.dirty = true;
    this.emit();
  }
  /** After a switch of light has landed: the other variant's tiles and textures are released (the memory goes back to one variant). */
  protected dropVariant(oldKey: string | null) {
    if (!oldKey || oldKey === this.curId) return;
    for (const k of this.tileLru.keys()) if (k.startsWith(`${oldKey}:`)) this.tileLru.delete(k);
    this.nodeLru.delete(oldKey);
  }
  protected clearPendingTimers() {
    if (!this.pending) return;
    window.clearTimeout(this.pending.cue);
    window.clearTimeout(this.pending.giveUp);
    this.waiting = false;
  }
  /** A request that cannot be shown: the view stays where it is; the event is logged and the state names the node (the view shows the message). */
  protected failPending(id: string, reason: string, err: unknown) {
    this.clearPendingTimers();
    this.pending = null;
    this.unavailable = baseOf(id);
    dbgEvent("tour2.fallback", { reason, target: baseOf(id), error: String(err) });
    this.emit();
  }
  /** The clip of the walk in progress (a path under the site root), or null. */
  clip(): string | null { return this.walk?.kind === "clip" ? this.clipUrl : null; }
  /** The clip has ended (or could not be played): the walk lands on the target's static view. `reason` is logged when it failed. */
  finishClip(failed = false, reason = "clip-error") {
    if (!this.walk || this.walk.kind !== "clip") { dbgEvent("tour2.clip-ignored", { failed }); return; }
    this.clipFailed = failed;
    if (failed) { this.fallback = "clip-failed"; dbgEvent("tour2.fallback", { reason, target: this.walk.target }); }
    dbgEvent("tour2.clip-end", { failed });
    this.clipDone = true;
    this.dirty = true;
  }
  // ------------------------------------------------------------------ frame loop
  protected frameLoop(t: number) {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frameLoop);
    const busy = this.walk !== null || this.turnAnim !== null || this.refine !== null || this.tileFading() || this.tileQueue.length > 0;
    if (!busy && !this.dirty && !this.pending) return;
    const t0 = performance.now();
    if (this.walk) this.stamps.push(t);
    this.dirty = false;
    this.tick(t / 1000);
    this.flushPending();   // a texture evicted while still bound is released once the binding has moved on
    this.renderNow();
    if (this.walk) this.glideFrameMs.push(performance.now() - t0);
    if (this.stamps.length > 50_000) this.stamps.length = 0;   // (only ever reached far past any measured run)
    this.frames++;
    this.onFrame?.();
  }
  protected tick(now: number) {
    if (this.walk) {
      const w = this.walk;
      // a clip plays on its own clock (the component reports the end); until then the view stays on the start frame
      if (w.kind === "clip" && !this.clipDone) return;
      // a reversal's brake comes first (the camera coasts to rest, its progress is still 0); then the walk proper
      const p = w.kind === "clip" ? 1 : clampN((now - w.start) / w.dur, 0, 1);
      // a proxy walk's camera is on its path: the brake's coast first (along the path), then the eased walk
      if (w.kind === "proxy" && w.path) this.cam.position.copy(new THREE.Vector3(...pathPosition3(w.path, this.arcOf(w, now), w.y0, w.y1)));
      // the heading turns from the held value towards the destination's look (at most 90 degrees; the rest is a look move after arrival);
      // a lead walk (a path that turns a lot) follows its path tangent at a capped rate instead (glide.ts leadHeadingTable)
      if (w.table || w.turn !== 0) {
        const off = w.table ? tableAt(w.table, p) : walkTurnAt(p, w.turn, w.win0);
        this.view.lon += off - w.turnApplied;
        w.turnApplied = off;
      }
      const blend = blendWeights(w.old.map((s) => ({ key: s.key, w: s.w })), w.incoming.key, p);
      const slots = this.blendSlots(w, blend);
      if (p >= 1) { this.landWalk(w, slots); return; }
      this.showSlots(w.kind, slots, w);
      return;
    }
    if (this.turnAnim) {
      const t = this.turnAnim;
      const k = smootherstep(clampN((now - t.start) / t.dur, 0, 1));
      this.view.lon = t.lon0 + t.delta * k;
      this.aim();
      if (k >= 1) this.turnAnim = null;
    }
    if (this.refine) {
      const r = this.refine;
      const k = Math.min(1, (now - r.start) / FADE_REFINE_S);
      if (k >= 1) { this.refine = null; this.setBase(r.to.key, r.to.tex, this.curPos()); }
      else { this.setSlotsBase([{ ...r.from, w: 1 - k }, { ...r.to, w: k }]); }
    }
    this.updateTiles(now);
  }
  protected blendSlots(w: Walk, blend: Weighted[]): Slot[] {
    const byKey = new Map<string, Slot>();
    for (const s of [...w.old, w.incoming]) if (!byKey.has(s.key)) byKey.set(s.key, s);
    const capped = capBlend(blend, MAX_SLOTS);
    return capped.map((b) => ({ ...byKey.get(b.key)!, w: b.w }));
  }
  protected showSlots(kind: Walk["kind"], slots: Slot[], w: Walk) {
    this.baseGroup.visible = kind !== "proxy";
    this.tilesGroup.visible = false;
    this.proxyGroup.visible = kind === "proxy";
    if (kind === "proxy") setSlots(this.proxyMat, this.placeholder, slots);
    else { setSlots(this.baseMat, this.placeholder, slots); this.baseGroup.position.copy(w.from); this.tilesGroup.position.copy(w.from); }
    this.aim();
    this.lastSlots = slots;
  }
  /** Walk finished: the camera is at the target, the static panorama is the incoming one, the proxy is hidden. Captures both frames. */
  protected landWalk(w: Walk, slots: Slot[]) {
    // a clip ends on its camera: the target's look heading at the clip's pitch and fov, so the last film frame is the static landing frame
    if (w.kind === "clip") {
      const tn = this.nodes.get(w.target);
      if (tn) { this.view.lon = tn.look_lon; this.view.lat = CLIP_LAT; this.view.fov = CLIP_FOV; }
    }
    this.showSlots(w.kind, slots, w);
    this.cam.position.copy(w.to);
    this.aim();
    this.renderNow();
    if (w.kind === "proxy" && this.opts.probe) this.lastGlide = this.snapshot();
    this.walk = null;
    setSlots(this.proxyMat, this.placeholder, []);
    this.landingTimes.push(performance.now());
    this.landingUntil = performance.now() + 250;
    if (this.landingTimes.length > 500) this.landingTimes.splice(0, 250);
    this.setStatic(w.target, () => {
      if (this.opts.probe) this.landing = this.capture();
      this.afterStatic();
    }, w.incoming);
    // arrival faces the destination's look: the part of the turn beyond the walk's 90 degrees (or the whole turn of a cross-fade) is a look move
    if (w.kind !== "clip") this.settleTurn(this.nodes.get(w.target)?.look_lon ?? this.view.lon);
    // a request made during a film is applied now, at its end
    const q = this.queued;
    if (q) { this.queued = null; this.walkTo(q.id, q.opts); }
  }
  /** Turns the heading to `look` after arrival: over POST_TURN_S, or at once under reduced motion. */
  protected settleTurn(look: number) {
    this.turnAnim = null;
    const delta = wrapDeg(look - this.view.lon);
    if (Math.abs(delta) < 0.01) return;
    if (this.opts.reducedMotion()) { this.view.lon = look; this.aim(); return; }
    this.turnAnim = { lon0: this.view.lon, delta, start: performance.now() / 1000, dur: postTurnSeconds(delta) };
    this.dirty = true;
  }
  /** Arc position on a proxy walk's path at `now`: the brake's coast first (its speed falls to 0), then the eased walk. */
  protected arcOf(w: Walk, now: number): number {
    const b = w.brake;
    if (b && now < b.start + b.dur) return b.s0 + b.sign * brakeOffset(b.v0, b.dur, (now - b.start) / b.dur);
    return arcAt(w.s0, w.s1, clampN((now - w.start) / w.dur, 0, 1));
  }
  /** Signed speed along the path (metres per second) at `now`: the brake's falling speed, or the eased walk's. Zero for fades and dissolves. */
  protected arcSpeedOf(w: Walk, now: number): number {
    if (w.kind !== "proxy" || !w.path) return 0;
    const b = w.brake;
    if (b && now < b.start + b.dur) return b.sign * b.v0 * (1 - clampN((now - b.start) / b.dur, 0, 1));
    const p = clampN((now - w.start) / w.dur, 0, 1);
    return ((w.s1 - w.s0) * smootherstepSpeed(p)) / w.dur;
  }
  /** Arc position clamped to a waypoint path's ends (a straight path extends past its ends, as its brake always has). */
  protected clampArc(path: WalkPath, s: number): number {
    return path.waypoints > 0 ? clampN(s, 0, path.length) : s;
  }
  protected startWalk(n: TourNode, opts: WalkOpts = {}) {
    const from = this.cam.position.clone();
    const w0 = this.walk;
    const cur = this.curId ? this.nodes.get(this.curId) : null;
    const baseTo = baseOf(n.id);
    const reduced = this.opts.reducedMotion();
    const sameLevel = !cur || cur.level === n.level;
    // a glide only along a link whose straight path crosses no third room; anything else (a room list jump, a link through a third room) cross-fades
    const link = cur?.links.find((l) => l.to === baseTo);
    const linked = Boolean(link);
    // a stair link (its via names the stair, or it changes level) plays its clip when it has one and motion is allowed; otherwise it dissolves
    const stairLink = Boolean(cur && link && isStairLink(cur, n, link.via));
    // data-driven: any link with a clip plays it (stairs and the entry alike) when motion is allowed; the phone variant on phones
    const asset = link && stairMotion(link, reduced) === "clip" ? clipAsset(link, this.opts.mobile) : null;
    const clip = asset ? asset.src : null;
    // a request back to the walk's origin during a proxy glide is a reversal (its path is the glide's own, inside the shell). The engine queues
    // every other request during a proxy glide (walkTo), so a walk starts here only from rest, a fade or a dissolve, or under reduced motion.
    const reverse = retargetMode(w0 ? w0.kind : "none", w0 ? w0.origin : null, n.id, { reduced, fade: opts.fade }) === "reverse";
    let kind: Walk["kind"] = clip ? "clip" : reduced || !this.shell || !linked || this.opts.fadeLinks.has(`${baseOf(cur?.id ?? "")}>${baseTo}`) ? "fade"
      : stairLink ? "dissolve" : sameLevel ? "proxy" : "dissolve";
    let reason = clip ? "clip" : reduced ? "reduced" : !this.shell ? "no-shell" : !linked ? "not-linked" : this.opts.fadeLinks.has(`${baseOf(cur?.id ?? "")}>${baseTo}`) ? "fade-link"
      : stairLink ? "stair" : sameLevel ? "same-level" : "level-change";
    if (reverse) { kind = "proxy"; reason = "reverse"; }
    else if (!clip && (opts.fade || (w0 !== null && kind === "proxy"))) { kind = "fade"; reason = opts.fade ? "forced-fade" : "mid-walk"; }
    this.lastWalkKind = kind;
    this.clipUrl = clip ? `/${clip}` : null;
    this.clipPosterUrl = asset?.poster ? `/${asset.poster}` : null;
    const to = nodePos(n);
    const incomingTex = this.bestTex(n.id);
    if (!incomingTex) { this.fallback = "no-texture"; dbgEvent("tour2.fallback", { reason: "no-texture", target: n.id }); this.emit(); return; }
    // what is on screen now, with its weights: the retarget starts from it
    const old: Slot[] = w0 ? this.lastSlots.slice() : this.curSlot ? [{ ...this.curSlot, w: 1 }] : [];
    if (old.length === 0) { this.jump(n.id, undefined, "startWalk-no-old"); return; }
    const incoming: Slot = { key: n.id, tex: incomingTex, pos: to.clone(), w: 0 };
    // a cross-fade does not travel: every panorama on screen is sampled from the camera's own position
    if (kind !== "proxy") for (const s of old) s.pos = from.clone();
    // a proxy glide follows the link's waypoints (tour xy, a polyline with rounded corners); a straight link is a two-point path
    const wps: Pt2[] = kind === "proxy" && !reverse && link?.walk_waypoints ? link.walk_waypoints.map((w) => [w[0], w[1]] as Pt2) : [];
    let path: WalkPath | null = null;
    let timeDist = 0;
    let y0 = from.y, y1 = to.y;
    if (reverse && w0?.path) { path = w0.path; timeDist = w0.timeDist; y0 = w0.y0; y1 = w0.y1; }
    else if (kind === "proxy") { path = buildWalkPath([from.x, -from.z], wps, [to.x, -to.z]); timeDist = wps.length > 0 ? path.length : this.linkDist(cur, n.id); }
    const dur = reverse && w0 ? glideSeconds(w0.timeDist) : kind === "proxy" ? glideSeconds(timeDist) : kind === "dissolve" ? DISSOLVE_SECONDS : kind === "clip" ? 0 : reduced ? FADE_SECONDS_REDUCED : FADE_SECONDS_NOPROXY;
    // a reversal brakes first: the arc speed falls to zero over BRAKE_MS from where the camera is, then the walk travels back along the same path
    let start = performance.now() / 1000;
    let brake: Brake | null = null;
    let s0 = 0, s1 = path ? path.length : 0;
    let stop = from.clone();
    if (path && reverse && w0) {
      const now = start;
      const sNow = this.arcOf(w0, now);
      const v = this.arcSpeedOf(w0, now);
      const v0 = Math.abs(v);
      let stopS = sNow;
      if (v0 > 0.02) {
        const bd = BRAKE_MS / 1000;
        const sign = Math.sign(v);
        brake = { start: now, dur: bd, s0: sNow, sign, v0 };
        stopS = this.clampArc(path, sNow + sign * brakeOffset(v0, bd, 1));
        start = now + bd;
      }
      s0 = stopS; s1 = 0;
    }
    if (path) stop = new THREE.Vector3(...pathPosition3(path, s0, y0, y1));
    const arrive = path ? new THREE.Vector3(...pathPosition3(path, s1, y0, y1)) : to;
    this.clipDone = false; this.clipFailed = false;
    // a clip starts on its source camera: the source's look heading at the clip's pitch and fov (the film's first frame is the static view)
    if (kind === "clip" && cur) { this.view.lon = cur.look_lon; this.view.lat = CLIP_LAT; this.view.fov = CLIP_FOV; this.aim(); }
    // heading: held until the walk; a glide or dissolve turns it towards look_lon (at most 90 degrees), a cross-fade turns after arrival
    const split = kind === "proxy" || kind === "dissolve" ? arrivalTurn(this.view.lon, n.look_lon) : { walk: 0, rest: 0 };
    const table = kind === "proxy" && path && isLeadPath(path) ? leadHeadingTable(path, s0, s1, this.view.lon, split.walk, LEAD_TURN_START, dur) : null;
    this.turnAnim = null;
    this.walk = { target: n.id, kind, start, dur, from: stop, to: arrive, old: old.map((s) => ({ ...s })), incoming, level: Number(n.level),
      origin: this.curId, turn: split.walk, win0: kind === "proxy" ? proxyTurnStart(split.walk, dur) : 0, turnApplied: 0, brake,
      path, s0, s1, y0, y1, timeDist, table };
    this.fallback = null;
    this.unavailable = null;
    this.waiting = false;
    dbgEvent("tour2.walk-start", { target: n.id, kind, reason, dur, reverse, brake_ms: brake ? BRAKE_MS : 0, turn: split.walk, source: opts.source ?? "user", shell: Boolean(this.shell),
      waypoints: path ? path.waypoints : 0, path_m: path ? Math.round(path.length * 1000) / 1000 : 0, lead: Boolean(table) });
    this.dirty = true;
    this.ensureNeighbours(n.id);
    this.emit();
  }
  protected linkDist(cur: TourNode | null | undefined, to: string) {
    if (!cur) return 2;
    const link = cur.links.find((l) => l.to === baseOf(to));
    if (link) return link.dist;
    const t = this.nodes.get(to)!;
    return Math.hypot(t.xy[0] - cur.xy[0], t.xy[1] - cur.xy[1]);
  }
  protected cancelWalk() {
    this.clearPendingTimers();
    this.walk = null; this.pending = null; this.token++; this.refine = null; this.queued = null;
    this.proxyGroup.visible = false;
  }
  // ------------------------------------------------------------------ static view
  protected setStatic(id: string, done: () => void, incoming?: Slot) {
    const n = this.nodes.get(id)!;
    this.curId = id;
    this.levelNow = null;
    const tex = incoming?.tex ?? this.bestTex(id);
    if (!tex) {
      this.curSlot = null;
      this.emit();
      void this.ensurePano(id, "p2k", true).then(() => { if (!this.disposed && this.curId === id) this.setStatic(id, done); }).catch(() => {});
      return;
    }
    this.baseGroup.visible = true;
    this.proxyGroup.visible = false;
    this.baseGroup.position.copy(nodePos(n));
    this.tilesGroup.position.copy(nodePos(n));
    this.setBase(id, tex, nodePos(n));
    this.cam.position.copy(nodePos(n));
    this.aim();
    this.maybeRefine(id);
    done();
    this.emit();
  }
  protected setBase(id: string, tex: THREE.Texture, pos: THREE.Vector3) {
    this.curSlot = { key: id, tex, pos: pos.clone(), w: 1 };
    setSlots(this.baseMat, this.placeholder, [this.curSlot]);
    this.baseGroup.position.copy(pos);
    this.tilesGroup.position.copy(pos);
    this.flushPending();
    this.dirty = true;
  }
  protected setSlotsBase(slots: Slot[]) {
    setSlots(this.baseMat, this.placeholder, slots);
    this.dirty = true;
  }
  protected afterStatic() {
    if (!this.curId) return;
    if (this.dropAfterLand) { const o = this.dropAfterLand; this.dropAfterLand = null; this.dropVariant(o); }
    if (this.lightQueued && !this.walk && !this.pending) { this.lightQueued = false; this.applyLight(); }
    const n = this.nodes.get(this.curId)!;
    this.aim();
    this.maybeRefine(n.id);
    this.ensureNeighbours(n.id);
    this.emit();
  }
  protected state(): EngineState {
    const mode: EngineState["mode"] = this.walk ? this.walk.kind : "static";
    const base = this.curId ? baseOf(this.curId) : null;
    return { node: base, target: this.target(), gliding: this.gliding(), mode, ready: this.ready && !this.lostCtx, level: this.levelNow, clip: this.clip(),
      poster: this.clip() ? this.clipPosterUrl : null, light: this.light, evening: base !== null && this.nodes.has(evKey(base)),
      waiting: this.waiting, unavailable: this.unavailable };
  }
}
