/*
 * P7-A1 import rule: nothing under src/lib imports from src/components (lib is the lower layer). Covers `@/components` aliases, relative
 * paths that resolve into components, static and type imports, re-exports and dynamic import().
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const SRC = resolve(__dirname, "../../../src");
const LIB = join(SRC, "lib");
const COMPONENTS = join(SRC, "components");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

/** Every module specifier in a file: import/export ... from, import("..."), require("..."). */
function specifiers(src: string): string[] {
  const out: string[] = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
  for (const m of src.matchAll(re)) out.push(m[1]!);
  return out;
}

function offenders(): string[] {
  const bad: string[] = [];
  for (const file of files(LIB)) {
    for (const spec of specifiers(readFileSync(file, "utf8"))) {
      const target = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(file), spec) : null;
      if (target && (target === COMPONENTS || target.startsWith(COMPONENTS + "/"))) {
        bad.push(`${relative(SRC, file)} -> ${spec}`);
      }
    }
  }
  return bad;
}

describe("lib must not import components (P7-A1)", () => {
  it("scans a non-empty lib tree", () => {
    expect(files(LIB).length).toBeGreaterThan(20);
  });

  it("has no lib -> components import (alias, relative, dynamic or re-export)", () => {
    expect(offenders()).toEqual([]);
  });

  it("detects each import form (self-test of the matcher)", () => {
    const sample = [
      'import { a } from "@/components/x";',
      'import type { B } from "../../components/y";',
      'export { c } from "@/components/z";',
      'const m = import("@/components/w");',
    ].join("\n");
    expect(specifiers(sample)).toEqual(["@/components/x", "../../components/y", "@/components/z", "@/components/w"]);
  });
});
