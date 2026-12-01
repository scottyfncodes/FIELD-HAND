/** Scenery: scrub, fence, power line, windmill and stock tank, cattle, clouds, survey stakes. */
import * as THREE from "three";
import { noise2 } from "../sim/geology";
import { rngUnit } from "../sim/rng";
import { Baker, FLAT } from "./kit";
import { BLOCK, LEASE, PALETTE, RENDER_SEED } from "./coords";
import { drawFactor, mesaFactor, type Terrain } from "./terrain";

const r = (...k: (string | number)[]) => rngUnit(RENDER_SEED, "props", ...k);

function mesquiteGeo(): THREE.BufferGeometry {
  const b = new Baker();
  b.cyl(PALETTE.trunk, 0.05, 0.5, 0, 0.25, 0, 5, 0, 0, 0.15, 0.035);
  b.add(new THREE.IcosahedronGeometry(0.42, 0), PALETTE.mesquite, 0.06, 0.62, 0, 0, 0, 0, 1.25, 0.62, 1.1);
  b.add(new THREE.IcosahedronGeometry(0.3, 0), PALETTE.mesquiteDark, -0.22, 0.54, 0.12, 0.4, 0.3, 0, 1.2, 0.6, 1.1);
  return b.geometry();
}
function bushGeo(): THREE.BufferGeometry {
  const b = new Baker();
  b.add(new THREE.IcosahedronGeometry(0.17, 0), PALETTE.creosote, 0, 0.11, 0, 0, 0, 0, 1, 0.75, 1);
  b.add(new THREE.IcosahedronGeometry(0.12, 0), PALETTE.mesquite, 0.14, 0.08, 0.06, 0.3, 0.2, 0, 1, 0.75, 1);
  return b.geometry();
}
function yuccaGeo(): THREE.BufferGeometry {
  const b = new Baker();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    b.add(new THREE.ConeGeometry(0.025, 0.34, 3), PALETTE.yucca, Math.cos(a) * 0.05, 0.15, Math.sin(a) * 0.05, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
  }
  b.cyl(0xc9b48a, 0.012, 0.55, 0.02, 0.45, 0, 3);
  b.add(new THREE.ConeGeometry(0.045, 0.16, 5), 0xece2c4, 0.02, 0.76, 0);
  return b.geometry();
}
function rockGeo(): THREE.BufferGeometry {
  const b = new Baker();
  b.add(new THREE.IcosahedronGeometry(0.22, 0), 0xb59272, 0, 0.08, 0, 0.3, 0.6, 0.1, 1.2, 0.7, 1);
  return b.geometry();
}

export interface Scatter {
  meshes: THREE.InstancedMesh[];
  /** Grub out the scrub along a new road or pad. */
  clear(points: [number, number][], width: number): void;
}

