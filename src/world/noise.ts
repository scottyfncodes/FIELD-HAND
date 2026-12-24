/**
 * One small tiling texture that every surface's grain is read from, so the land, the rock and the
 * iron can all have detail without shipping an image or paying for noise in the shader.
 *   r  broad fractal noise     g  fine fractal noise
 *   b  distance to the nearest edge of a jittered cell     a  that cell's own random number
 */
import * as THREE from "three";

const SIZE = 256;

function build(): THREE.DataTexture {
  let a = 90210;
  const rnd = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const lattice = (n: number) => Float32Array.from({ length: n * n }, rnd);
  const octave = (g: Float32Array, n: number, x: number, y: number) => {
    const fx = (x / SIZE) * n, fy = (y / SIZE) * n, x0 = Math.floor(fx), y0 = Math.floor(fy);
    let u = fx - x0, v = fy - y0;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
    return (g[y0 * n + x0]! * (1 - u) + g[y0 * n + x1]! * u) * (1 - v) + (g[y1 * n + x0]! * (1 - u) + g[y1 * n + x1]! * u) * v;
  };
  const broad = [4, 8, 16, 32].map((n) => [n, lattice(n)] as const), fine = [32, 64, 128].map((n) => [n, lattice(n)] as const);
  const N = 16, px = lattice(N), py = lattice(N), id = lattice(N);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let r = 0, f = 0, amp = 0.53;
      for (const [n, g] of broad) { r += octave(g, n, x, y) * amp; amp *= 0.53; }
      amp = 0.56;
      for (const [n, g] of fine) { f += octave(g, n, x, y) * amp; amp *= 0.56; }
      const gx = (x / SIZE) * N, gy = (y / SIZE) * N, cx = Math.floor(gx), cy = Math.floor(gy);
      let d1 = 9, d2 = 9, who = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = ((cy + j + N) % N) * N + ((cx + i + N) % N);
          const d = Math.hypot(cx + i + 0.05 + px[k]! * 0.9 - gx, cy + j + 0.05 + py[k]! * 0.9 - gy);
          if (d < d1) { d2 = d1; d1 = d; who = id[k]!; } else if (d < d2) d2 = d;
        }
      }
      const o = (y * SIZE + x) * 4;
      data[o] = r * 255;
      data[o + 1] = f * 255;
      data[o + 2] = Math.min(1, d2 - d1) * 255;
      data[o + 3] = who * 255;
    }
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Shared by every material (a uniform object, so one texture is bound everywhere). */
export const NOISE = { value: build() };

/** Bend a normal by a height field, from the screen's own derivatives: relief without a normal map. */
export const BUMP_GLSL = /* glsl */ `
vec3 bumpNormal(vec3 pos, vec3 n, float h, float k) {
  vec3 dx = dFdx(pos), dy = dFdy(pos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  // Edge-on, a pixel spans too much ground for its slope to mean anything: ease the relief out.
  float face = clamp(abs(dot(n, normalize(pos))) * 2.2, 0.0, 1.0);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * k * face * face;
  g /= 1.0 + length(g) / max(abs(det) * 0.9, 1e-9);
  return normalize(abs(det) * n - g);
}`;
