/** Scenery: scrub and grass, fence, power line, windmill and stock tank, cattle, survey stakes. */
import * as THREE from "three";
import { noise2 } from "../sim/geology";
import { rngUnit } from "../sim/rng";
import { Baker, FLAT, LEAF } from "./kit";
import { BLOCK, LEASE, PALETTE, RENDER_SEED } from "./coords";
import { POND, drawFactor, mesaFactor, type Terrain } from "./terrain";

const r = (...k: (string | number)[]) => rngUnit(RENDER_SEED, "props", ...k);

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Mesquite: crooked trunks forking low, under a wide, broken, flat-bottomed crown. */
function mesquiteGeo(k: number): THREE.BufferGeometry {
  const b = new Baker();
  const tips: [number, number, number, number][] = [];
  const stems = 3;
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + r("mqa", k, i) * 1.3, lean = 0.16 + r("mql", k, i) * 0.16;
    const elbow = V(Math.cos(a) * lean * 0.55, 0.24 + r("mqe", k, i) * 0.08, Math.sin(a) * lean * 0.55);
    const tip = V(Math.cos(a + 0.4) * lean * 1.5, 0.5 + r("mqt", k, i) * 0.14, Math.sin(a + 0.4) * lean * 1.5);
    b.strut(PALETTE.trunk, 0.03, V(0, -0.03, 0), elbow, 4).strut(PALETTE.trunk, 0.019, elbow, tip, 3);
    tips.push([tip.x, tip.y, tip.z, 0.24 + r("mqs", k, i) * 0.09]);
  }
  tips.push([0.02, 0.72, 0, 0.27]);
  tips.forEach(([x, y, z, s], i) => b.add(new THREE.IcosahedronGeometry(s, 0), i === tips.length - 1 ? 0x93994f : i % 2 ? PALETTE.mesquite : 0x7f8946, x, y, z, i * 1.1, i * 2.3, 0, 1.3, 0.58, 1.2));
  return b.geometry(0.62);
}
function bushGeo(): THREE.BufferGeometry {
  const b = new Baker();
  b.add(new THREE.IcosahedronGeometry(0.16, 0), 0x8c9450, 0, 0.12, 0, 0, 0, 0, 1, 0.85, 1);
  b.add(new THREE.IcosahedronGeometry(0.12, 0), PALETTE.creosote, 0.14, 0.08, 0.06, 0.3, 0.2, 0, 1, 0.8, 1);
  b.add(new THREE.IcosahedronGeometry(0.1, 0), PALETTE.mesquite, -0.1, 0.07, 0.1, 0.8, 0.5, 0, 1, 0.8, 1);
  return b.geometry(0.78);
}
/** Prickly pear: a stack of flat pads, some in fruit. */
function pearGeo(): THREE.BufferGeometry {
  const b = new Baker();
  const pad = new THREE.CylinderGeometry(0.1, 0.1, 0.035, 7);
  const pads: [number, number, number, number, number, number][] = [
    [0, 0.09, 0, 0, 0.1, 1], [0.13, 0.12, 0.03, 0.7, 0.5, 1], [-0.12, 0.11, 0.05, 2.2, -0.45, 1], [0.03, 0.24, 0.02, 0.4, 0.2, 0.85], [0.2, 0.25, 0.05, 1.1, 0.35, 0.75], [-0.17, 0.24, 0.07, 1.8, -0.3, 0.8], [0.02, 0.1, -0.13, 1.5, 0.3, 0.95],
  ];
  for (const [i, [x, y, z, ry, rz, sc]] of pads.entries()) {
    b.add(pad, i > 2 ? 0x8ea35c : 0x748a4c, x, y, z, Math.PI / 2, ry, rz, sc, 1, sc * 1.2);
    if (i > 2) b.add(new THREE.OctahedronGeometry(0.022, 0), 0xc23a4c, x, y + 0.12 * sc, z);
  }
  return b.geometry(0.55);
}
function yuccaGeo(): THREE.BufferGeometry {
  const b = new Baker();
  const blade = new THREE.ConeGeometry(0.02, 0.36, 3);
  blade.translate(0, 0.18, 0);
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4, t = 0.25 + (i / 12) * 1.0;
    b.add(blade, i % 3 ? PALETTE.yucca : 0xb3b57c, 0, 0.03, 0, Math.sin(a) * t, 0, -Math.cos(a) * t);
  }
  b.cyl(0xc9b48a, 0.012, 0.55, 0.0, 0.42, 0, 3);
  for (let i = 0; i < 3; i++) b.add(new THREE.OctahedronGeometry(0.05 - i * 0.01, 0), 0xf4ecd2, i % 2 ? 0.02 : -0.02, 0.6 + i * 0.075, 0, 0, i, 0);
  return b.geometry(0.5);
}
function grassGeo(): THREE.BufferGeometry {
  const b = new Baker();
  const blade = new THREE.ConeGeometry(0.014, 0.24, 3, 1, true);
  blade.translate(0, 0.12, 0);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, t = 0.12 + (i % 3) * 0.22;
    b.add(blade, i % 2 ? 0xc7ae68 : 0xa99a56, Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04, Math.sin(a) * t, 0, -Math.cos(a) * t, 1, 0.75 + (i % 3) * 0.2, 1);
  }
  return b.geometry(0.55);
}
function rockGeo(): THREE.BufferGeometry {
  const b = new Baker();
  b.add(new THREE.DodecahedronGeometry(0.2, 0), 0xc08f6c, 0, 0.07, 0, 0.3, 0.6, 0.1, 1.25, 0.72, 1);
  b.add(new THREE.DodecahedronGeometry(0.11, 0), 0xa8704f, 0.24, 0.03, 0.09, 0.8, 0.2, 0.4, 1, 0.8, 1);
  return b.geometry(0.5);
}

