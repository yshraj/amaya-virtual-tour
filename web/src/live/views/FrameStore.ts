/*
 * FrameStore (P8 transition spike): the frame loader that replaces the stalled M1 ring cache (08_LIVE_REVIEW F1).
 *
 * - Compressed frames are fetched once into memory (blobs) and kept: a desktop can hold the whole field compressed.
 * - Decoded frames live in a FIXED pool of GPU textures allocated once (texStorage2D), refilled with texSubImage2D.
 * - What to decode comes from the move's schedule (the exact frames it will show, in first-need order), so the loader works
 *   ahead of the playhead instead of guessing by distance. Uploads are capped per animation frame.
 * - A frame that the current move still needs is never evicted; the least recently used of the rest goes first.
 */

export interface StoreStats {
  resident: number;
  pool: number;
  decoding: number;
  ready: number;
  blobs: number;
  blobBytes: number;
  uploads: number;
  uploadMs: number;
  maxUploadMs: number;
  decodes: number;
  decodeMs: number;
  evictions: number;
  fetchErrors: number;
  blobEvictions: number;
}

interface Slot { tex: WebGLTexture; key: string | null; used: number }

/** D4: a frame that fails to load is retried with a growing wait, then given up (the page offers "Try again"). */
export const MAX_TRIES = 4;
const BACKOFF_MS = 250;
/**
 * Compressed frames kept in memory (JPEG blobs). Beyond this, the least recently used blob is dropped and re-read from the
 * HTTP cache when needed. Without a bound the whole 466 MB field stayed in the JS heap after a desktop prefetch.
 */
export const BLOB_BUDGET_DESKTOP = 64e6;
export const BLOB_BUDGET_LEAN = 24e6;

