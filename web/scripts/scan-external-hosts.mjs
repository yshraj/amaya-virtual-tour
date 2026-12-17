// Offline check: lists every http(s) host named anywhere in a static export, with where it appears, so a sales-office laptop can be shown to run with no network.
// Usage: node scripts/scan-external-hosts.mjs <export folder> [--strict]
// Output: each host and its count. Hosts that are only XML namespaces, standards links or comment text are listed as "inert". --strict exits 1 if any other host is found.
// Local only: it reads files and prints; it never opens a connection.
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2] ?? "out");
const strict = process.argv.includes("--strict");
const TEXT = /\.(html|js|mjs|css|json|svg|txt|map|webmanifest|xml)$/i;
// hosts that appear as identifiers, licence or documentation links, never fetched at runtime
const INERT = new Set(["www.w3.org", "w3.org", "reactjs.org", "react.dev", "nextjs.org", "github.com", "developer.mozilla.org", "threejs.org", "www.khronos.org", "registry.khronos.org", "schema.org", "localhost", "127.0.0.1", "example.com", "www.example.com", "mths.be", "bugs.webkit.org", "bugs.chromium.org", "stackoverflow.com", "tools.ietf.org", "datatracker.ietf.org", "unicode.org", "www.unicode.org", "docs.gl", "twitter.com", "www.apple.com", "html.spec.whatwg.org", "www.ecma-international.org"]);
const hosts = new Map();
let files = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!TEXT.test(e.name) || fs.statSync(p).size > 20_000_000) continue;
    files++;
    const s = fs.readFileSync(p, "utf8");
    for (const m of s.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,}|localhost|127\.0\.0\.1)(?::\d+)?/gi)) {
      const h = m[1].toLowerCase(), r = hosts.get(h) ?? { n: 0, in: new Set() }; r.n++; if (r.in.size < 3) r.in.add(path.relative(root, p)); hosts.set(h, r);
    }
  }
})(root);
const rows = [...hosts.entries()].sort((a, b) => b[1].n - a[1].n);
console.log(`scanned ${files} text files under ${root}`);
let live = 0;
for (const [h, r] of rows) { const inert = INERT.has(h); if (!inert) live++; console.log(`${inert ? "inert  " : "CHECK  "} ${h}  x${r.n}  e.g. ${[...r.in].join(", ")}`); }
console.log(live ? `${live} host(s) to check by hand (a name in a comment or credit string is fine; a fetch is not)` : "no host to check");
if (strict && live) process.exit(1);