export function scatterVegetation(t: Terrain, avoid: (x: number, z: number) => boolean, mobile: boolean): Scatter {
  const kinds = [
    { geo: mesquiteGeo(), count: mobile ? 230 : 340, scale: [0.7, 1.35], key: "mq" },
    { geo: bushGeo(), count: mobile ? 520 : 850, scale: [0.7, 1.5], key: "cb" },
    { geo: yuccaGeo(), count: mobile ? 110 : 170, scale: [0.7, 1.2], key: "yu" },
    { geo: rockGeo(), count: 90, scale: [0.5, 1.4], key: "rk" },
  ] as const;
  const meshes: THREE.InstancedMesh[] = [];
  const records: { mesh: THREE.InstancedMesh; x: number; z: number; i: number }[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  for (const k of kinds) {
    const mesh = new THREE.InstancedMesh(k.geo, FLAT, k.count);
    // Shrubs and stones are too small to throw a shadow worth its triangles.
    mesh.castShadow = k.key === "mq" || k.key === "yu";
    mesh.receiveShadow = true;
    let placed = 0;
    for (let tries = 0; placed < k.count && tries < k.count * 30; tries++) {
      const x = (r(k.key, "x", tries) - 0.5) * (BLOCK * 2 - 1.5);
      const z = (r(k.key, "z", tries) - 0.5) * (BLOCK * 2 - 1.5);
      if (avoid(x, z)) continue;
      const slope = t.slopeAt(x, z);
      const draw = drawFactor(x, z), mesa = mesaFactor(x, z);
      const density = 0.5 + 0.5 * noise2(RENDER_SEED, "veg-" + k.key, x * 100, z * 100, 900);
      let want = density;
      if (k.key === "mq") want = density * 0.7 + draw * 0.9;
      if (k.key === "rk") want = mesa.h > 0.3 && mesa.cap < 0.5 ? 0.95 : 0.04;
      if (k.key === "yu") want = density * (1 - draw);
      if (slope > (k.key === "rk" ? 1.4 : 0.55)) continue;
      if (mesa.cap > 0.4 && k.key === "mq") want *= 0.3;
      if (r(k.key, "keep", tries) > want) continue;
      const sc = k.scale[0] + r(k.key, "s", tries) * (k.scale[1] - k.scale[0]);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r(k.key, "rot", tries) * Math.PI * 2);
      p.set(x, t.heightAt(x, z) - 0.02, z);
      s.set(sc, sc * (0.85 + r(k.key, "sy", tries) * 0.3), sc);
      m.compose(p, q, s);
      mesh.setMatrixAt(placed, m);
      const v = 0.82 + r(k.key, "c", tries) * 0.3;
      col.setRGB(v, v * (0.97 + r(k.key, "g", tries) * 0.06), v * 0.95);
      mesh.setColorAt(placed, col);
      records.push({ mesh, x, z, i: placed });
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    meshes,
    clear(points, width) {
      const touched = new Set<THREE.InstancedMesh>();
      for (const rec of records) {
        for (let i = 0; i < points.length - 1; i++) {
          const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
          const vx = bx - ax, vz = bz - az;
          const tt = Math.max(0, Math.min(1, ((rec.x - ax) * vx + (rec.z - az) * vz) / (vx * vx + vz * vz || 1)));
          if (Math.hypot(rec.x - (ax + vx * tt), rec.z - (az + vz * tt)) < width) {
            rec.mesh.setMatrixAt(rec.i, zero);
            touched.add(rec.mesh);
            break;
          }
        }
      }
      for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Barbed-wire fence on the lease line, with a cattle-guard gap at the gate. */
export function fence(t: Terrain, gateX: number): THREE.Group {
  const g = new THREE.Group();
  const posts: THREE.Vector3[] = [];
  const wire: number[] = [];
  const L = LEASE;
  const edges: [number, number, number, number][] = [[-L, L, 1, 0], [L, L, 0, -1], [L, -L, -1, 0], [-L, -L, 0, 1]];
  const spacing = 1.6;
  for (const [sx, sz, dx, dz] of edges) {
    const nPosts = Math.round((2 * L) / spacing);
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= nPosts; i++) {
      const x = sx + dx * i * spacing, z = sz + dz * i * spacing;
      const onGate = sz === L && dz === 0 && Math.abs(x - gateX) < 1.1;
      // The fence stops where the mesa's cliffs begin.
      if (onGate || mesaFactor(x, z).h > 1.0) { prev = null; continue; }
      const y = t.heightAt(x, z);
      const p = new THREE.Vector3(x, y, z);
      posts.push(p);
      if (prev) for (const hgt of [0.16, 0.26, 0.36]) wire.push(prev.x, prev.y + hgt, prev.z, p.x, p.y + hgt, p.z);
      prev = p;
    }
  }
  const postGeo = new THREE.CylinderGeometry(0.025, 0.03, 0.44, 4);
  postGeo.translate(0, 0.2, 0);
  const pm = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x6b5440, roughness: 1, flatShading: true }), posts.length);
  const mm = new THREE.Matrix4();
  posts.forEach((p, i) => pm.setMatrixAt(i, mm.makeTranslation(p.x, p.y, p.z)));
  pm.castShadow = true;
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x4a3d33, transparent: true, opacity: 0.55 }));
  g.add(pm, wl);
  return g;
}

