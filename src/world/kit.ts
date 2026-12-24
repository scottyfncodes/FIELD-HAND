/**
 * A small kit for low-poly models: primitives are baked into one vertex-coloured, flat-shaded
 * geometry per object (one draw call), and only the parts that move stay separate meshes. The bake
 * also paints in what light a corner would lose, and the materials wear: dust low down, grime above.
 */
import * as THREE from "three";
import { NOISE } from "./noise";

/** Shared clock and lamp level, for the shaders that need them. */
export const TIME = { value: 0 };
export const LAMPS = { value: 0 };
/** World-units to pixels for point sprites. */
export const POINT_SCALE = { value: 700 };

/** West Texas gets on everything: grain, streaks and a skirt of caliche dust. `sway` bends tops in the wind. */
function weather<M extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(mat: M, dust: number, grime: number, sway = false): M {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = NOISE;
    sh.uniforms.uTime = TIME;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vObj;\nuniform float uTime;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvObj = position;${sway ? `
        #ifdef USE_INSTANCING
          vec2 at = instanceMatrix[3].xz;
          float gust = sin(uTime * 1.1 + at.x * 0.16 + at.y * 0.11) * 0.5 + 0.5;
          transformed.xz += vec2(1.0, 0.35) * position.y * position.y * (0.05 * gust + 0.022 * sin(uTime * 3.7 + at.x * 1.7 + at.y));
        #endif` : ""}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;\nuniform sampler2D uNoise;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec4 gr = texture2D(uNoise, vec2(vObj.x + vObj.z * 0.71, vObj.y + vObj.z * 0.37) * 0.55);
        diffuseColor.rgb *= 1.0 + (gr.g - 0.5) * ${grime.toFixed(2)} + (gr.r - 0.5) * ${(grime * 0.6).toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.45, 0.29), ${dust.toFixed(2)} * smoothstep(0.55, 0.0, vObj.y) * (0.35 + gr.r));`);
  };
  mat.customProgramCacheKey = () => `w${dust}${grime}${sway}`;
  return mat;
}

export const FLAT = weather(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.3, 0.42);
export const FLAT_METAL = weather(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.45 }), 0.22, 0.34);
/** Leaves and grass: matt, and never still. */
export const LEAF = weather(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0, 0.5, true);
/** Window glass and lamp lenses: dark by day, lit when the lamps are. */
export const GLASS = new THREE.MeshBasicMaterial({ color: 0x3a4a52 });
const GLASS_DAY = new THREE.Color(0x36464e), GLASS_LIT = new THREE.Color(0xffd58a);

/** Follow the mood: windows light up, bright metal reflects less sky. */
export function setLamps(k: number, sky: number): void {
  LAMPS.value = k;
  GLASS.color.copy(GLASS_DAY).lerp(GLASS_LIT, k);
  FLAT_METAL.envMapIntensity = sky;
}

/** Bulbs and headlights: soft discs of light that come up with the lamps. */
const GLOW = new THREE.ShaderMaterial({
  uniforms: { uScale: POINT_SCALE, uK: LAMPS },
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    attribute float aSize;
    attribute vec3 color;
    varying vec3 vC;
    uniform float uScale;
    void main() {
      vC = color;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      mv.z += 0.12;
      gl_PointSize = aSize * uScale / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vC;
    uniform float uK;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float a = pow(max(0.0, 1.0 - d), 3.0) * 0.75 + smoothstep(0.22, 0.08, d);
      gl_FragColor = vec4(vC * a * uK, 1.0);
      #include <colorspace_fragment>
    }`,
});

export function glows(at: [x: number, y: number, z: number, size: number, color: number][]): THREE.Points {
  const g = new THREE.BufferGeometry(), c = new THREE.Color();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at.flatMap(([x, y, z]) => [x, y, z]), 3));
  g.setAttribute("aSize", new THREE.Float32BufferAttribute(at.map((p) => p[3]), 1));
  g.setAttribute("color", new THREE.Float32BufferAttribute(at.flatMap((p) => { c.setHex(p[4]); return [c.r, c.g, c.b]; }), 3));
  const p = new THREE.Points(g, GLOW);
  p.renderOrder = 4;
  return p;
}

export class Baker {
  private parts: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private c = new THREE.Color();

  add(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    this.e.set(rx, ry, rz);
    return this.place(geo, color, new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e), new THREE.Vector3(sx, sy, sz));
  }

  private place(geo: THREE.BufferGeometry, color: number, at: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(this.m.compose(at, q, s));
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

  /** A flat shape in the x-y plane, given as points, `d` thick and centred on z. */
  plate(color: number, pts: [number, number][], d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return this.add(g, color, x, y, z, rx, ry, rz);
  }

  /** A strut between two points. */
  strut(color: number, r: number, a: THREE.Vector3, b: THREE.Vector3, seg = 4): this {
    const len = a.distanceTo(b);
    const dir = b.clone().sub(a).normalize();
    this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    return this.place(new THREE.CylinderGeometry(r, r, len, seg), color, a.clone().add(b).multiplyScalar(0.5), this.q, new THREE.Vector3(1, 1, 1));
  }

  /** A handrail: posts and two rails along a line. */
  rail(color: number, a: THREE.Vector3, b: THREE.Vector3, h = 0.13, posts = 4): this {
    const up = (v: THREE.Vector3, k: number) => v.clone().setY(v.y + k);
    for (let i = 0; i < posts; i++) {
      const p = a.clone().lerp(b, i / (posts - 1));
      this.strut(color, 0.008, p, up(p, h), 3);
    }
    return this.strut(color, 0.008, up(a, h), up(b, h), 3).strut(color, 0.006, up(a, h * 0.55), up(b, h * 0.55), 3);
  }

  /**
   * One geometry. `shade` is how much light the foot of the model and its undersides lose (0 none):
   * the contact shadow and ambient occlusion, painted into the vertices once.
   */
  geometry(shade = 0.38): THREE.BufferGeometry {
    const total = this.parts.reduce((s, g) => s + g.getAttribute("position").count, 0);
    const pos = new Float32Array(total * 3), col = new Float32Array(total * 3);
    let o = 0;
    for (const g of this.parts) {
      pos.set(g.getAttribute("position").array as Float32Array, o * 3);
      col.set(g.getAttribute("color").array as Float32Array, o * 3);
      o += g.getAttribute("position").count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.computeVertexNormals();
    if (shade > 0) {
      const nor = out.getAttribute("normal").array;
      let lo = Infinity, hi = -Infinity;
      for (let i = 1; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]!); hi = Math.max(hi, pos[i]!); }
      const reach = Math.max(0.05, Math.min(0.45, (hi - lo) * 0.5));
      for (let i = 0; i < pos.length; i += 3) {
        const foot = 1 - Math.min(1, (pos[i + 1]! - lo) / reach);
        const under = Math.max(0, -nor[i + 1]!);
        const k = 1 - shade * Math.max(foot * foot, under * 0.9);
        col[i]! *= k;
        col[i + 1]! *= k;
        col[i + 2]! *= k;
      }
    }
    return out;
  }

  mesh(material: THREE.Material = FLAT, shadows = true, shade = 0.38): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(shade), material);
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
