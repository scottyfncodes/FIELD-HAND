/** Lease roads: caliche ribbons draped on the land, grown along their length when built. */
import * as THREE from "three";
import type { Terrain } from "./terrain";
import { NOISE } from "./noise";

export type Route = [number, number][];

export const COUNTY_Z = 45.4;
export const GATE_X = 4;
const TRUNK: Route = [[GATE_X, COUNTY_Z], [GATE_X, 40], [4.4, 34]];

export const PAD_ROUTES: Record<string, Route> = {
  A: [...TRUNK, [0, 30], [-10, 26.4], [-19, 21.8], [-22.4, 19.4]],
  B: [...TRUNK, [1.2, 24], [-3, 12], [-6, 2], [-12, -10], [-20.4, -18.6]],
  C: [...TRUNK, [9, 29.2], [12.6, 27.2]],
  D: [...TRUNK, [8, 22], [11, 10], [13, 3], [17, -8], [19.4, -12.6]],
};
export const BATTERY_AT: [number, number] = [11.5, 37.2];
export const BATTERY_ROUTE: Route = [[GATE_X, COUNTY_Z], [GATE_X, 40], [4.3, 37.6], [9.2, 37.4]];

/** Points every `step` units along a polyline, smoothed with Chaikin's corner cutting. */
export function densify(route: Route, step = 0.4): Route {
  let pts = route.map((p) => [...p] as [number, number]);
  for (let it = 0; it < 3; it++) {
    const out: Route = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(pts[pts.length - 1]!);
    pts = out;
  }
  const res: Route = [pts[0]!];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t <= len) {
      res.push([ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len]);
      t += step;
    }
    carry = len - (t - step);
  }
  res.push(pts[pts.length - 1]!);
  return res;
}

export class Road {
  readonly mesh: THREE.Mesh;
  readonly points: Route;
  private triCount: number;

  constructor(t: Terrain, route: Route, width: number, color: number, lift = 0.05, paved = false) {
    this.points = densify(route);
    const pos: number[] = [], col: number[] = [], across: number[] = [];
    const c = new THREE.Color();
    const n = this.points.length;
    const edge = (i: number, side: number) => {
      const [x, z] = this.points[i]!;
      const [px, pz] = this.points[Math.max(0, i - 1)]!, [nx, nz] = this.points[Math.min(n - 1, i + 1)]!;
      let dx = nx - px, dz = nz - pz;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const ex = x - dz * side * width * 0.5, ez = z + dx * side * width * 0.5;
      return [ex, t.heightAt(ex, ez) + lift, ez] as const;
    };
    for (let i = 0; i < n - 1; i++) {
      const a = edge(i, -1), b = edge(i, 1), cc = edge(i + 1, -1), d = edge(i + 1, 1);
      pos.push(...a, ...b, ...cc, ...cc, ...b, ...d);
      const v = paved ? 1 : 0.94 + 0.12 * Math.sin(i * 1.31) * Math.cos(i * 0.47);
      c.setHex(color).multiplyScalar(v);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      across.push(-1, i, 1, i, -1, i + 1, -1, i + 1, 1, i, 1, i + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("aAcross", new THREE.Float32BufferAttribute(across, 2));
    g.computeVertexNormals();
    this.triCount = pos.length / 3;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // Ragged shoulders that feather into the land, two worn wheel tracks and a crown of loose gravel
    // (or, on the county road, tar with patched seams and a broken yellow line).
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNoise = NOISE;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aAcross;\nvarying vec2 vAc;\nvarying vec2 vRd;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAc = aAcross;\nvRd = position.xz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vAc;\nvarying vec2 vRd;\nuniform sampler2D uNoise;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec4 n1 = texture2D(uNoise, vRd * 0.17), n2 = texture2D(uNoise, vRd * 0.9);
          float ax = abs(vAc.x);
          float shoulder = ax + (n1.r - 0.5) * ${paved ? "0.25" : "0.7"} + (n2.g - 0.5) * 0.3;
          diffuseColor.a = 1.0 - smoothstep(${paved ? "0.86, 0.98" : "0.62, 0.95"}, shoulder);
          diffuseColor.rgb *= 0.82 + 0.36 * n2.g;
          ${paved
            ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.37, 0.24), smoothstep(0.66, 0.9, shoulder) * 0.7);
               diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.62, 0.66, n1.r);
               diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.53, 0.12), smoothstep(0.055, 0.035, ax) * step(fract(vAc.y * 0.18), 0.55) * (0.5 + 0.5 * n2.g));`
            : `float rut = smoothstep(0.20, 0.06, abs(ax - 0.36));
               diffuseColor.rgb *= mix(1.0, 0.80, rut) * mix(0.90, 1.0, smoothstep(0.0, 0.2, ax));`}`);
    };
    mat.customProgramCacheKey = () => (paved ? "tar" : "caliche");
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.receiveShadow = true;
  }

  /** 0..1 of the road laid. */
  setGrowth(f: number): void {
    const tris = Math.floor((this.triCount / 6) * Math.min(1, Math.max(0, f))) * 6;
    this.mesh.geometry.setDrawRange(0, tris);
  }

  static caliche(t: Terrain, route: Route): Road {
    return new Road(t, route, 0.92, 0xe8d3a6, 0.05);
  }
}