export class FrameStore {
  private slots: Slot[] = [];
  private where = new Map<string, number>();
  /** url -> blob promise, in least-recently-used order (first = oldest). */
  private blobs = new Map<string, Promise<Blob>>();
  private blobSizes = new Map<string, number>();
  private blobBytes = 0;
  private blobCount = 0;
  private decoding = new Set<string>();
  private ready = new Map<string, ImageBitmap>();
  /** Keys wanted now, in priority order (the move's schedule from the playhead on, then pre-decodes for the next moves). */
  private want: string[] = [];
  private wantSet = new Set<string>();
  /** Position of each wanted key in the want list (lower = needed sooner). */
  private rank = new Map<string, number>();
  /** Keys that must not be evicted (on screen, or the next frames of the move). */
  private keep = new Set<string>();
  private clock = 0;
  private attempts = new Map<string, number>();
  /** Keys waiting out a backoff before their next try. */
  private backoff = new Set<string>();
  /** Keys that failed MAX_TRIES times. Cleared by retry(). */
  private failed = new Set<string>();
  readonly st: StoreStats;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly w: number,
    readonly h: number,
    poolSize: number,
    private readonly urlOf: (key: string) => string,
    private readonly decodeConcurrency = 8,
    private readonly readyCap = 24,
    private readonly blobBudget = BLOB_BUDGET_DESKTOP,
  ) {
    for (let k = 0; k < poolSize; k++) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.slots.push({ tex, key: null, used: 0 });
    }
    this.st = { resident: 0, pool: poolSize, decoding: 0, ready: 0, blobs: 0, blobBytes: 0, uploads: 0, uploadMs: 0, maxUploadMs: 0, decodes: 0, decodeMs: 0, evictions: 0, fetchErrors: 0, blobEvictions: 0 };
  }

  readyCount(): number { return this.ready.size; }
  decodingCount(): number { return this.decoding.size; }

  has(key: string): boolean { return this.where.has(key); }

  texture(key: string): WebGLTexture | null {
    const i = this.where.get(key);
    if (i === undefined) return null;
    this.slots[i]!.used = ++this.clock;
    return this.slots[i]!.tex;
  }

  /** Fetch a compressed frame (kept while within the byte budget, least recently used first out). */
  blob(url: string): Promise<Blob> {
    let p = this.blobs.get(url);
    if (p) {
      this.blobs.delete(url); this.blobs.set(url, p); // touch: most recently used goes last
      return p;
    }
    p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); });
    p.then((b) => {
      if (this.blobs.get(url) !== p) return; // dropped while in flight
      this.blobSizes.set(url, b.size); this.blobBytes += b.size; this.blobCount++;
      this.trimBlobs(url);
    }, () => { this.st.fetchErrors++; this.blobs.delete(url); });
    this.blobs.set(url, p);
    return p;
  }

  /** Drop least recently used blobs until the budget holds. Never drops `keep` or a blob a decode is waiting on. */
  private trimBlobs(keep: string) {
    if (this.blobBytes <= this.blobBudget) return;
    const busy = new Set([...this.decoding].map((k) => this.urlOf(k)));
    for (const u of [...this.blobs.keys()]) {
      if (this.blobBytes <= this.blobBudget) break;
      const sz = this.blobSizes.get(u);
      if (sz === undefined || u === keep || busy.has(u)) continue;
      this.blobs.delete(u); this.blobSizes.delete(u);
      this.blobBytes -= sz; this.blobCount--;
      this.st.blobEvictions++;
    }
  }

  /** Background fetch of compressed frames (no decode), a few at a time. */
  async prefetch(urls: string[], concurrency = 4): Promise<void> {
    let i = 0;
    const worker = async () => { while (i < urls.length) { const u = urls[i++]!; try { await this.blob(u); } catch { /* counted */ } } };
    await Promise.all(Array.from({ length: concurrency }, worker));
  }

  /** True when one of the keys has failed for good (the page then offers "Try again"). */
  failedAmong(keys: string[]): boolean { return keys.some((k) => this.failed.has(k)); }

  /** Try the failed frames again, from the start. */
  retry() {
    this.failed.clear();
    this.attempts.clear();
    this.backoff.clear();
    this.pump();
  }

  /**
   * Set what is wanted, in priority order. `keep` are keys that must stay resident (on screen and the next frames of the move).
   * Starts decodes; uploads happen in upload().
   */
  request(wanted: string[], keep: Iterable<string>) {
    this.want = wanted;
    this.wantSet = new Set(wanted);
    this.rank = new Map(wanted.map((k, i) => [k, i]));
    this.keep = new Set(keep);
    // drop decoded-but-unwanted bitmaps (a retarget made them useless)
    for (const [k, b] of this.ready) if (!this.wantSet.has(k)) { b.close(); this.ready.delete(k); }
    this.pump();
  }

  /**
   * Self-healing: keys the playhead needs right now that nobody asked for (or that were dropped) go to the front of the queue.
   * Without this, one missing key froze the move for good.
   */
  ensure(keys: string[]) {
    const missing = keys.filter((k) => !this.where.has(k) && !this.decoding.has(k) && !this.ready.has(k) && !this.failed.has(k) && !this.backoff.has(k));
    if (!missing.length) return;
    this.want = [...missing, ...this.want.filter((k) => !missing.includes(k))];
    this.wantSet = new Set(this.want);
    this.rank = new Map(this.want.map((k, i) => [k, i]));
    for (const k of keys) this.keep.add(k);
    this.pump();
  }

  private pump() {
    for (const k of this.want) {
      if (this.decoding.size >= this.decodeConcurrency) break;
      if (this.where.has(k) || this.decoding.has(k) || this.ready.has(k) || this.failed.has(k) || this.backoff.has(k)) continue;
      if (this.ready.size + this.decoding.size >= this.readyCap) {
        // decoded frames waiting for a slot cost 8 MB each. If the queue is full of frames needed LATER than this one,
        // drop the latest-needed bitmap so the urgent frame can decode (otherwise a full queue of far frames deadlocks the move).
        const rk = this.rank.get(k) ?? Infinity;
        let worst: string | null = null, worstRank = -1;
        for (const rkey of this.ready.keys()) { const r = this.rank.get(rkey) ?? Infinity; if (r > worstRank) { worstRank = r; worst = rkey; } }
        if (worst === null || worstRank <= rk) break;
        this.ready.get(worst)!.close();
        this.ready.delete(worst);
      }
      this.decoding.add(k);
      const t0 = performance.now();
      this.blob(this.urlOf(k))
        .then((b) => createImageBitmap(b, { imageOrientation: "none", premultiplyAlpha: "none", colorSpaceConversion: "none" }))
        .then((bmp) => {
          this.st.decodes++;
          this.st.decodeMs += performance.now() - t0;
          if (this.wantSet.has(k) && !this.where.has(k)) this.ready.set(k, bmp); else bmp.close();
        })
        .catch(() => {
          this.st.fetchErrors++;
          const n = (this.attempts.get(k) ?? 0) + 1;
          this.attempts.set(k, n);
          if (n >= MAX_TRIES) { this.failed.add(k); return; }
          this.backoff.add(k);
          setTimeout(() => { this.backoff.delete(k); this.pump(); }, BACKOFF_MS * 2 ** (n - 1));
        })
        .finally(() => { this.decoding.delete(k); this.pump(); });
    }
  }

  /** Upload up to `budget` decoded frames, highest priority first. Returns the number uploaded. */
  upload(budget: number, maxMs = 6): number {
    if (!this.ready.size) return 0;
    const gl = this.gl;
    const start = performance.now();
    let n = 0;
    for (const k of this.want) {
      if (n >= budget || (n > 0 && performance.now() - start > maxMs)) break;
      const bmp = this.ready.get(k);
      if (!bmp) continue;
      const slot = this.freeSlot(this.rank.get(k) ?? Infinity);
      if (slot < 0) break; // every resident frame is needed sooner than this one: wait
      const s = this.slots[slot]!;
      if (s.key) { this.where.delete(s.key); this.st.evictions++; }
      const t0 = performance.now();
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      const dt = performance.now() - t0;
      this.st.uploads++;
      this.st.uploadMs += dt;
      this.st.maxUploadMs = Math.max(this.st.maxUploadMs, dt);
      bmp.close();
      this.ready.delete(k);
      s.key = k;
      s.used = ++this.clock;
      this.where.set(k, slot);
      n++;
    }
    if (n) this.pump();
    return n;
  }

  /**
   * A slot for a frame needed at want-rank r: an empty slot, else the resident frame needed LAST (not wanted at all counts as
   * never; ties by least recently used), provided it is needed later than r. Kept frames are never chosen. -1 when none qualifies.
   * (Evicting the least recently used frame instead throws out the frame needed next: the stalls seen in the first run.)
   */
  private freeSlot(r: number): number {
    let best = -1, bestRank = -1, bestUsed = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (!s.key) return i;
      if (this.keep.has(s.key)) continue;
      const rk = this.rank.get(s.key) ?? Infinity;
      if (rk > bestRank || (rk === bestRank && s.used < bestUsed)) { bestRank = rk; bestUsed = s.used; best = i; }
    }
    return best >= 0 && bestRank > r ? best : -1;
  }

  stats(): StoreStats {
    this.st.resident = this.where.size;
    this.st.decoding = this.decoding.size;
    this.st.ready = this.ready.size;
    this.st.blobs = this.blobCount;
    this.st.blobBytes = this.blobBytes;
    return { ...this.st };
  }

  dispose() {
    for (const s of this.slots) this.gl.deleteTexture(s.tex);
    for (const b of this.ready.values()) b.close();
    this.blobs.clear(); this.blobSizes.clear(); this.blobBytes = 0; this.blobCount = 0;
    this.slots = [];
    this.where.clear();
    this.ready.clear();
    this.failed.clear();
    this.backoff.clear();
  }
}
