# Asset loading strategy

Based on the audit. The site already has most of the right pieces (neighbour warming, `abortWarmClips`, real-bytes loader, Meshopt + KTX2 assets, abortable viewer). The gaps are ordering, caching headers and one CPU stage.

## Tiers
1. **Critical (first visit):** HTML, JS chunks (immutable already), first still, intro clip `L_arrive.mp4` (3.45 MB; poster loads first). Nothing else until the buyer can act.
2. **Likely next (after settle, idle):** the two adjacent orbit clips and their camera/mask files. Already done. Add: the second hop toward the opposite side, but only after the adjacent clips are in.
3. **Intent-driven:** Location pull-up clip and map code on hover of Location; gallery clips on hover (the `?p7media` mode already exists and is the right shape; make it the default on slow links).
4. **Walkthrough:** `shell` and `furniture` GLB warmed while the buyer is on the plan (exists), plus `env_multi.jpg`, `nav.json`, the Basis transcoder and the **ETC1S light map (0.87 MB)**. Keep the 4.5 MB UASTC map for after entry (exists). Warm in `requestIdleCallback`, one request at a time, and abort on `view` change (exists for clips).

## Rules
- Never warm while another warm of higher likelihood is in flight: serialize the queue by rank (adjacent clips, then second hop, then Location/gallery). Today they race.
- Skip warming on Save-Data and 2G (exists). Add `effectiveType === "3g"` and `deviceMemory <= 4` to skip tiers 3 and the second hop.
- Cap warmed clip bytes held as blobs (each is 2 to 3 MB of JS-heap-adjacent memory): keep the current stop's neighbours, drop the rest. Today `loadClip` keeps every blob URL for the session.
- Walkthrough GLB bytes held in three's `Cache` are released after load (exists). Keep that.

## Caching
- Production must serve media, renders, data and walkthrough files with a real lifetime. Use the release build (content-hashed `/live3d/v-<hash>/`, already written) or `vercel.json` headers: `Cache-Control: public, max-age=31536000, immutable` on hashed paths, `public, max-age=86400, stale-while-revalidate=604800` on `/media`, `/renders`, `/data` until they are hashed.
- IndexedDB: not recommended. The files are 2 to 7 MB static assets that the HTTP cache handles; IndexedDB would add a second copy and no measured gain.

## Asset optimisation (already in place, verified)
Shell and furniture GLBs are Meshopt-compressed with KTX2 textures; transcoder is WASM. No Draco is needed. Further gains are in geometry (690k triangles, 83 draw calls: candidate for merging static meshes) and in baking the runtime repairs into the GLB (roadmap R1). Instancing and LOD were not evaluated against measurements and are not recommended before R1 and R3.

## Workers
Not recommended yet. The one proven bottleneck was algorithmic (F1) and is fixed on the main thread. Moving repairs to a worker would need geometry transfer for 90 meshes and does not address shader compilation or PMREM, which need the GL context. OffscreenCanvas would not help either: the viewer needs DOM events and the same GL context.
