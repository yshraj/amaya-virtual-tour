// CDN-like static server for measurements only: Brotli/gzip for text, wasm and glb (precompressed once, in memory), immutable caching for versioned assets.
// Usage: node serve_cdn.mjs DIR PORT   (127.0.0.1 only)
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
const root = path.resolve(process.argv[2]); const port = +process.argv[3];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".ktx2": "image/ktx2", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".txt", ".svg", ".wasm", ".glb"]); const cache = new Map();
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); let f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); if (!fs.existsSync(f)) { res.writeHead(404); return res.end("not found"); }
  const ext = path.extname(f); const type = TYPES[ext] ?? "application/octet-stream"; const versioned = /^\/(_next\/static|live3d)\//.test(u.pathname) && ext !== ".json";
  const h = { "Content-Type": type, "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "no-cache", "Vary": "Accept-Encoding" }; const ae = String(req.headers["accept-encoding"] ?? "");
  if (COMPRESS.has(ext)) { const enc = /\bbr\b/.test(ae) ? "br" : /\bgzip\b/.test(ae) ? "gzip" : null;
    if (enc) { const k = enc + f; if (!cache.has(k)) { const b = fs.readFileSync(f); cache.set(k, enc === "br" ? zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : zlib.gzipSync(b, { level: 9 })); } const z = cache.get(k); res.writeHead(200, { ...h, "Content-Encoding": enc, "Content-Length": z.length }); return res.end(z); } }
  const b = fs.readFileSync(f); res.writeHead(200, { ...h, "Content-Length": b.length }); res.end(b);
}).listen(port, "127.0.0.1", () => console.log(`cdn-like ${root} on http://127.0.0.1:${port}/`));
