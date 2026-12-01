/**
 * The diorama block: a faceted heightfield of rolling caliche country cut by Caprock Draw, two
 * mesas and a butte, standing on stratified sides and a walnut plinth.
 */
import * as THREE from "three";
import { noise2, PADS } from "../sim/geology";
import { BLOCK, PALETTE, RENDER_SEED, toWorldX, toWorldZ } from "./coords";

const N = 128;
const STEP = (BLOCK * 2) / N;

export const DRAW_PATH: [number, number][] = [
  [-50, 3], [-36, 0], [-22, 4], [-9, 0], [2, -4], [12, 2], [25, 6], [37, 2], [50, 6],
];

interface Mesa { x: number; z: number; r: number; h: number }
export const MESAS: Mesa[] = [
  { x: -41, z: -40, r: 9.5, h: 6.4 },
  { x: 40, z: 38.5, r: 6.4, h: 5.0 },
  { x: 45, z: -31, r: 3.6, h: 4.6 },
];

const n = (key: string, x: number, z: number, s: number) => noise2(RENDER_SEED, key, x * 100, z * 100, s * 100);

function distToPolyline(px: number, pz: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    const vx = bx - ax, vz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(px - (ax + vx * t), pz - (az + vz * t)));
  }
  return best;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** 0 off the mesa, 1 on its cap rock; with the cliff and talus between. */
export function mesaFactor(x: number, z: number): { h: number; cap: number } {
  let h = 0, cap = 0;
  for (const m of MESAS) {
    const ang = Math.atan2(z - m.z, x - m.x);
    const r = m.r * (1 + 0.14 * Math.sin(ang * 3 + m.x) + 0.08 * Math.sin(ang * 7 + m.z));
    const d = Math.hypot(x - m.x, z - m.z);
    const cliff = 1 - smooth(r, r + 1.1, d);
    const talus = 1 - smooth(r + 1.1, r + 4.2, d);
    h = Math.max(h, m.h * (0.72 * cliff + 0.28 * talus));
    cap = Math.max(cap, 1 - smooth(r - 0.6, r, d));
  }
  return { h, cap };
}

export function drawFactor(x: number, z: number): number {
  const wobble = n("draw-w", x, z, 7) * 1.6;
  const d = distToPolyline(x, z + wobble, DRAW_PATH);
  return Math.exp(-((d / 2.4) ** 2));
}

function rawHeight(x: number, z: number): number {
  let h = 1.9 * n("roll", x, z, 24) + 0.6 * n("roll2", x, z, 9) + 0.14 * n("roll3", x, z, 3.2) + 0.012 * x + 0.9;
  h -= 1.35 * drawFactor(x, z);
  h = Math.max(h, mesaFactor(x, z).h + 1.0 * n("roll", x, z, 24));
  for (const p of PADS) {
    const px = toWorldX(p.x), pz = toWorldZ(p.y);
    const d = Math.max(Math.abs(x - px), Math.abs(z - pz));
    const k = 1 - smooth(2.4, 3.6, d);
    if (k > 0) h = h * (1 - k) + padBase(px, pz) * k;
  }
  return h;
}

function padBase(px: number, pz: number): number {
  return 1.9 * n("roll", px, pz, 24) + 0.6 * n("roll2", px, pz, 9) + 0.012 * px + 0.9 - 1.35 * drawFactor(px, pz) + 0.05;
}

export interface Terrain {
  group: THREE.Group;
  heightAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
}

