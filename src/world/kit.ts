/**
 * A small kit for low-poly models: primitives are baked into one vertex-coloured, flat-shaded
 * geometry per object (one draw call), and only the parts that move stay separate meshes.
 */
import * as THREE from "three";

export const FLAT = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.05 });
export const FLAT_METAL = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.35 });

export class Baker {
  private parts: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private c = new THREE.Color();

  add(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    g.applyMatrix4(this.m);
    const n = g.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    this.c.setHex(color);
    for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "color") g.deleteAttribute(k);
    this.parts.push(g);
    return this;
  }

  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  cyl(color: number, r: number, h: number, x: number, y: number, z: number, seg = 8, rx = 0, ry = 0, rz = 0, rTop = r): this {
    return this.add(new THREE.CylinderGeometry(rTop, r, h, seg), color, x, y, z, rx, ry, rz);
  }

  /** A strut between two points. */
  strut(color: number, r: number, a: THREE.Vector3, b: THREE.Vector3, seg = 4): this {
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const e = new THREE.Euler().setFromQuaternion(q);
    return this.add(g, color, mid.x, mid.y, mid.z, e.x, e.y, e.z);
  }

  geometry(): THREE.BufferGeometry {
    const total = this.parts.reduce((s, g) => s + g.getAttribute("position").count, 0);
    const pos = new Float32Array(total * 3), col = new Float32Array(total * 3);
    let o = 0;
    for (const g of this.parts) {
      const p = g.getAttribute("position").array as Float32Array, c = g.getAttribute("color").array as Float32Array;
      pos.set(p, o * 3);
      col.set(c, o * 3);
      o += g.getAttribute("position").count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.computeVertexNormals();
    return out;
  }

  mesh(material: THREE.Material = FLAT, shadows = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = shadows;
    m.receiveShadow = true;
    return m;
  }
}

export const easeOutBack = (t: number) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
