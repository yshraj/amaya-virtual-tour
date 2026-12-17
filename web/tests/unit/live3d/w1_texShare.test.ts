import { describe, expect, it } from "vitest";
import { createReleaser, ownerCount, registerTextureOwner, textureHasData, type TexLike } from "@/lib/live3d/w1_texShare";

const tex = (compressed: boolean): TexLike & { disposed: number } => {
  const t = { isTexture: true, isCompressedTexture: compressed, disposed: 0, mipmaps: [1, 2], source: { data: {} }, image: {}, dispose() { t.disposed++; } };
  return t;
};

describe("w1_texShare", () => {
  it("never wipes the CPU data of a compressed texture", () => {
    const t = tex(true); const rel = createReleaser();
    expect(rel(t)).toBe(true);
    expect(t.disposed).toBe(1); expect(t.mipmaps).toHaveLength(2); expect(t.source!.data).not.toBeNull();
  });
  it("wipes a private plain texture", () => {
    const t = tex(false); createReleaser()(t);
    expect(t.mipmaps).toHaveLength(0); expect(t.source!.data).toBeNull();
  });
  it("leaves a texture another live viewer holds completely alone", () => {
    const t = tex(true), plain = tex(false);
    const off = registerTextureOwner(() => [t, plain]);
    const rel = createReleaser();
    expect(rel(t)).toBe(false); expect(rel(plain)).toBe(false);
    expect(t.disposed).toBe(0); expect(plain.disposed).toBe(0);
    off(); expect(ownerCount()).toBe(0);
    expect(createReleaser()(t)).toBe(true);
  });
  it("frees each texture once and ignores non-textures", () => {
    const t = tex(false); const rel = createReleaser();
    rel(t); rel(t); rel(null); rel({});
    expect(t.disposed).toBe(1);
  });
  it("tells whether a texture has pixels", () => {
    expect(textureHasData(null)).toBe(false);
    expect(textureHasData({ ...tex(true), image: null })).toBe(false);
    expect(textureHasData({ ...tex(true), mipmaps: [] })).toBe(false);
    expect(textureHasData(tex(true))).toBe(true);
    expect(textureHasData({ ...tex(false), mipmaps: [] })).toBe(true);
  });
});