export function buildTerrain(): Terrain {
  const H = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = rawHeight(-BLOCK + i * STEP, -BLOCK + j * STEP);
  const hv = (i: number, j: number) => H[Math.min(N, Math.max(0, j)) * (N + 1) + Math.min(N, Math.max(0, i))]!;

  // Same triangulation as the mesh below, so props sit exactly on the facets.
  const heightAt = (x: number, z: number) => {
    const fx = (x + BLOCK) / STEP, fz = (z + BLOCK) / STEP;
    const i = Math.min(N - 1, Math.max(0, Math.floor(fx))), j = Math.min(N - 1, Math.max(0, Math.floor(fz)));
    const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
    const flip = (i + j) % 2 === 0;
    const a = hv(i, j), b = hv(i + 1, j), c = hv(i, j + 1), d = hv(i + 1, j + 1);
    if (flip) return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    return u >= v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  };
  const slopeAt = (x: number, z: number) => {
    const e = 0.5;
    return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  };

  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  const pushTri = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => {
    const ay = heightAt(ax, az), by = heightAt(bx, bz), cy = heightAt(cx, cz);
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    faceColor((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3, ay, by, cy, ax, az, bx, bz, cx, cz, c, tmp);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x0 = -BLOCK + i * STEP, z0 = -BLOCK + j * STEP, x1 = x0 + STEP, z1 = z0 + STEP;
      if ((i + j) % 2 === 0) {
        pushTri(x0, z0, x0, z1, x1, z0);
        pushTri(x1, z1, x1, z0, x0, z1);
      } else {
        pushTri(x0, z0, x1, z1, x1, z0);
        pushTri(x0, z0, x0, z1, x1, z1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = "terrain";

  const group = new THREE.Group();
  group.add(mesh, buildSkirt(heightAt), buildPlinth());
  return { group, heightAt, slopeAt };
}

function faceColor(
  x: number, y: number, z: number, ay: number, by: number, cy: number,
  ax: number, az: number, bx: number, bz: number, cx: number, cz: number, out: THREE.Color, tmp: THREE.Color,
): void {
  // Face slope from the triangle's normal.
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const slope = 1 - Math.abs(ny) / Math.hypot(nx, ny, nz);
  const mesa = mesaFactor(x, z);
  const jitter = 1 + (n("jit", x * 7.3, z * 7.3, 0.35) * 0.06);
  if (mesa.cap > 0.5 && slope < 0.25) {
    out.setHex(PALETTE.mesaTop).lerp(tmp.setHex(PALETTE.sage), 0.3 + 0.3 * n("mt", x, z, 2));
  } else if (mesa.h > 1.2 && slope > 0.32) {
    const top = mesa.h - y;
    if (top < 0.55 && mesa.cap > 0.2) out.setHex(PALETTE.caprock);
    else {
      const band = Math.floor(y * 2.3 + n("band", x, z, 4) * 0.6);
      out.setHex(band % 3 === 0 ? PALETTE.cliff1 : band % 3 === 1 ? PALETTE.cliff2 : PALETTE.cliff3);
    }
  } else {
    const red = 0.5 + 0.5 * n("red", x, z, 11);
    out.setHex(PALETTE.soil).lerp(tmp.setHex(PALETTE.soilRed), Math.max(0, red - 0.25) * 0.8 + slope * 0.6);
    const grass = n("grass", x, z, 7) + 0.3 * n("grass2", x, z, 1.6);
    if (grass > 0.0 && slope < 0.3) out.lerp(tmp.setHex(grass > 0.5 ? PALETTE.sageDark : PALETTE.sage), Math.min(0.6, grass * 1.1));
    const draw = drawFactor(x, z);
    if (draw > 0.45) out.lerp(tmp.setHex(PALETTE.sand), Math.min(0.85, (draw - 0.45) * 2.0));
    else if (draw > 0.2) out.lerp(tmp.setHex(PALETTE.sageDark), (draw - 0.2) * 1.2);
    if (mesa.h > 0.4 && slope > 0.12) out.lerp(tmp.setHex(PALETTE.cliff3), 0.35);
  }
  out.multiplyScalar(jitter);
}

/** The block's sides: the shallow section, compressed, as a museum model shows it. */
const BANDS: [number, number][] = [
  [-0.5, 0x8d5a3b], [-1.2, 0xa95a3e], [-1.9, 0xb8694a], [-2.8, 0xe3dacb], [-4.0, 0xa7a395], [-4.9, 0xc4a678], [-5.6, 0x8f8a6a], [-6.2, 0x4f4a45],
];
export const BLOCK_BOTTOM = -6.2;

function buildSkirt(heightAt: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  const sides: [number, number, number, number][] = [
    [-BLOCK, BLOCK, 1, 0], [BLOCK, BLOCK, 0, -1], [BLOCK, -BLOCK, -1, 0], [-BLOCK, -BLOCK, 0, 1],
  ];
  for (const [sx, sz, dx, dz] of sides) {
    for (let i = 0; i < N; i++) {
      const x0 = sx + dx * i * STEP, z0 = sz + dz * i * STEP, x1 = x0 + dx * STEP, z1 = z0 + dz * STEP;
      let top0 = heightAt(x0, z0), top1 = heightAt(x1, z1);
      for (const [y, hex] of BANDS) {
        const b0 = Math.min(y, top0 - 0.01), b1 = Math.min(y, top1 - 0.01);
        pos.push(x0, top0, z0, x0, b0, z0, x1, top1, z1, x1, top1, z1, x0, b0, z0, x1, b1, z1);
        c.setHex(hex).multiplyScalar(0.94 + 0.08 * Math.sin(i * 1.7 + y));
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
        top0 = b0;
        top1 = b1;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  m.name = "skirt";
  return m;
}

function buildPlinth(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: PALETTE.plinth, roughness: 0.55, metalness: 0.05 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(BLOCK * 2 + 2.4, 1.6, BLOCK * 2 + 2.4), wood);
  base.position.y = BLOCK_BOTTOM - 0.8;
  base.receiveShadow = true;
  const lip = new THREE.Mesh(new THREE.BoxGeometry(BLOCK * 2 + 3.4, 0.5, BLOCK * 2 + 3.4), wood);
  lip.position.y = BLOCK_BOTTOM - 1.85;
  g.add(base, lip);
  g.name = "plinth";
  return g;
}

/** A brass nameplate for the plinth's south face, drawn once the type has loaded. */
export function plaque(lines: [string, string]): THREE.Mesh {
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 128;
  const x = cv.getContext("2d")!;
  const grd = x.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, "#d6b26a");
  grd.addColorStop(0.5, "#b38a45");
  grd.addColorStop(1, "#8e6a32");
  x.fillStyle = grd;
  x.fillRect(0, 0, 1024, 128);
  x.strokeStyle = "rgba(60,40,15,0.65)";
  x.lineWidth = 4;
  x.strokeRect(10, 10, 1004, 108);
  x.fillStyle = "#3b2812";
  x.textAlign = "center";
  x.font = "800 50px 'Big Shoulders Stencil Display', 'Barlow Condensed', sans-serif";
  x.fillText(lines[0], 512, 62);
  x.font = "600 26px 'Barlow Condensed', sans-serif";
  x.fillText(lines[1], 512, 100);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 1.4), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.6 }));
  m.position.set(0, BLOCK_BOTTOM - 0.82, BLOCK + 1.205);
  m.name = "plaque";
  return m;
}
