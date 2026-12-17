import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CONTACT, addContactShadow, contactAlpha } from "@/lib/live3d/contactShadow";
import { ART, hangArtwork } from "@/lib/live3d/artwork";
import { STRAY_BOARD, clipStrayBoard, uncoveredParts } from "@/lib/live3d/ceilingFix";
import { openEnsuiteDoor } from "@/lib/live3d/ensuiteDoor";
import { NICHE, openShowerNiche } from "@/lib/live3d/showerNiche";

const mesh = (geo: THREE.BufferGeometry, name: string) => new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name }));

describe("contact shadow under a door leaf", () => {
  it("is darkest under the leaf, fades and reaches zero at the quad edge", () => {
    expect(contactAlpha(0)).toBeCloseTo(CONTACT.strength);
    expect(contactAlpha(0.03)).toBeLessThan(contactAlpha(0.01));
    expect(contactAlpha(CONTACT.reach)).toBe(0);
  });
  it("is a child of the hinge group, on the floor, covers the leaf only and is never a click target", () => {
    const group = new THREE.Group(), leaf = mesh(new THREE.BoxGeometry(0.05, 2.4, 0.9).translate(0.03, 1.2, 0.45), "oak_vx"), pull = mesh(new THREE.BoxGeometry(0.2, 1, 0.02).translate(0.1, 1, 0.8), "bronze");
    group.add(leaf, pull);
    const q = addContactShadow(group, (m) => (m.material as THREE.Material).name.startsWith("oak"))!;
    expect(q.parent).toBe(group);
    expect(q.position.y).toBe(CONTACT.y);
    q.geometry.computeBoundingBox();
    expect(q.geometry.boundingBox!.max.x - q.geometry.boundingBox!.min.x).toBeCloseTo(0.05 + 2 * CONTACT.reach);
    expect((q.material as THREE.MeshBasicMaterial).depthWrite).toBe(false);
    const hits: THREE.Intersection[] = []; q.raycast(new THREE.Raycaster(), hits); expect(hits).toEqual([]);
  });
  it("adds nothing when there is no leaf on the floor", () => {
    const group = new THREE.Group(); group.add(mesh(new THREE.BoxGeometry(0.05, 1, 0.9).translate(0, 2, 0), "oak_vx"));
    expect(addContactShadow(group, () => true)).toBeNull();
  });
});

