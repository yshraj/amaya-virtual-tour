/* Content version of public/live3d: a short hash over every file name and its bytes. Any change to any file gives a new folder name. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export function live3dVersion(dir) {
  const h = createHash("sha256");
  const walk = (d, rel) => {
    for (const n of readdirSync(d).sort()) {
      if (n === ".DS_Store") continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, `${rel}${n}/`);
      else { const b = readFileSync(p); h.update(`${rel}${n}\0${b.length}\0`).update(b); }
    }
  };
  walk(dir, "");
  return `v-${h.digest("hex").slice(0, 12)}`;
}
