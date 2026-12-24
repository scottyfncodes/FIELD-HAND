/**
 * The diorama block: a heightfield of rolling caliche country cut by Caprock Draw, two mesas and a
 * butte, standing on stratified sides and a walnut plinth, on the survey map it was made from.
 */
import * as THREE from "three";
import { noise2, PADS } from "../sim/geology";
import { BLOCK, RENDER_SEED, toWorldX, toWorldZ } from "./coords";
import { BUMP_GLSL, NOISE } from "./noise";
import { TIME } from "./kit";

const N = 176;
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

/** The stock pond, where the draw widens: centre, radius and water level (set when the land is built). */
export const POND = { x: 31.5, z: 4.4, r: 3.3, y: 0 };
/** The county road's cut, which the mesa's skirts give way to (see roads.ts). */
const ROAD_CUT_Z = 45.4;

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

/** Height of a mesa's side at `t` units out from its rim (1 on top): cap rock, bench, second cliff, talus. */
function mesaProfile(t: number): number {
  if (t <= 0) return 1;
  const cliff1 = 0.36 * smooth(0, 0.65, t);
  const bench = 0.05 * smooth(0.65, 1.35, t);
  const cliff2 = 0.24 * smooth(1.3, 1.9, t);
  const u = Math.min(1, Math.max(0, (t - 1.7) / 3.2));
  return Math.max(0, 1 - cliff1 - bench - cliff2 - 0.35 * (1 - (1 - u) ** 2.2));
}

/** 0 off the mesa, 1 on its cap rock; with the cliffs and talus between. */
export function mesaFactor(x: number, z: number): { h: number; cap: number } {
  let h = 0, cap = 0;
  for (const m of MESAS) {
    const d = Math.hypot(x - m.x, z - m.z);
    if (d > m.r * 1.35 + 5.5) continue;
    const ang = Math.atan2(z - m.z, x - m.x);
    // Buttresses and gullies: the rim wanders, and the talus is cut by runnels.
    const rim = 0.14 * Math.sin(ang * 3 + m.x) + 0.08 * Math.sin(ang * 7 + m.z);
    const flute = Math.abs(Math.sin(ang * 11 + m.x * 1.7 + Math.sin(ang * 5) * 1.3));
    const r = m.r * (1 + rim) - 0.75 * (1 - flute) * smooth(-2.5, 0.5, d - m.r * (1 + rim));
    const t = d - r;
    const gully = smooth(1.8, 3, t) * (1 - smooth(3.6, 5, t)) * (0.5 - flute) * 0.5;
    h = Math.max(h, m.h * mesaProfile(t) - gully);
    cap = Math.max(cap, 1 - smooth(-0.5, 0.1, t));
  }
  const cut = smooth(1.0, 3.2, Math.abs(z - ROAD_CUT_Z));
  return { h: h * cut, cap: cap * cut };
}

export function drawFactor(x: number, z: number): number {
  const wobble = n("draw-w", x, z, 7) * 1.6;
  const d = distToPolyline(x, z + wobble, DRAW_PATH);
  return Math.exp(-((d / 2.4) ** 2));
}

const pondDist = (x: number, z: number) => {
  const a = Math.atan2(z - POND.z, x - POND.x);
  return Math.hypot((x - POND.x) * 0.8, z - POND.z) / (POND.r * (1 + 0.13 * Math.sin(a * 2 + 1) + 0.08 * Math.sin(a * 5)));
};

function rolling(x: number, z: number, fine: number): number {
  return 1.9 * n("roll", x, z, 24) + 0.6 * n("roll2", x, z, 9) + fine + 0.012 * x + 0.9;
}

function rawHeight(x: number, z: number): number {
  let h = rolling(x, z, 0.14 * n("roll3", x, z, 3.2));
  // The draw: a gentle valley with a cut bank and a flat sandy bed.
  const draw = drawFactor(x, z);
  h -= 1.0 * draw + 0.42 * smooth(0.52, 0.8, draw);
  const mesa = mesaFactor(x, z).h;
  if (mesa > 0) h = Math.max(h, mesa + 1.0 * n("roll", x, z, 24));
  const pond = pondDist(x, z);
  if (pond < 1.9) {
    const k = 1 - smooth(1.05, 1.9, pond);
    h = h * (1 - k) + (POND.y + 0.16 - 0.75 * (1 - smooth(0.2, 1.15, pond))) * k;
  }
  for (const p of PADS) {
    const px = toWorldX(p.x), pz = toWorldZ(p.y);
    const d = Math.max(Math.abs(x - px), Math.abs(z - pz));
    if (d > 4) continue;
    const k = 1 - smooth(2.6, 3.8, d);
    if (k > 0) h = h * (1 - k) + padBase(px, pz) * k;
  }
  return h;
}

