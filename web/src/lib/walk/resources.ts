// P7-D4: bounded resources. Pure TypeScript; the bitmap type is generic so tests can use fakes.

export interface Closable { close(): void }

/** Frame ring for bitmap mode: at most `capacity` frames, the ones farthest from the playhead are closed first. */
export class FrameRing<T extends Closable> {
  private frames = new Map<number, T>();
  private evicted = 0;
  private maxSeen = 0;

  constructor(readonly capacity = 12) {
    if (capacity < 1 || capacity > 12) throw new Error(`FrameRing capacity must be 1..12 (got ${capacity})`);
  }

  get size() { return this.frames.size; }
  get closedCount() { return this.evicted; }
  get peakSize() { return this.maxSeen; }

  has(frame: number) { return this.frames.has(frame); }
  get(frame: number): T | undefined { return this.frames.get(frame); }

  /** Stores a frame. Evicts (and closes) the frames farthest from `playhead` first, so the ring never exceeds capacity. */
  put(frame: number, bitmap: T, playhead: number): void {
    const prev = this.frames.get(frame);
    if (prev) { prev.close(); this.evicted++; this.frames.delete(frame); }
    while (this.frames.size >= this.capacity) {
      let far = -1;
      for (const k of this.frames.keys()) if (far < 0 || Math.abs(k - playhead) > Math.abs(far - playhead)) far = k;
      const victim = this.frames.get(far)!;
      this.frames.delete(far);
      victim.close();
      this.evicted++;
    }
    this.frames.set(frame, bitmap);
    this.maxSeen = Math.max(this.maxSeen, this.frames.size);
  }

  /** Closes everything (stop, hidden tab, segment switch). */
  releaseAll(): void {
    for (const f of this.frames.values()) { f.close(); this.evicted++; }
    this.frames.clear();
  }
}

/** Live decoders (video elements with media attached). The brief caps this at 2 (current + next). */
export class DecoderBudget {
  private live = new Set<string>();
  private refused = 0;
  constructor(readonly max = 2) {}

  get count() { return this.live.size; }
  get refusals() { return this.refused; }

  acquire(id: string): boolean {
    if (this.live.has(id)) return true;
    if (this.live.size >= this.max) { this.refused++; return false; }
    this.live.add(id);
    return true;
  }

  release(id: string): void { this.live.delete(id); }

  releaseAll(): void { this.live.clear(); }
}
