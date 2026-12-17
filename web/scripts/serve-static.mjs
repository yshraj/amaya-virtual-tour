// Minimal static server for the exported site (out/). No dependencies, no logging to anywhere but stdout.
// Default: 127.0.0.1 only. LAN phone testing (decision D-11) needs an explicit --lan flag and binds to the
// machine's private LAN address only (never 0.0.0.0, never a public interface).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { parseRange } from "./serve-range.mjs";

const args = process.argv.slice(2);
const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? "out");
const port = Number(process.env.PORT ?? 4173);
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
let host = "127.0.0.1";
if (args.includes("--lan")) {
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal && PRIVATE.test(i.address));
  if (!lan) { console.error("No private LAN IPv4 address found; refusing to bind."); process.exit(1); }
  host = lan.address;
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
  ".glb": "model/gltf-binary", ".ktx2": "image/ktx2", ".woff2": "font/woff2", ".txt": "text/plain", ".ico": "image/x-icon",
  // R3B-02: stair films and the other media the walkthrough loads (video needs its own type; a browser may refuse octet-stream)
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".gif": "image/gif", ".wasm": "application/wasm",
  ".bin": "application/octet-stream", ".hdr": "application/octet-stream", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg",
  ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };
http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  // A malformed escape (for example "%E0%A4%A") throws in decodeURIComponent; that must not take the whole server down.
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end("bad request"); return; }
  let file = path.normalize(path.join(root, pathname));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  // WP-X2 (X1-01): an unknown URL gets the exported 404 page with status 404 (not a bare text), when the build has one.
  if (!fs.existsSync(file)) {
    const notFound = path.join(root, "404.html");
    if (fs.existsSync(notFound) && !/\.[a-z0-9]+$/i.test(url.pathname)) {
      const size = fs.statSync(notFound).size;
      res.writeHead(404, { "Content-Type": TYPES[".html"], "Content-Length": size, "Cache-Control": "no-store" });
      fs.createReadStream(notFound).pipe(res);
      return;
    }
    res.writeHead(404).end("not found"); return;
  }
  const type = TYPES[path.extname(file)] ?? "application/octet-stream";
  const size = fs.statSync(file).size;
  // R3B-02: single byte ranges (video seeking and partial loads); a multi-range or bad range gets the whole file
  // The rules live in scripts/serve-range.mjs (unit-tested in tests/unit/p7/serve-range.test.ts).
  const range = parseRange(req.headers.range, size);
  if (range.kind === "unsatisfiable") { res.writeHead(416, { "Content-Range": `bytes */${size}` }).end(); return; }
  if (range.kind === "partial") {
    const { start, end } = range;
    res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes", "Cache-Control": "no-store" });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  // WP-X2 (perf): Next's _next/static chunks and CSS carry a content hash in the file name, so they can be cached for a year. Everything
  // else (media, tiles, JSON, HTML) stays no-store: those names are not hashed and the data changes between builds.
  // 2026-12-12: the release build's live-walk folder (/live3d/v-<content hash>/) is immutable for the same reason
  const hashed = url.pathname.startsWith("/_next/static/") || /^\/live3d\/v-[0-9a-f]{12}\//.test(url.pathname);
  const cache = hashed ? "public, max-age=31536000, immutable" : "no-store";
  // WP-X2 (perf): text responses (JSON data, JS, CSS, HTML) are gzipped on the fly when the browser accepts it. The bytes on the wire fall
  // by about 4-5x (the Location data is 1.5 MB uncompressed); the content is unchanged. Media stays identity (already compressed).
  const textual = /^(text\/|application\/(json|javascript))/.test(type);
  if (textual && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) {
    res.writeHead(200, { "Content-Type": type, "Content-Encoding": "gzip", "Vary": "Accept-Encoding", "Accept-Ranges": "bytes", "Cache-Control": cache });
    fs.createReadStream(file).pipe(zlib.createGzip({ level: 6 })).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes", "Cache-Control": cache });
  fs.createReadStream(file).pipe(res);
}).listen(port, host, () => console.log(`serving ${root} on http://${host}:${port}/`));
