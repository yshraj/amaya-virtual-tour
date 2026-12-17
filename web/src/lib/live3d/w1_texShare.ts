/*
 * W1 (audit E): textures that two live viewers can hold at once.
 *
 * three's KTX2Loader keeps a module-level task cache keyed by the file's buffer, and three's Cache (turned on by the warm-up) hands the same buffer to every
 * FileLoader, so two viewers that load the same .ktx2 receive the SAME CompressedTexture object. Disposing one viewer used to wipe that texture's CPU data
 * (mipmaps and source.data), blanking it under the other viewer ("Texture marked for update but no image data found", probes captured black).
 *
 * Rules here:
 *  - a compressed (KTX2) texture is never wiped on the CPU side: its payload is released when the garbage collector drops the loader's buffer;
 *  - a texture another live viewer still holds is not even disposed (its GPU copy belongs to that viewer);
 *  - everything else (canvas, PMREM, decoded images) is private to one viewer and is freed completely, as before.
 */
export interface TexLike { isTexture?: boolean; isCompressedTexture?: boolean; dispose(): void; mipmaps?: unknown[]; source?: { data: unknown } | null; image?: unknown }

const owners = new Set<() => Iterable<TexLike>>();

/** A viewer registers a function that lists every texture it currently holds. Returns the function that unregisters it (call it first in dispose). */
export function registerTextureOwner(collect: () => Iterable<TexLike>): () => void {
  owners.add(collect);
  return () => { owners.delete(collect); };
}

/** Number of live owners (test aid). */
export function ownerCount(): number { return owners.size; }

/** A releaser for one dispose pass: it asks the other live viewers once what they hold, then frees only what is safe to free. */
export function createReleaser(): (t: unknown) => boolean {
  let others: Set<TexLike> | null = null;
  const seen = new Set<unknown>();
  const heldElsewhere = (t: TexLike) => {
    if (!others) { others = new Set(); for (const c of owners) { try { for (const x of c()) others.add(x); } catch { /* an owner that is half disposed holds nothing */ } } }
    return others.has(t);
  };
  return (raw: unknown): boolean => {
    const t = raw as TexLike | null | undefined;
    if (!t || !t.isTexture || seen.has(t)) return false;
    seen.add(t);
    if (heldElsewhere(t)) return false;                    // another viewer still renders with it
    t.dispose();                                           // the GPU copy
    if (t.isCompressedTexture) return true;                // shared by the loader's cache: keep the CPU copy
    if (t.mipmaps) t.mipmaps = [];
    if (t.source) t.source.data = null;                    // the CPU copy of the pixels
    return true;
  };
}

/** True when a texture has pixels to upload (a compressed one also needs its mip levels). */
export function textureHasData(t: TexLike | null | undefined): boolean {
  if (!t || t.image == null) return false;
  if (t.isCompressedTexture) return (t.mipmaps?.length ?? 0) > 0;
  return true;
}
