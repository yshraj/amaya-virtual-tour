# AMAYA release runbook (2026-12-07)

Written for the owner and whoever operates the deployment. Everything here is local until you decide otherwise: this repository's rule (CLAUDE.md) forbids upload, push and deploy, so step 7 onward needs you to change that rule for the specific upload first. Nothing has been deployed.

## 1. What the release is

A static export of `web/` (Next.js 16, `output: "export"`, trailing slashes) plus about 2,200 media files that live outside git in `web/public`. The buyer build is `npm run build:release` and writes `web/out-release/` (about 282 MB, 2,219 files). It is built with every flag explicit, contains no developer routes, hooks or URL parameters, hides the unapproved duplex walkthroughs, hides the "Walk in 3D" button (the address `?walk=live` still works), and says `noindex`.

## 2. Fresh checkout, step by step

1. Check out the approved commit. Use Node from `web/.nvmrc` (26.13.1) and npm 11.
2. `cd web && npm ci` (downloads packages; on a machine without the npm cache this needs network access, so approve it first).
3. Put the staged media into `web/public`. They are not in git. Restore them from the backup folder: `node scripts/release.mjs restore <backup-folder>`.
4. `npm run release:verify` checks every required file against `web/release/assets.manifest.json` (existence, size, SHA-256). It stops with a list of missing or changed files. `--fast` checks sizes only. Add `--duplex` only if duplex is enabled.
5. `npm run build:release`. It re-checks Node and assets, builds, prunes unused media from the export (never from `public/`) and restores `tsconfig.json`.
6. `node scripts/serve-static.mjs out-release` (set `PORT=`), then `npm run smoke:remote -- http://127.0.0.1:<port> --browser` to rehearse the smoke test locally.
7. Upload the contents of `web/out-release/` to the host (needs your approval).
8. `npm run smoke:remote -- https://<your-address> --browser`. It sends only GET and HEAD requests.

After any media change run `npm run release:manifest` and commit the new manifest.

## 3. Configuration

| Setting | Where | Default in the release build |
|---|---|---|
| WhatsApp number and sales email | `web/public/data/contact.json`, read at run time, no rebuild | both `null` (placeholder) |
| Walkthrough default, exterior player, plan aerial | build flags, see `scripts/build-release.mjs` | 1, 0, 0 |
| Duplex walkthroughs | `NEXT_PUBLIC_AMAYA_DUPLEX_TOUR` | 0 (hidden; plan and card stay) |
| "Walk in 3D" button | `NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON` | 0 |
| Indexing | `NEXT_PUBLIC_AMAYA_INDEXING` | 0 (`noindex` on every page, `robots.txt` disallows) |
| Public address (canonical, Open Graph, sitemap) | `NEXT_PUBLIC_AMAYA_SITE_URL` | empty |

Filling in contacts: edit `contact.json` and replace the two `null` values. WhatsApp: any format with country code, for example `"+91 98765 43210"`; it is accepted only when it has 8 to 15 digits. Email: a normal address. A value that fails validation is treated as missing, so a typo never becomes a broken link. While a value is missing the enquiry panel and the `/story` form tell the buyer the route is being added, render no link for it, and offer "Copy message". Nothing is sent from the site and nothing is stored. Do not enter a number or address that is not confirmed.

Enabling indexing later: only after promoter, RERA and counsel conditions (O-13) are met. Rebuild with `NEXT_PUBLIC_AMAYA_INDEXING=1 NEXT_PUBLIC_AMAYA_SITE_URL=https://<address>`, then `smoke:remote ... --expect-indexing`.

## 4. Developer-only features

Developer aids (debug hooks such as `window.__liveWalk`, the live 3D variant parameters `m`, `t`, `lm`, `aoi`, `tm`, `env`, `ex`, `grade`, `doors`, `fx`, the `?debug=transitions` overlay, the `?tour=n5` legacy tour, p7 experiment flags, and the `/dev/*` pages) exist only in builds made with `AMAYA_DEV_PAGES=1` (`npm run build:test`, used by the end-to-end tests). They are compiled out of the buyer build, not just hidden. The unshipped live 3D model variants are in `visual-test/phase8/live3d/variants_unshipped/`; to use them copy a file into `web/public/live3d/` and open a developer build with the matching parameter.