function padBase(px: number, pz: number): number {
  return rolling(px, pz, 0) - 1.35 * drawFactor(px, pz) + 0.05;
}

export interface Terrain {
  group: THREE.Group;
  heightAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
}

export function buildTerrain(): Terrain {
  POND.y = rolling(POND.x, POND.z, 0) - 1.75;
  const W = N + 1;
  const H = new Float32Array(W * W);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * W + i] = rawHeight(-BLOCK + i * STEP, -BLOCK + j * STEP);
  const hv = (i: number, j: number) => H[Math.min(N, Math.max(0, j)) * W + Math.min(N, Math.max(0, i))]!;

  // Same triangulation as the mesh below, so props sit exactly on the ground.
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

  // What the ground is made of, per vertex; the shader breaks the edges up with its own grain.
  const pos = new Float32Array(W * W * 3), nor = new Float32Array(W * W * 3), mat = new Float32Array(W * W * 4), tone = new Float32Array(W * W);
  const v = new THREE.Vector3();
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const k = j * W + i, x = -BLOCK + i * STEP, z = -BLOCK + j * STEP, h = H[k]!;
      pos.set([x, h, z], k * 3);
      v.set(hv(i - 1, j) - hv(i + 1, j), 2 * STEP, hv(i, j - 1) - hv(i, j + 1)).normalize();
      nor.set([v.x, v.y, v.z], k * 3);
      // Hollows and cliff feet lose light: how far the land around stands above this point.
      let open = 0;
      for (const [r, w] of [[2, 0.5], [5, 0.32], [9, 0.18]] as const) {
        const around = (hv(i - r, j) + hv(i + r, j) + hv(i, j - r) + hv(i, j + r)) / 4;
        open += w * Math.max(-0.5, (around - h) / (r * STEP * 0.55));
      }
      const mesa = mesaFactor(x, z);
      const cliff = mesa.h > 0.8 ? smooth(0.1, 0.42, 1 - v.y) : 0;
      const talus = mesa.h > 0.25 ? 0.75 * smooth(0.02, 0.1, 1 - v.y) : 0;
      const grass = n("grass", x, z, 7) + 0.3 * n("grass2", x, z, 1.6) + 0.5 * drawFactor(x, z);
      const bed = Math.max(drawFactor(x, z), 1.05 - 0.35 * pondDist(x, z));
      mat.set([Math.max(cliff, talus * 0.55), bed, 0.5 + 0.42 * grass - cliff, mesa.cap], k * 4);
      tone[k] = Math.min(1.12, Math.max(0.42, 1 - open * 0.62));
    }
  }
  const idx = new Uint16Array(N * N * 6);
  let o = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      idx.set((i + j) % 2 === 0 ? [a, c, b, d, b, c] : [a, d, b, a, c, d], o);
      o += 6;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("aMat", new THREE.BufferAttribute(mat, 4));
  geo.setAttribute("aTone", new THREE.BufferAttribute(tone, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial());
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = "terrain";

  const group = new THREE.Group();
  group.add(mesh, buildSkirt(heightAt), buildPlinth(), buildPond());
  return { group, heightAt, slopeAt };
}

const hex = (h: number) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