describe("runtime geometry fixes", () => {
  it("the artwork maps the canvas rectangle to 0..1", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, ART.z0, -ART.y0, 0, ART.z1, -ART.y1, 0, ART.z0, -ART.y1], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(6), 2));
    const root = new THREE.Group(); root.add(mesh(g, "art"));
    expect(hangArtwork(root, new THREE.Texture())).toBe(1);
    expect(Array.from(g.attributes.uv!.array as Float32Array)).toEqual([0, 0, 1, 1, 1, 0].map((v) => expect.closeTo(v, 5)));
  });
  it("the stray ceiling board is removed and the rest of the ceiling stays", () => {
    const h = (STRAY_BOARD.h[0]! + STRAY_BOARD.h[1]!) / 2, { x0, x1 } = STRAY_BOARD;
    const tri = (a: number, b: number) => [a, h, -0.2, b, h, -0.2, b, h, -1.2];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...tri(x0, x1), ...tri(1, 2)], 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    const m = mesh(g, "ceiling_paint");
    clipStrayBoard(m);
    const left = Array.from(m.geometry.index!.array);
    expect(left).toEqual([3, 4, 5]);
  });
  it("the part of the stray board left in the vestibule is dropped where the vestibule's own ceiling already lies on that plane (no z-fighting)", () => {
    const h = STRAY_BOARD.h[0]! + 0.005, { x0, x1, y1 } = STRAY_BOARD;
    // world z = -plan y. Board: one quad from plan y 0 to 3.7, facing down. Vestibule ceiling: plan y 2.6 to 4.7 on the same plane, facing down.
    const quad = (ya: number, yb: number) => [x0, h, -ya, x1, h, -ya, x1, h, -yb, x0, h, -yb];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...quad(0, 3.7), ...quad(2.6, 4.7)], 3));
    g.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]);   // clockwise from above = facing down
    const m = mesh(g, "ceiling_paint");
    const rest = clipStrayBoard(m)!;
    expect(Array.from(m.geometry.index!.array)).toEqual([4, 6, 5, 4, 7, 6]);   // the vestibule ceiling stays
    // only the strip between y1 and the vestibule ceiling's edge (2.45..2.6) is kept: nothing left lies over the vestibule ceiling
    const p = rest.geometry.attributes.position as THREE.BufferAttribute, ys = Array.from({ length: p.count }, (_, i) => -p.getZ(i));
    expect(Math.min(...ys)).toBeCloseTo(y1, 4);
    expect(Math.max(...ys)).toBeCloseTo(2.6, 3);   // within the 0.3 mm the coverage test allows
  });
  it("uncoveredParts: many faces far from a piece leave its area intact; a face over it removes that part (perf: far faces are skipped)", () => {
    const h = 2.86, V = THREE.Vector3, area = (parts: number[][][]) => parts.reduce((a, t) => a + Math.abs((t[1]![0]! - t[0]![0]!) * (t[2]![2]! - t[0]![2]!) - (t[2]![0]! - t[0]![0]!) * (t[1]![2]! - t[0]![2]!)) / 2, 0);
    const tri = [[0, h, 0], [1, h, 0], [0, h, -1]];                       // facing up when v1-v0 x v2-v0 has +y: here (1,0,0)x(0,0,-1) = (0,1,0)
    const far = Array.from({ length: 500 }, (_, i) => [new V(10 + i, h, 0), new V(11 + i, h, 0), new V(10 + i, h, -1)]);
    expect(area(uncoveredParts(tri, far))).toBeCloseTo(0.5, 6);
    const over = [new V(-1, h, 1), new V(3, h, 1), new V(-1, h, -3)];     // same facing, covers the whole piece
    expect(uncoveredParts(tri, [...far, over])).toEqual([]);
  });
  it("the en-suite door does nothing to a model it does not recognise", () => {
    const root = new THREE.Group(); root.add(mesh(new THREE.BoxGeometry(1, 1, 1), "plaster"));
    expect(openEnsuiteDoor(root)).toBe(false);
    expect(root.children.length).toBe(1);
  });
  it("the shower niche's black box becomes a recess: wall opened, marble back, bronze lining and shelf lip", () => {
    const { wall, front, y0, y1, z0, z1, depth } = NICHE;
    const box = new THREE.BoxGeometry(front - wall, z1 - z0, y1 - y0).translate((wall + front) / 2, (z0 + z1) / 2, -(y0 + y1) / 2);
    const face = new THREE.PlaneGeometry(2, 2).rotateY(Math.PI / 2).translate(wall, 1.2, -4.3);
    face.setAttribute("uv1", face.attributes.uv!.clone());
    const root = new THREE.Group(), pocket = mesh(box, "pocket"), marble = mesh(face, "travertine");
    root.add(pocket, marble, mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), "bronze"));
    expect(openShowerNiche(root)).toBe(true);
    expect(pocket.geometry.index!.count).toBe(0);
    expect(root.children.filter((c) => c.name === "sheetfix_niche").length).toBe(1);
    const faces = root.children.filter((c) => /^sheetfix_niche_(back|ledge|soffit|south|north)$/.test(c.name)) as THREE.Mesh[];
    expect(faces.length).toBe(5);
    // every face looks into the recess, so none is culled from the room
    const centre = new THREE.Vector3(wall - depth / 2, (z0 + z1) / 2, -(y0 + y1) / 2), n = new THREE.Vector3(), v = new THREE.Vector3();
    for (const f of faces) {
      n.fromBufferAttribute(f.geometry.attributes.normal as THREE.BufferAttribute, 0); v.fromBufferAttribute(f.geometry.attributes.position as THREE.BufferAttribute, 0);
      expect(n.dot(centre.clone().sub(v))).toBeGreaterThan(0);
    }
    // nothing of the wall is left across the opening
    const ray = new THREE.Raycaster(new THREE.Vector3(wall + 0.5, (z0 + z1) / 2 + 0.02, -(y0 + y1) / 2 - 0.03), new THREE.Vector3(-1, 0, 0));
    root.updateMatrixWorld(true);
    expect(ray.intersectObject(root, true)[0]!.object.name).toBe("sheetfix_niche_back");
  });
});