/** Wooden power poles down the county road. */
export function powerLine(t: Terrain, z: number): THREE.Group {
  const g = new THREE.Group();
  const b = new Baker();
  const tops: THREE.Vector3[] = [];
  for (let x = -BLOCK + 2; x <= BLOCK - 2; x += 7.5) {
    const y = t.heightAt(x, z);
    b.cyl(0x5e4a38, 0.045, 1.9, x, y + 0.95, z, 5);
    b.box(0x5e4a38, 0.06, 0.06, 0.7, x, y + 1.75, z);
    tops.push(new THREE.Vector3(x, y + 1.78, z));
  }
  const m = b.mesh();
  const wire: number[] = [];
  for (const side of [-0.3, 0, 0.3]) {
    for (let i = 0; i < tops.length - 1; i++) {
      const a = tops[i]!, c = tops[i + 1]!;
      const segs = 8;
      for (let s = 0; s < segs; s++) {
        const f0 = s / segs, f1 = (s + 1) / segs;
        const sag = (f: number) => -0.32 * 4 * f * (1 - f);
        wire.push(a.x + (c.x - a.x) * f0, a.y + (c.y - a.y) * f0 + sag(f0), a.z + side, a.x + (c.x - a.x) * f1, a.y + (c.y - a.y) * f1 + sag(f1), a.z + side);
      }
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.Float32BufferAttribute(wire, 3));
  g.add(m, new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2e2824, transparent: true, opacity: 0.6 })));
  return g;
}

export interface Windmill {
  group: THREE.Group;
  update(dt: number): void;
}

export function windmill(t: Terrain, x: number, z: number): Windmill {
  const g = new THREE.Group();
  const y = t.heightAt(x, z);
  g.position.set(x, y, z);
  const b = new Baker();
  const H = 2.6, base = 0.42, top = 0.08;
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
  for (const [cx, cz] of corners) b.strut(0x8a8478, 0.025, new THREE.Vector3(cx * base, 0, cz * base), new THREE.Vector3(cx * top, H, cz * top));
  for (let lv = 0.5; lv < H; lv += 0.55) {
    const w = base + (top - base) * (lv / H);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i]!, [bx, bz] = corners[(i + 1) % 4]!;
      b.strut(0x8a8478, 0.012, new THREE.Vector3(ax * w, lv, az * w), new THREE.Vector3(bx * w, lv, bz * w), 3);
    }
  }
  b.box(0x6e6a62, 0.18, 0.16, 0.3, 0, H + 0.05, 0);
  b.box(0xd9cfb6, 0.02, 0.32, 0.5, 0, H + 0.1, -0.5);
  // Stock tank and trough.
  b.cyl(0x8f9394, 0.85, 0.32, 1.4, 0.16, 0.6, 16);
  b.cyl(0x5f7f8c, 0.8, 0.02, 1.4, 0.3, 0.6, 16);
  b.box(0x7f8384, 0.9, 0.18, 0.22, 0.6, 0.09, -0.3);
  g.add(b.mesh());
  const wheel = new THREE.Group();
  const wb = new Baker();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    wb.box(0xe6dcc2, 0.12, 0.42, 0.012, Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0, 0.25, 0, a - Math.PI / 2);
  }
  wb.cyl(0x55524c, 0.06, 0.08, 0, 0, 0, 8, Math.PI / 2);
  wheel.add(wb.mesh());
  wheel.position.set(0, H + 0.12, 0.2);
  g.add(wheel);
  return { group: g, update: (dt) => { wheel.rotation.z -= dt * 1.6; } };
}

export interface Herd {
  group: THREE.Group;
  update(dt: number, time: number): void;
}

/** A few Herefords around the stock tank. */
export function herd(t: Terrain, cx: number, cz: number, count: number): Herd {
  const group = new THREE.Group();
  const b = new Baker();
  b.box(0x7a3f26, 0.5, 0.26, 0.24, 0, 0.32, 0);
  b.box(0xeee3cf, 0.16, 0.18, 0.18, 0.31, 0.38, 0);
  b.box(0x7a3f26, 0.06, 0.06, 0.25, 0.31, 0.47, 0);
  for (const [lx, lz] of [[0.18, 0.08], [0.18, -0.08], [-0.18, 0.08], [-0.18, -0.08]] as const) b.box(0x5a2f1c, 0.06, 0.2, 0.06, lx, 0.1, lz);
  b.box(0xeee3cf, 0.42, 0.04, 0.18, 0, 0.19, 0);
  const geo = b.geometry();
  const cows = Array.from({ length: count }, (_, i) => {
    const mesh = new THREE.Mesh(geo, FLAT);
    mesh.castShadow = true;
    const a = r("cow", i) * Math.PI * 2, d = 1.8 + r("cowd", i) * 3.5;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    mesh.position.set(x, t.heightAt(x, z), z);
    mesh.rotation.y = r("cowr", i) * Math.PI * 2;
    group.add(mesh);
    return { mesh, phase: r("cowp", i) * 50, home: [cx, cz] as const };
  });
  return {
    group,
    update(dt, time) {
      for (const c of cows) {
        const walking = Math.sin(time * 0.13 + c.phase) > 0.55;
        if (!walking) continue;
        c.mesh.rotation.y += Math.sin(time * 0.4 + c.phase) * dt * 0.25;
        const nx = c.mesh.position.x + Math.cos(c.mesh.rotation.y) * dt * 0.12;
        const nz = c.mesh.position.z - Math.sin(c.mesh.rotation.y) * dt * 0.12;
        if (Math.hypot(nx - c.home[0], nz - c.home[1]) > 6) c.mesh.rotation.y += dt * 1.2;
        else c.mesh.position.set(nx, t.heightAt(nx, nz), nz);
      }
    },
  };
}

