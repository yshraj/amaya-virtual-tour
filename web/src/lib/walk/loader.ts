// P7-D4: manifest and segment loading. fetch -> blob URL (the loadClip pattern in hero/orbit.ts), so no Range requests
// are needed. The blob cache is bounded and revokes what it evicts.
import { parseWalkManifest, type WalkManifest } from "./schema";

export async function fetchManifest(url: string, fetchFn: typeof fetch = fetch): Promise<WalkManifest> {
  const r = await fetchFn(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`walk manifest ${url}: HTTP ${r.status}`);
  let json: unknown;
  try { json = await r.json(); } catch { throw new Error(`walk manifest ${url}: not JSON`); }
  return parseWalkManifest(json);
}

export class BlobCache {
  private entries = new Map<string, Promise<string>>();
  private order: string[] = [];

  constructor(
    // arrow wrapper: a bare `fetch` called as a method of this class throws 'Illegal invocation' in browsers
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
    private readonly cap = 3,
    private readonly makeUrl: (b: Blob) => string = (b) => URL.createObjectURL(b),
    private readonly revoke: (u: string) => void = (u) => URL.revokeObjectURL(u),
  ) {}

  get size() { return this.order.length; }

  load(url: string): Promise<string> {
    const hit = this.entries.get(url);
    if (hit) return hit;
    const p = this.fetchFn(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.blob();
    }).then((b) => this.makeUrl(b));
    this.entries.set(url, p);
    this.order.push(url);
    p.catch(() => this.drop(url));
    while (this.order.length > this.cap) this.drop(this.order[0]!);
    return p;
  }

  private drop(url: string) {
    const p = this.entries.get(url);
    this.entries.delete(url);
    this.order = this.order.filter((u) => u !== url);
    p?.then((blobUrl) => this.revoke(blobUrl), () => undefined);
  }

  releaseAll() {
    for (const u of [...this.order]) this.drop(u);
  }
}