export interface Scatter {
  meshes: THREE.InstancedMesh[];
  /** Grub out the scrub along a new road or pad. */
  clear(points: [number, number][], width: number): void;
  /** The same for a while (the title's set), until `restore` puts it back. */
  hide(points: [number, number][], width: number): void;
  restore(): void;
}

export function scatterVegetation(t: Terrain, avoid: (x: number, z: number) => boolean, mobile: boolean): Scatter {
  const kinds = [
    { geo: mesquiteGeo(0), count: mobile ? 130 : 190, scale: [0.75, 1.45], key: "mq" },
    { geo: mesquiteGeo(1), count: mobile ? 100 : 160, scale: [0.7, 1.3], key: "mr" },
    { geo: bushGeo(), count: mobile ? 420 : 700, scale: [0.6, 1.5], key: "cb" },
    { geo: grassGeo(), count: mobile ? 620 : 1100, scale: [0.7, 1.5], key: "gr" },
    { geo: pearGeo(), count: mobile ? 60 : 90, scale: [0.8, 1.4], key: "pp" },
    { geo: yuccaGeo(), count: mobile ? 80 : 120, scale: [0.8, 1.3], key: "yu" },
    { geo: rockGeo(), count: 130, scale: [0.4, 1.7], key: "rk" },
  ];
  const meshes: THREE.InstancedMesh[] = [];
  const records: { mesh: THREE.InstancedMesh; x: number; z: number; i: number }[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  for (const k of kinds) {
    const mesh = new THREE.InstancedMesh(k.geo, k.key === "rk" ? FLAT : LEAF, k.count);
    // Grass and brush are too small to throw a shadow worth its triangles.
    const tree = k.key === "mq" || k.key === "mr";
    mesh.castShadow = tree || k.key === "rk" || k.key === "pp";
    mesh.receiveShadow = tree || k.key === "rk";
    let placed = 0;
    for (let tries = 0; placed < k.count && tries < k.count * 30; tries++) {
      const x = (r(k.key, "x", tries) - 0.5) * (BLOCK * 2 - 1.5);
      const z = (r(k.key, "z", tries) - 0.5) * (BLOCK * 2 - 1.5);
      if (avoid(x, z) || Math.hypot((x - POND.x) * 0.8, z - POND.z) < POND.r * 1.15) continue;
      const slope = t.slopeAt(x, z);
      const draw = drawFactor(x, z), mesa = mesaFactor(x, z);
      const density = 0.5 + 0.5 * noise2(RENDER_SEED, "veg-" + k.key, x * 100, z * 100, 900);
      let want = density;
      if (tree) want = density * density * 0.9 + draw * 0.9;
      if (k.key === "rk") want = mesa.h > 0.3 && mesa.cap < 0.5 ? 0.95 : 0.05 + draw * 0.1;
      if (k.key === "cb" || k.key === "gr") want = density * density * density * 2.2;
      if (k.key === "yu") want = density * (1 - draw);
      if (slope > (k.key === "rk" ? 1.4 : 0.55)) continue;
      if (mesa.cap > 0.4 && tree) want *= 0.3;
      if (r(k.key, "keep", tries) > want) continue;
      const sc = k.scale[0]! + r(k.key, "s", tries) * (k.scale[1]! - k.scale[0]!);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r(k.key, "rot", tries) * Math.PI * 2);
      p.set(x, t.heightAt(x, z) - 0.02, z);
      s.set(sc, sc * (0.85 + r(k.key, "sy", tries) * 0.3), sc);
      m.compose(p, q, s);
      mesh.setMatrixAt(placed, m);
      const v = 0.8 + r(k.key, "c", tries) * 0.36, dry = r(k.key, "g", tries);
      col.setRGB(v * (0.94 + dry * 0.2), v, v * (1.02 - dry * 0.2));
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
  const hidden: { mesh: THREE.InstancedMesh; i: number; was: THREE.Matrix4 }[] = [];
  const near = (points: [number, number][], width: number, each: (rec: (typeof records)[number]) => void) => {
    const touched = new Set<THREE.InstancedMesh>();
    for (const rec of records) {
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
        const vx = bx - ax, vz = bz - az;
        const tt = Math.max(0, Math.min(1, ((rec.x - ax) * vx + (rec.z - az) * vz) / (vx * vx + vz * vz || 1)));
        if (Math.hypot(rec.x - (ax + vx * tt), rec.z - (az + vz * tt)) < width) {
          each(rec);
          rec.mesh.setMatrixAt(rec.i, zero);
          touched.add(rec.mesh);
          break;
        }
      }
    }
    for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    meshes,
    clear: (points, width) => near(points, width, () => {}),
    hide: (points, width) => near(points, width, (rec) => {
      const was = new THREE.Matrix4();
      rec.mesh.getMatrixAt(rec.i, was);
      hidden.push({ mesh: rec.mesh, i: rec.i, was });
    }),
    restore() {
      // Newest first, so a plant hidden twice comes back as it first stood.
      for (const h of hidden.reverse()) {
        h.mesh.setMatrixAt(h.i, h.was);
        h.mesh.instanceMatrix.needsUpdate = true;
      }
      hidden.length = 0;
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
    b.cyl(0x6b513c, 0.05, 1.95, x, y + 0.97, z, 6, 0, 0, 0, 0.034);
    b.box(0x6b513c, 0.05, 0.06, 0.74, x, y + 1.72, z).strut(0x55524c, 0.01, new THREE.Vector3(x, y + 1.5, z), new THREE.Vector3(x, y + 1.7, z + 0.26), 3).strut(0x55524c, 0.01, new THREE.Vector3(x, y + 1.5, z), new THREE.Vector3(x, y + 1.7, z - 0.26), 3);
    for (const s of [-0.3, 0, 0.3]) b.cyl(0x7fb0a4, 0.02, 0.07, x, y + (s ? 1.785 : 1.96), z + s, 5);
    tops.push(new THREE.Vector3(x, y + 1.78, z));
  }
  const m = b.mesh(FLAT, true, 0.2);
  const wire: number[] = [];
  for (const side of [-0.3, 0, 0.3]) {
    for (let i = 0; i < tops.length - 1; i++) {
      const a = tops[i]!, c = tops[i + 1]!;
      const segs = 8;
      for (let s = 0; s < segs; s++) {
        const f0 = s / segs, f1 = (s + 1) / segs;
        const sag = (f: number) => -0.32 * 4 * f * (1 - f);
        wire.push(a.x + (c.x - a.x) * f0, a.y + (c.y - a.y) * f0 + sag(f0) + (side ? 0.04 : 0.2), a.z + side, a.x + (c.x - a.x) * f1, a.y + (c.y - a.y) * f1 + sag(f1) + (side ? 0.04 : 0.2), a.z + side);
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
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!, [bx, bz] = corners[(i + 1) % 4]!;
    for (const lv of [0.5, 1.6]) {
      const w0 = base + (top - base) * (lv / H), w1 = base + (top - base) * ((lv + 1.1) / H);
      b.strut(0x8a8478, 0.009, new THREE.Vector3(ax * w0, lv, az * w0), new THREE.Vector3(bx * w1, lv + 1.1, bz * w1), 3);
    }
  }
  b.box(0x9a8f7a, 0.36, 0.03, 0.36, 0, H - 0.22, 0);
  b.box(0x6e6a62, 0.16, 0.16, 0.3, 0, H + 0.08, 0).box(0x6e6a62, 0.02, 0.03, 0.5, 0, H + 0.1, -0.36);
  b.plate(0xa03a2c, [[-0.02, -0.05], [0.42, -0.2], [0.42, 0.2], [-0.02, 0.05]], 0.015, 0, H + 0.12, -0.55, 0, Math.PI / 2);
  // Stock tank and trough.
  const rim = new THREE.CylinderGeometry(0.86, 0.86, 0.34, 20, 1, true);
  b.add(rim, 0xa4a8a6, 1.4, 0.17, 0.6).cyl(0x8f9394, 0.88, 0.03, 1.4, 0.33, 0.6, 20).cyl(0x35554f, 0.82, 0.02, 1.4, 0.34, 0.6, 20).cyl(0x9d7a52, 1.5, 0.02, 1.4, 0.01, 0.6, 18);
  b.strut(0x55524c, 0.018, new THREE.Vector3(0.1, 0.42, 0.05), new THREE.Vector3(0.8, 0.4, 0.4), 4);
  b.box(0x8f9394, 0.9, 0.16, 0.24, 0.6, 0.09, -0.4).box(0x35554f, 0.84, 0.02, 0.18, 0.6, 0.165, -0.4);
  g.add(b.mesh(FLAT, true, 0.2));
  const wheel = new THREE.Group();
  const wb = new Baker();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    wb.plate(i % 6 === 0 ? 0xa03a2c : 0xf0e8d2, [[-0.03, 0.16], [0.03, 0.16], [0.075, 0.6], [-0.075, 0.6]], 0.01, 0, 0, 0, 0, 0.22, a);
  }
  wb.add(new THREE.TorusGeometry(0.42, 0.008, 3, 24), 0x6e6a62);
  wb.cyl(0x55524c, 0.06, 0.08, 0, 0, 0, 8, Math.PI / 2);
  wheel.add(wb.mesh(FLAT, true, 0));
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
  const RED = 0x8a4326, WHITE = 0xf3ead8;
  // A Hereford: deep red barrel, white face, brisket and socks, head down in the grass.
  b.plate(RED, [[-0.3, 0.24], [-0.2, 0.2], [0.14, 0.18], [0.27, 0.26], [0.3, 0.38], [0.2, 0.46], [-0.24, 0.455], [-0.31, 0.4]], 0.2, 0, 0, 0);
  b.plate(RED, [[-0.24, 0.24], [0.12, 0.22], [0.2, 0.3], [0.12, 0.42], [-0.22, 0.42]], 0.27, 0, 0, 0);
  b.plate(WHITE, [[-0.18, 0.2], [0.12, 0.175], [0.22, 0.21], [0.1, 0.24], [-0.16, 0.245]], 0.16, 0, 0, 0);
  b.plate(RED, [[0.22, 0.44], [0.24, 0.26], [0.4, 0.2], [0.42, 0.3]], 0.13, 0, 0, 0);
  b.plate(WHITE, [[0.36, 0.3], [0.38, 0.18], [0.46, 0.07], [0.52, 0.09], [0.48, 0.26]], 0.11, 0, 0, 0).box(0xd9a08a, 0.05, 0.04, 0.09, 0.49, 0.075, 0);
  for (const z of [-0.09, 0.09]) b.box(RED, 0.03, 0.03, 0.08, 0.4, 0.3, z);
  for (const [lx, lz] of [[0.17, 0.08], [0.2, -0.08], [-0.24, 0.08], [-0.2, -0.08]] as const) b.box(RED, 0.055, 0.16, 0.05, lx, 0.17, lz).box(WHITE, 0.045, 0.1, 0.042, lx, 0.05, lz);
  b.strut(RED, 0.01, V(-0.31, 0.42, 0), V(-0.34, 0.16, 0), 3).box(WHITE, 0.03, 0.07, 0.03, -0.34, 0.13, 0);
  const geo = b.geometry(0.3);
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

/** A circling hawk over the mesa: a touch of life high above the lease. */
export function hawk(cx: number, cz: number, y: number): { group: THREE.Group; update(time: number): void } {
  const b = new Baker();
  const wing: [number, number][] = [[0, -0.07], [0.24, -0.09], [0.5, -0.02], [0.47, 0.03], [0.2, 0.06], [0, 0.07]];
  b.plate(0x3b2e25, wing, 0.012, 0, 0, 0, Math.PI / 2, 0, 0.16).plate(0x3b2e25, wing, 0.012, 0, 0, 0, Math.PI / 2, Math.PI, -0.16);
  b.plate(0x7a3f26, [[-0.03, 0], [0.03, 0], [0.07, 0.17], [-0.07, 0.17]], 0.012, 0, 0, 0.12, Math.PI / 2);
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
    b.plate(0xf0527e, [[0, 0], [0.24, -0.055], [0, -0.11]], 0.008, x + dx + 0.02, y + 0.5, z + dz, 0, 0.4);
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