/** The ground's own shader, on top of the standard lighting. `vWorld`, `vMat` and `vTone` come from the mesh. */
export const LAND_GLSL = {
  vertex: /* glsl */ `
    attribute vec4 aMat;
    attribute float aTone;
    varying vec4 vMat;
    varying float vTone;
    varying vec3 vWorld;`,
  fragment: /* glsl */ `
    varying vec4 vMat;
    varying float vTone;
    varying vec3 vWorld;
    uniform sampler2D uNoise;
    uniform float uTime;
    float gH;
    ${BUMP_GLSL}
    vec3 land() {
      vec2 w = vWorld.xz;
      vec4 a = texture2D(uNoise, w * 0.021), b = texture2D(uNoise, w * 0.13 + 0.31), c = texture2D(uNoise, w * 0.62 + 0.17);
      float brk = (b.r - 0.5) * 1.1 + (c.g - 0.5) * 0.5;
      // Bare ground: pale caliche to red sand, in drifts.
      vec3 col = mix(${hex(0xd0a974)}, ${hex(0xa8653f)}, smoothstep(0.30, 0.74, a.r * 0.8 + b.r * 0.25 - 0.02) * 0.86);
      col = mix(col, ${hex(0xe6cd9e)}, smoothstep(0.50, 0.90, b.g + (a.g - 0.5) * 0.8) * 0.5);
      col *= 0.80 + 0.42 * c.g;
      gH = c.g * 0.030 + b.r * 0.05;
      // Grama grass, in clumps with bare earth between.
      float g = smoothstep(0.52, 0.74, vMat.z + brk * 0.62);
      vec3 gc = mix(${hex(0x8d8a4c)}, ${hex(0xb9a45e)}, smoothstep(0.35, 0.65, c.r + (b.a - 0.5) * 0.25));
      col = mix(col, gc * (0.68 + 0.55 * c.g), g * 0.86);
      gH += g * c.b * 0.05;
      // The draw: washed sand, rippled, with cracked mud where water last stood.
      float s = smoothstep(0.52, 0.74, vMat.y + brk * 0.16);
      float crack = smoothstep(0.0, 0.10, b.b);
      vec3 sc = mix(${hex(0xdcc294)}, ${hex(0xc09a68)}, b.r) * (0.86 + 0.25 * c.g);
      sc = mix(sc, sc * mix(0.62, 1.04, crack), smoothstep(0.82, 0.96, vMat.y));
      col = mix(col, sc, s);
      gH += s * crack * 0.02 * smoothstep(0.8, 0.95, vMat.y);
      // Stones.
      float stone = smoothstep(0.86, 0.89, b.a) * smoothstep(0.42, 0.56, b.b) * (1.0 - s) * (0.35 + vMat.x * 1.4);
      col = mix(col, ${hex(0xc9a98a)} * (0.65 + 0.5 * c.g), clamp(stone, 0.0, 1.0) * 0.8);
      gH += stone * 0.07;
      // Cliffs: beds of red mudstone and pale sand under a hard cap, streaked where the rain runs.
      float rk = smoothstep(0.34, 0.60, vMat.x + brk * 0.18);
      if (rk > 0.004) {
        float y = vWorld.y + (a.r - 0.5) * 1.6 + (b.r - 0.5) * 0.22;
        float bed = texture2D(uNoise, vec2(0.37 + a.g * 0.01, y * 0.165)).r;
        float thin = texture2D(uNoise, vec2((w.x + w.y) * 0.006, y * 0.72)).g;
        vec3 r = mix(${hex(0x7f3223)}, ${hex(0xb9603a)}, smoothstep(0.36, 0.60, bed));
        r = mix(r, ${hex(0xe0a878)}, smoothstep(0.58, 0.70, bed * 0.6 + thin * 0.45));
        r = mix(r, ${hex(0xe9d3a8)}, smoothstep(0.35, 0.85, vMat.w));
        float streak = texture2D(uNoise, vec2((w.x - w.y) * 0.19, y * 0.03)).g;
        r *= 0.62 + 0.42 * thin + 0.34 * streak;
        col = mix(col, r, rk);
        gH = mix(gH, thin * 0.16 + streak * 0.12, rk);
      }
      // Pale scree and juniper duff on the mesa tops.
      col = mix(col, mix(${hex(0xc7ab74)}, ${hex(0x7d8250)}, smoothstep(0.4, 0.7, b.r)) * (0.78 + 0.4 * c.g), smoothstep(0.75, 1.0, vMat.w) * (1.0 - rk) * 0.75);
      // Shadows of clouds that are never seen, drifting over the lease.
      vec2 cw = w * 0.0052 - vec2(uTime * 0.0021, uTime * 0.0007);
      float cloud = smoothstep(0.54, 0.67, texture2D(uNoise, cw).r);
      return col * vTone * mix(vec3(1.0), vec3(0.60, 0.64, 0.74), cloud);
    }`,
};