## 5. Hosting requirements

- Static hosting with trailing-slash URLs and a 404 response for unknown paths.
- HTTP Range (206) for `.mp4`; otherwise walk films cannot be scrubbed.
- Content types: `.glb` model/gltf-binary, `.ktx2` image/ktx2, `.wasm` application/wasm, `.mjs` text/javascript, `.webp`, `.mp4`, `.json`.
- HTTPS (the Copy message button needs a secure origin).
- Cache: `/_next/static/*` one year immutable. `/media`, `/renders`, `/live3d`, `/data` are not content-hashed, so use a short cache or revalidation.
- Headers: `Content-Security-Policy` (default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self'; worker-src 'self' blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' because the export carries inline bootstrap scripts; style-src 'self' 'unsafe-inline'; font-src 'self'), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a minimal `Permissions-Policy`, and HSTS. The smoke test warns when these are missing. The CSP above has not been tested against a real host; test it in report-only mode first.
- No environment variables are needed at run time.

## 6. Rollback (replaces the deleted `web/out-v1`)

`web/out-v1`, the previous rollback build, was deleted by me on 2026-12-07 during cleanup and cannot be recovered byte for byte. Do not treat any current folder as that build.

Replacement, in place of the missing build, needing your approval for the first two items:
1. Local annotated tag on the approved release commit, for example `release-20261207` (changes Git state).
2. A tarball of the exact `out-release/` that is uploaded, kept outside the project folder (a second disk is best), with its SHA-256 written beside it.
3. Already available: the checksum manifest, and `npm run release:backup <folder>` for a copy of every staged media file. Run it before anything else: today `web/public/media` and `web/public/renders` exist only on this Mac.

Rolling back: keep the previous deployment on the host and switch back to it; if the host cannot, upload the saved tarball's contents. Rehearse once.

## 7. After deployment

`npm run smoke:remote -- https://<address> --browser` covers: pages load, `noindex`, `robots.txt`, data files, picture and film files, Range 206, live 3D file types, developer paths absent (404), security headers, no console errors, no requests to other hosts, story form validation. Then check by hand on one desktop and one phone: select tower, floor and home; walk a simplex home; reload a deep link; confirm Enquire shows the pending note until contacts are filled in.

## 8. Not done, and why

Phone and other-browser testing, minimum-hardware live 3D bench, usability sessions, legal and RERA content, a host and its headers, and any render fix (see NIGHT_RENDER_QUEUE.md). See OWNER_DECISIONS_2026-12.md for the questions behind each.


---

## Status update 2026-12-09 (appended; the text above is kept as written)

Corrections found by the 2026-12-09 completion survey (see `docs/amaya-completion-2026-12-09/REGISTER.md`):
- The "Walk in 3D" button is no longer hidden by default: `NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON` defaults to on in `scripts/build-release.mjs`, and desktop opens live 3D by default (owner decision 2026-12-08, commit 25186d3). Phones keep the panorama.
- Duplex walkthroughs stay hidden (`NEXT_PUBLIC_AMAYA_DUPLEX_TOUR` off).
- Done since this runbook was written: global error boundary (`error.tsx`, `global-error.tsx`), skip link and safe-area insets, test hooks gated by `NEXT_PUBLIC_AMAYA_DEV_HOOKS` (only set by `AMAYA_DEV_PAGES=1`; `build-release.mjs` removes it), `robots.ts`/`sitemap.ts` with indexing off, `.nvmrc` and `build:release`, the `/story` hand-off, the area-copy fix.
- New optional features on the 2026-12-09 branch: presenter mode (Views menu, `?presenter=loop`) and the sun-direction illustration on the plan sheet.
