import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";

/*
 * Home proxies + tower architecture from public/models/amaya_web.glb (exported by visual-test/phase4/export_web.py).
 * TypeScript port of spike/web/src/proxies.js. Nodes: 'U-<id>' (extras: unit, index, tower, ...) and 'ARCH-<tower>-<part>'.
 * Every home gets a per-vertex `unitIndex` (the same index as the Blender ID pass, see data/id_index.json).
 */

export function makeLoader(manager?: THREE.LoadingManager): GLTFLoader {
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/** meshopt quantises attributes (normalised ints + node scale): bake to float before applying world matrices. */
export function toFloatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = src.getAttribute("position");
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 3] = pos.getX(i);
    arr[i * 3 + 1] = pos.getY(i);
    arr[i * 3 + 2] = pos.getZ(i);
  }
  g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  return g.index ? g.toNonIndexed() : g;
}

export interface ProxySet {
  units: THREE.BufferGeometry;
  arch: THREE.BufferGeometry;
  /** index -> home id */
  byIndex: Map<number, string>;
  /** per tower: architecture geometry (for depth-only occluders / clean 3D) */
  archByTower: Map<string, THREE.BufferGeometry>;
  count: number;
}

export async function loadProxies(url: string, loader: GLTFLoader = makeLoader()): Promise<ProxySet> {
  const gltf = await loader.loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const unitGeoms: THREE.BufferGeometry[] = [];
  const archGeoms: THREE.BufferGeometry[] = [];
  const archT = new Map<string, THREE.BufferGeometry[]>();
  const byIndex = new Map<number, string>();
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // The glTF node is the mesh itself (one primitive) or its parent group (several primitives).
    const node = o.userData.unit || /^(U|ARCH)-/.test(o.name) && !o.parent?.name.match(/^(U|ARCH)-/) ? o : (o.parent ?? o);
    const g = toFloatGeometry(mesh.geometry);
    g.applyMatrix4(mesh.matrixWorld);
    const ud = node.userData as { unit?: string; index?: number; tower?: string };
    if (ud.unit && typeof ud.index === "number") {
      g.setAttribute("unitIndex", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(ud.index), 1));
      unitGeoms.push(g);
      byIndex.set(ud.index, ud.unit);
    } else if (/^ARCH-/.test(node.name) || /^ARCH-/.test(o.name)) {
      archGeoms.push(g);
      const t = ud.tower ?? node.name.split("-")[1];
      if (!t) throw new Error(`proxy GLB: architecture node without tower: ${node.name}`);
      archT.set(t, [...(archT.get(t) ?? []), g]);
    }
  });
  const units = BufferGeometryUtils.mergeGeometries(unitGeoms);
  const arch = BufferGeometryUtils.mergeGeometries(archGeoms);
  if (!units || !arch) throw new Error("proxy GLB: merge failed");
  units.computeBoundingSphere();
  arch.computeBoundingSphere();
  const archByTower = new Map<string, THREE.BufferGeometry>();
  for (const [t, gs] of archT) { const m = BufferGeometryUtils.mergeGeometries(gs); if (m) archByTower.set(t, m); }
  return { units, arch, byIndex, archByTower, count: unitGeoms.length };
}

const ID_VERT = /* glsl */ `
  attribute float unitIndex;
  varying float vIdx;
  #include <clipping_planes_pars_vertex>
  void main() {
    vIdx = unitIndex;
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
  }`;

/** Exact ID colours: R = idx & 255, G = idx >> 8 (matches the Blender ID pass). */
export function idMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ID_VERT,
    fragmentShader: /* glsl */ `
      varying float vIdx;
      void main() {
        float i = floor(vIdx + 0.5);
        gl_FragColor = vec4(mod(i, 256.0) / 255.0, floor(i / 256.0) / 255.0, 0.0, 1.0);
      }`,
  });
}

/** Tower architecture in the ID pass: exact RGB (0, 0, k). A ShaderMaterial, because colour management would alter tiny values. */
export function archIdMaterial(code: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { code: { value: code } },
    vertexShader: /* glsl */ `
      #include <clipping_planes_pars_vertex>
      void main() {
        #include <begin_vertex>
        #include <project_vertex>
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float code;
      void main() { gl_FragColor = vec4(0.0, 0.0, code / 255.0, 1.0); }`,
  });
}

export function depthOnlyMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ colorWrite: false });
}
