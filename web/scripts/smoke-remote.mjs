#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { live3dVersion } from "./live3d-version.mjs";
/*
 * Post-deployment smoke test. Read-only: it only sends GET and HEAD requests to the address you give it, and writes nothing.
 *
 *   npm run smoke:remote -- https://example.com            fetch checks (about 5 s)
 *   npm run smoke:remote -- https://example.com --browser  plus a short real-browser pass (needs the Playwright Chromium already installed)
 *   npm run smoke:remote -- http://127.0.0.1:4183          the same checks against a local build (npm run serve-style static server)
 *
 * Checks: the pages load; the data and picture files the first screen needs are there with the right type; video seeking works (HTTP Range
 * returns 206); the model, texture and WebAssembly files used by live 3D are served with usable content types; developer routes and files are
 * absent; indexing is still off (robots.txt and the meta tag) unless --expect-indexing is given; security headers are reported (warn, not fail,
 * because a static host sets them, not this repository). Exit code 1 on any failure.
 */
const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) { console.error("usage: smoke-remote.mjs <https://address> [--browser] [--expect-indexing]"); process.exit(2); }
const browser = process.argv.includes("--browser"), expectIndexing = process.argv.includes("--expect-indexing");
let fail = 0, warn = 0;
const ok = (m) => console.log(`  ok    ${m}`);
const bad = (m) => { fail++; console.error(`  FAIL  ${m}`); };
const note = (m) => { warn++; console.warn(`  warn  ${m}`); };
const get = (path, init) => fetch(base + path, { redirect: "follow", ...init });