/** The sides of the block and its plinth share this: world position, noise and relief for a standard material. */
function solid<M extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(mat: M, key: string, body: string, bump: number): M {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = NOISE;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\nuniform sampler2D uNoise;\nfloat gH = 0.0;\n${BUMP_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${body}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\nnormal = bumpNormal(-vViewPosition, normal, gH, ${bump.toFixed(2)});`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** The block's sides: the shallow section, compressed, as a museum model shows it. */
const BANDS: [number, number][] = [
  [-0.5, 0x9a5435], [-1.2, 0xb0573d], [-1.9, 0xc2694a], [-2.8, 0xe5dccb], [-4.0, 0xa9a596], [-4.9, 0xc8a878], [-5.6, 0x8f8a6a], [-6.2, 0x4a4440],
];
export const BLOCK_BOTTOM = -6.2;

function buildSkirt(heightAt: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  const sides: [number, number, number, number][] = [
    [-BLOCK, BLOCK, 1, 0], [BLOCK, BLOCK, 0, -1], [BLOCK, -BLOCK, -1, 0], [-BLOCK, -BLOCK, 0, 1],
  ];
  // The beds roll a little along each face, as real ones do.
  const lie = (y: number, x: number, z: number) => (y <= BLOCK_BOTTOM ? y : y + 0.32 * n("lie", x + y * 0.7, z, 17) + 0.1 * n("lie2", x, z, 5));
  for (const [sx, sz, dx, dz] of sides) {
    for (let i = 0; i < N; i++) {
      const x0 = sx + dx * i * STEP, z0 = sz + dz * i * STEP, x1 = x0 + dx * STEP, z1 = z0 + dz * STEP;
      let top0 = heightAt(x0, z0), top1 = heightAt(x1, z1);
      for (const [y, hexv] of BANDS) {
        const b0 = Math.min(lie(y, x0, z0), top0 - 0.01), b1 = Math.min(lie(y, x1, z1), top1 - 0.01);
        pos.push(x0, top0, z0, x0, b0, z0, x1, top1, z1, x1, top1, z1, x0, b0, z0, x1, b1, z1);
        c.setHex(hexv);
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
  const m = new THREE.Mesh(geo, solid(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), "skirt", /* glsl */ `
    float al = vWorld.x + vWorld.z;
    vec4 a = texture2D(uNoise, vec2(al * 0.03, vWorld.y * 0.05));
    float yy = vWorld.y + (a.r - 0.5) * 0.5;
    float thin = texture2D(uNoise, vec2(al * 0.012, yy * 0.55)).g;
    vec4 c4 = texture2D(uNoise, vec2(al, vWorld.y) * 0.31);
    diffuseColor.rgb *= (0.62 + 0.62 * thin) * (0.86 + 0.3 * c4.g);
    diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(${BLOCK_BOTTOM.toFixed(1)}, ${(BLOCK_BOTTOM + 1.4).toFixed(1)}, vWorld.y));
    gH = thin * 0.12 + c4.g * 0.04;`, 1.2));
  m.receiveShadow = true;
  m.name = "skirt";
  return m;
}

function buildPlinth(): THREE.Group {
  const g = new THREE.Group();
  const wood = solid(new THREE.MeshStandardMaterial({ color: 0x6d4229, roughness: 0.38, metalness: 0 }), "walnut", /* glsl */ `
    // Walnut: long grain, a slow figure, and pores.
    float al = abs(vWorld.z) > ${(BLOCK + 0.5).toFixed(1)} ? vWorld.x : vWorld.z;
    float up = vWorld.y;
    float fig = texture2D(uNoise, vec2(al * 0.012, up * 0.16)).r;
    float gr = texture2D(uNoise, vec2(al * 0.02, up * 1.1 + fig * 1.4)).g;
    diffuseColor.rgb *= 0.38 + 0.75 * gr + 0.45 * (fig - 0.5);`, 0.4);
  const layer = (out: number, h: number, y: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(BLOCK * 2 + out * 2, h, BLOCK * 2 + out * 2), m);
    b.position.y = y;
    b.receiveShadow = b.castShadow = true;
    g.add(b);
  };
  const brass = new THREE.MeshStandardMaterial({ color: 0xc79a4c, roughness: 0.32, metalness: 0.55 });
  layer(0.35, 0.14, BLOCK_BOTTOM - 0.02, brass);
  layer(1.2, 1.75, BLOCK_BOTTOM - 0.95, wood);
  layer(1.75, 0.38, BLOCK_BOTTOM - 2.0, wood);
  g.name = "plinth";
  return g;
}
export const TABLE_Y = BLOCK_BOTTOM - 2.2;

/** Water: dark, still, and full of sky. */
function buildPond(): THREE.Mesh {
  const geo = new THREE.CircleGeometry(POND.r * 1.75, 40);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.42, transparent: true, opacity: 0.93 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = NOISE;
    sh.uniforms.uTime = TIME;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = position.xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vW;\nuniform sampler2D uNoise;\nuniform float uTime;")
      .replace("#include <color_fragment>", `
        float shoal = length(vW) / ${POND.r.toFixed(1)} + (texture2D(uNoise, vW * 0.07).r - 0.5) * 0.9;
        diffuseColor.rgb = mix(vec3(0.045, 0.115, 0.12), vec3(0.30, 0.25, 0.13), smoothstep(0.55, 1.25, shoal));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 rp = vec2(texture2D(uNoise, vW * 0.21 + uTime * vec2(0.013, 0.006)).g, texture2D(uNoise, vW.yx * 0.24 - uTime * vec2(0.009, 0.011)).g) - 0.5;
        normal = normalize(normal + (viewMatrix * vec4(rp.x, 0.0, rp.y, 0.0)).xyz * 0.7);`);
  };
  const m = new THREE.Mesh(geo, mat);
  m.position.set(POND.x, POND.y, POND.z);
  m.receiveShadow = true;
  m.name = "pond";
  return m;
}

/**
 * The table: the quadrangle sheet the model was made from, contours, section lines and all, running
 * out into the haze. The plinth's shade is worked out here, so it is there at any zoom.
 */
export function buildTable(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1400, 1400);
  geo.rotateX(-Math.PI / 2);
  const edge = BLOCK + 1.75;
  const mat = solid(new THREE.MeshLambertMaterial(), "table", /* glsl */ `
    vec2 w = vWorld.xz;
    vec4 a = texture2D(uNoise, w * 0.0046 + 0.21), f = texture2D(uNoise, w * 0.09);
    vec3 paper = ${hex(0xcfc6ac)} * (0.90 + 0.16 * f.g);
    // Woodland tint, as the Survey prints it, in the breaks.
    paper = mix(paper, ${hex(0xa3b08c)}, smoothstep(0.52, 0.56, texture2D(uNoise, w * 0.0068 + 0.6).r) * 0.45);
    float lv = (a.r + (texture2D(uNoise, w * 0.021).r - 0.5) * 0.10) * 34.0;
    float fw = max(fwidth(lv), 1e-4);
    float thin = 1.0 - smoothstep(0.0, fw * 1.3, abs(fract(lv - 0.5) - 0.5));
    float l5 = lv / 5.0, fw5 = fw / 5.0;
    float index = 1.0 - smoothstep(fw5 * 0.8, fw5 * 2.2, abs(fract(l5 - 0.5) - 0.5));
    float dense = 1.0 - smoothstep(0.25, 0.7, fw);
    paper = mix(paper, ${hex(0xa27a55)}, max(thin * 0.30, index * 0.55) * dense);
    // Section lines, a mile apart, in the Survey's red.
    vec2 sc = abs(fract(w / 80.0) - 0.5) * 80.0;
    vec2 sw = fwidth(w);
    float sec = max(1.0 - smoothstep(sw.x, sw.x * 2.2, abs(sc.x - 0.0)), 1.0 - smoothstep(sw.y, sw.y * 2.2, abs(sc.y - 0.0)));
    paper = mix(paper, ${hex(0xa3372b)}, sec * 0.55);
    // Folds in the sheet.
    vec2 fo = abs(fract(w / 150.0 + 0.5) - 0.5) * 150.0;
    paper *= 1.0 - 0.13 * exp(-min(fo.x, fo.y) * 0.9);
    vec2 q = abs(w) - ${edge.toFixed(2)};
    float dOut = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    diffuseColor.rgb = paper * (1.0 - 0.72 * exp(-max(dOut, 0.0) * 0.36)) * mix(0.42, 1.0, 1.0 - smoothstep(60.0, 230.0, length(w)) * 0.35);`, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.y = TABLE_Y;
  m.receiveShadow = true;
  m.name = "table";
  return m;
}

/** The sheet's own title block, printed on the map in front of the model. */
export function mapTitle(): THREE.Mesh {
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 256;
  const x = cv.getContext("2d")!;
  x.fillStyle = x.strokeStyle = "#4a2f1c";
  x.textAlign = "center";
  x.font = "700 34px 'Barlow Condensed', sans-serif";
  x.fillText("UNITED STATES GEOLOGICAL SURVEY", 512, 44);
  x.font = "800 82px 'Big Shoulders Stencil Display', 'Barlow Condensed', sans-serif";
  x.fillText("CAPROCK DRAW QUADRANGLE", 512, 130);
  x.font = "600 30px 'Barlow Condensed', sans-serif";
  x.fillText("TEXAS · ECTOR CO.      7.5 MINUTE SERIES      SCALE 1:24 000", 512, 178);
  for (let i = 0; i < 8; i++) {
    x.fillStyle = i % 2 ? "rgba(74,47,28,0.05)" : "#4a2f1c";
    x.fillRect(272 + i * 60, 202, 60, 10);
  }
  x.lineWidth = 2;
  x.strokeRect(272, 202, 480, 10);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const geo = new THREE.PlaneGeometry(44, 11);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.85, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.position.set(0, TABLE_Y + 0.02, BLOCK + 17);
  m.receiveShadow = true;
  m.name = "map-title";
  return m;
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
  const m = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 1.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.15 }));
  m.position.set(0, BLOCK_BOTTOM - 0.95, BLOCK + 1.215);
  m.name = "plaque";
  return m;
}