export interface Clouds {
  group: THREE.Group;
  update(dt: number): void;
}

export function clouds(count: number): Clouds {
  const group = new THREE.Group();
  // Clouds are never seen, only their shadows drifting over the lease.
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const list = Array.from({ length: count }, (_, i) => {
    const b = new Baker();
    const puffs = 4 + Math.floor(r("cl", i) * 3);
    for (let k = 0; k < puffs; k++) {
      const s = 1.4 + r("cls", i, k) * 1.6;
      b.add(new THREE.IcosahedronGeometry(s, 0), 0xffffff, (k - puffs / 2) * 1.7 + r("clx", i, k), r("cly", i, k) * 0.8, (r("clz", i, k) - 0.5) * 2.2, 0, r("clr", i, k), 0, 1, 0.62, 1);
    }
    const m = new THREE.Mesh(b.geometry(), mat);
    m.castShadow = true;
    m.position.set((r("cpx", i) - 0.5) * 120, 30 + r("cpy", i) * 6, (r("cpz", i) - 0.5) * 90);
    group.add(m);
    return m;
  });
  return {
    group,
    update(dt) {
      for (const m of list) {
        m.position.x += dt * 0.55;
        if (m.position.x > 75) m.position.x = -75;
      }
    },
  };
}

/** A circling hawk over the mesa: a touch of life high above the lease. */
export function hawk(cx: number, cz: number, y: number): { group: THREE.Group; update(time: number): void } {
  const b = new Baker();
  b.box(0x3b2e25, 0.5, 0.02, 0.1, -0.22, 0, 0, 0, 0, 0.18);
  b.box(0x3b2e25, 0.5, 0.02, 0.1, 0.22, 0, 0, 0, 0, -0.18);
  b.box(0x4a3a2e, 0.08, 0.06, 0.3, 0, 0, 0.02);
  const m = b.mesh(FLAT, true);
  const group = new THREE.Group();
  group.add(m);
  return {
    group,
    update(time) {
      const a = time * 0.18;
      group.position.set(cx + Math.cos(a) * 9, y + Math.sin(time * 0.5) * 0.4, cz + Math.sin(a) * 9);
      group.rotation.set(0, -a, -0.35);
      m.rotation.z = Math.sin(time * 6) * 0.08;
    },
  };
}

/** A staked, flagged pad site. */
export function stakes(t: Terrain, x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const b = new Baker();
  for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2], [0, 0]] as const) {
    const y = t.heightAt(x + dx, z + dz);
    b.box(0xd9c7a0, 0.04, 0.5, 0.04, x + dx, y + 0.25, z + dz);
    b.box(0xe8507a, 0.16, 0.08, 0.01, x + dx + 0.08, y + 0.44, z + dz);
  }
  g.add(b.mesh());
  return g;
}

/** An old plugged offset well: a capped stub and a marker post. */
export function plugMarker(t: Terrain, x: number, z: number): THREE.Mesh {
  const b = new Baker();
  const y = t.heightAt(x, z);
  b.cyl(0x6c6a66, 0.06, 0.3, x, y + 0.15, z, 6);
  b.cyl(0x6c6a66, 0.09, 0.05, x, y + 0.31, z, 6);
  b.box(0x5e4a38, 0.04, 0.6, 0.04, x + 0.35, y + 0.3, z);
  b.box(0xe9e0cc, 0.3, 0.18, 0.02, x + 0.35, y + 0.56, z);
  return b.mesh();
}