async function main() {
  console.log(`smoke: ${base}`);

  // pages
  for (const p of ["/", "/story/"]) {
    const r = await get(p), t = await r.text();
    r.status === 200 && /<title>/i.test(t) ? ok(`${p} loads (${t.length} bytes)`) : bad(`${p} -> ${r.status}`);
    if (p === "/") {
      const robots = /<meta[^>]+name="robots"[^>]+content="([^"]*)"/i.exec(t)?.[1] ?? "";
      const noindex = /noindex/.test(robots);
      expectIndexing ? (noindex ? bad("page still says noindex") : ok("page is indexable (as expected)")) : (noindex ? ok("page says noindex (indexing not approved yet)") : bad("page is indexable but indexing is not approved"));
      /localhost|127\.0\.0\.1/.test(t) && base.startsWith("https://") ? bad("page text mentions a local address") : ok("no local address in the page");
    }
  }
  const nf = await get("/definitely-not-a-page/"); nf.status === 404 ? ok("unknown address returns 404") : bad(`unknown address -> ${nf.status}`);
  const rob = await get("/robots.txt"), rt = rob.ok ? await rob.text() : "";
  rob.ok ? (expectIndexing || /Disallow:\s*\/\s*$/m.test(rt) ? ok("robots.txt present") : bad("robots.txt does not disallow the site")) : (expectIndexing ? note("no robots.txt") : bad("robots.txt missing (indexing must be disallowed explicitly)"));

  // data and the first screen
  for (const p of ["/data/shots.json", "/data/amaya_units.json", "/data/contact.json", "/data/tours/simplex2.json", "/data/walk-simplex.json"]) {
    const r = await get(p); r.ok ? ok(`${p} ${r.status}`) : bad(`${p} -> ${r.status}`);
    if (r.ok && !/json/.test(r.headers.get("content-type") ?? "")) note(`${p} content-type is ${r.headers.get("content-type")}`);
  }
  for (const p of ["/renders/H1d_1600.webp", "/renders/H1d_id.png", "/media/arrive/L_arrive.mp4"]) { const r = await get(p, { method: "HEAD" }); r.ok ? ok(`${p} ${r.status}`) : bad(`${p} -> ${r.status}`); }

  // video seeking needs HTTP Range
  const rr = await get("/media/arrive/L_arrive.mp4", { headers: { Range: "bytes=0-1023" } });
  rr.status === 206 && /^bytes 0-1023\//.test(rr.headers.get("content-range") ?? "") ? ok("Range request returns 206 (video scrubbing works)") : bad(`Range request -> ${rr.status} (the host must support HTTP Range for .mp4)`);

  // live 3D files and their types
  const types = { "/live3d/simplex_v2_shell_ktx2.glb": /gltf|octet/, "/live3d/simplex_v2_furn_ktx2.glb": /gltf|octet/, "/live3d/lm2_etc1s.ktx2": /ktx2|octet/, "/live3d/basis/basis_transcoder.wasm": /wasm/, "/live3d/nav.json": /json/ };
  // the release build serves the walk's files from a folder named after their content (scripts/live3d-version.mjs)
  const l3 = live3dVersion(fileURLToPath(new URL("../public/live3d", import.meta.url)));
  for (const [plain, re] of Object.entries(types)) {
    const p = plain.replace("/live3d/", `/live3d/${l3}/`);
    const r = await get(p, { method: "HEAD" });
    if (r.ok) /immutable/.test(r.headers.get("cache-control") ?? "") ? ok(`${p} is cached as immutable`) : note(`${p} has no immutable cache-control (see CACHING.md)`); const t = r.headers.get("content-type") ?? "";
    !r.ok ? bad(`${p} -> ${r.status}`) : re.test(t) ? ok(`${p} (${t})`) : (p.endsWith(".wasm") ? bad(`${p} served as ${t}: browsers refuse to compile WebAssembly without application/wasm`) : note(`${p} served as ${t}`));
  }

  // nothing developer-only
  for (const p of ["/dev/live3d/", "/dev/regtest/", "/live/views/", "/media/walk_p7/dev/walk-dev.json", "/models/amaya_web.glb", "/live3d/simplex_v0.glb"]) {
    const r = await get(p, { method: "HEAD" }); r.status === 404 ? ok(`${p} absent`) : bad(`${p} is reachable (${r.status}) but must not ship`);
  }

  // headers (reported only)
  const h = (await get("/")).headers;
  for (const [k, why] of [["content-security-policy", "script injection"], ["x-content-type-options", "type sniffing"], ["referrer-policy", "referrer leakage"], ["strict-transport-security", "downgrade to http (https only)"]]) {
    if (k === "strict-transport-security" && !base.startsWith("https://")) continue;
    h.get(k) ? ok(`header ${k}`) : note(`header ${k} not set (${why}); set it on the host`);
  }
  const cc = (await get("/data/shots.json")).headers.get("cache-control"); cc ? ok(`cache-control on data: ${cc}`) : note("no cache-control on /data (set a short cache or revalidation)");

  if (browser) await browserPass();
  console.log(`\nsmoke ${fail ? "FAILED" : "passed"}: ${fail} failure(s), ${warn} warning(s)`);
  process.exit(fail ? 1 : 0);
}

async function browserPass() {
  console.log("browser pass (Chromium, 1440x900)");
  let chromium;
  try { ({ chromium } = await import("@playwright/test")); } catch { return note("@playwright/test not installed: browser pass skipped"); }
  let b;
  for (const opts of [{ channel: "chrome" }, {}]) { try { b = await chromium.launch(opts); break; } catch { /* try the next browser */ } }
  if (!b) return note("no Chrome or Playwright Chromium could start: browser pass skipped");
  try {
    const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors = [], foreign = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("request", (r) => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) foreign.push(r.url()); });
    await page.goto(`${base}/?tower=A`, { waitUntil: "load" });
    await page.getByTestId("still").first().waitFor({ timeout: 30000 });
    ok("home screen shows the picture");
    await page.goto(`${base}/story/`, { waitUntil: "load" });
    const form = page.getByRole("form", { name: "Enquire" });
    await form.getByRole("button", { name: "Prepare my message" }).click();
    (await form.textContent())?.includes("Enter your name.") ? ok("story enquiry validates") : bad("story enquiry did not validate");
    errors.length ? bad(`console errors: ${errors.slice(0, 3).join(" | ")}`) : ok("no console errors");
    foreign.length ? bad(`requests to other hosts: ${foreign.slice(0, 3).join(", ")}`) : ok("no requests to other hosts");
  } catch (e) { bad(`browser pass: ${String(e.message).split("\n")[0]}`); }
  finally { await b.close(); }
}

main().catch((e) => { console.error(e); process.exit(1); });
