/**
 * The light. A handful of moods, each a whole lighting setup (sun, sky, haze, lamps), and a dome
 * that draws the sky, the far mesas and the stars. The world eases from one mood to the next as the
 * work changes: sunset on the title, long afternoon light on the lease, night while the rig is making
 * hole, first light when the well is down.
 */
import * as THREE from "three";
import { NOISE } from "./noise";

export type MoodName = "sunset" | "afternoon" | "night" | "dawn";

export interface Mood {
  /** Towards the sun (or the moon). */
  dir: THREE.Vector3;
  sun: THREE.Color;
  sunI: number;
  skyFill: THREE.Color;
  groundFill: THREE.Color;
  fillI: number;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  haze: THREE.Color;
  /** The far mesas. */
  ridge: THREE.Color;
  /** The sun's own glow in the sky. */
  glow: THREE.Color;
  stars: number;
  /** 0 by day, 1 when the rig, the windows and the headlights are lit. */
  lamps: number;
}

const mood = (dir: [number, number, number], sun: number, sunI: number, skyFill: number, groundFill: number, fillI: number,
  zenith: number, mid: number, horizon: number, haze: number, ridge: number, glow: number, stars: number, lamps: number): Mood => ({
  dir: new THREE.Vector3(...dir).normalize(), sun: new THREE.Color(sun), sunI, skyFill: new THREE.Color(skyFill), groundFill: new THREE.Color(groundFill), fillI,
  zenith: new THREE.Color(zenith), mid: new THREE.Color(mid), horizon: new THREE.Color(horizon), haze: new THREE.Color(haze), ridge: new THREE.Color(ridge), glow: new THREE.Color(glow), stars, lamps,
});

export const MOODS: Record<MoodName, Mood> = {
  sunset: mood([-0.90, 0.125, -0.42], 0xff9a52, 3.6, 0x8a86b0, 0x6b3f2c, 0.95, 0x27355a, 0xb4586a, 0xffb060, 0xe08a58, 0x5a2f42, 0xffd08a, 0.25, 0.75),
  afternoon: mood([-0.76, 0.5, 0.42], 0xffdba6, 3.7, 0xa9c8e8, 0x8a6242, 1.05, 0x3f7f9c, 0x9fc4c0, 0xf4dcae, 0xe6cda0, 0xa98a78, 0xfff0c8, 0, 0),
  night: mood([-0.5, 0.62, 0.6], 0x9dbcf0, 1.7, 0x40609a, 0x2c2430, 1.0, 0x070d1e, 0x17274a, 0x5a4a62, 0x2a3350, 0x0e1322, 0xdfe6ff, 1, 1),
  dawn: mood([0.74, 0.3, 0.6], 0xffc49a, 3.3, 0xa8b4dc, 0x7a5244, 1.0, 0x4a6f9c, 0xd9a8a4, 0xffd7a6, 0xe6bd9c, 0x8c6a78, 0xffe6bc, 0, 0.35),
};

/** The mood on show: eased towards, never cut to. */
export class Light {
  readonly now: Mood;
  private want: Mood;
  private rate = 0.8;
  private settled = false;

  constructor(name: MoodName) {
    this.want = MOODS[name];
    this.now = copyMood(this.want);
  }

  to(name: MoodName, seconds = 2.4): void {
    this.want = MOODS[name];
    this.rate = 3 / Math.max(0.01, seconds);
    this.settled = false;
  }

  /** True while the light is still moving. */
  update(dt: number): boolean {
    if (this.settled) return false;
    const k = 1 - Math.exp(-dt * this.rate), a = this.now, b = this.want;
    a.dir.lerp(b.dir, k).normalize();
    for (const c of ["sun", "skyFill", "groundFill", "zenith", "mid", "horizon", "haze", "ridge", "glow"] as const) a[c].lerp(b[c], k);
    for (const n of ["sunI", "fillI", "stars", "lamps"] as const) a[n] += (b[n] - a[n]) * k;
    if (a.dir.distanceTo(b.dir) + Math.abs(a.sunI - b.sunI) + Math.abs(a.lamps - b.lamps) < 0.004) this.settled = true;
    return true;
  }
}

function copyMood(m: Mood): Mood {
  return {
    ...m, dir: m.dir.clone(), sun: m.sun.clone(), skyFill: m.skyFill.clone(), groundFill: m.groundFill.clone(), zenith: m.zenith.clone(), mid: m.mid.clone(),
    horizon: m.horizon.clone(), haze: m.haze.clone(), ridge: m.ridge.clone(), glow: m.glow.clone(),
  };
}

const vert = /* glsl */ `
varying vec3 vD;
void main() {
  vD = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;
const frag = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uZenith, uMid, uHorizon, uHaze, uRidge, uGlow, uDir;
uniform float uStars, uTime, uUnder;
varying vec3 vD;
// Flat-topped country: noise pushed towards tables and gaps.
float mesas(float az, float seed, float f) {
  float n = textureLod(uNoise, vec2(az * f, seed), 0.0).r;
  float m = smoothstep(0.50, 0.54, n) * 0.65 + smoothstep(0.58, 0.61, n) * 0.35;
  return m + 0.18 * textureLod(uNoise, vec2(az * f * 3.0, seed + 0.4), 0.0).r;
}
void main() {
  vec3 d = normalize(vD);
  float az = atan(d.z, d.x) / 6.2831853;
  float y = d.y;
  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.26, y));
  c = mix(c, uZenith, smoothstep(0.16, 0.75, y));
  float s = max(0.0, dot(d, uDir));
  float low = 1.0 - smoothstep(0.0, 0.55, abs(y));
  c = mix(c, uGlow, clamp(pow(s, 5.0) * 0.38 * low + pow(s, 60.0) * 0.55, 0.0, 1.0));
  // High thin cloud, lit from the sun's side.
  if (y > 0.015) {
    vec2 cp = d.xz / (y + 0.16) * 0.055 + vec2(uTime * 0.0006, 0.0);
    float n = texture2D(uNoise, cp * vec2(0.8, 2.6)).r * 0.65 + texture2D(uNoise, cp * vec2(2.3, 7.0) + 0.3).r * 0.35;
    float cl = smoothstep(0.50, 0.74, n) * smoothstep(0.015, 0.14, y) * (1.0 - uStars * 0.75);
    c = mix(c, mix(uHorizon, uGlow, 0.35 + 0.65 * pow(s, 3.0)), cl * 0.62);
  }
  if (uStars > 0.02 && y > 0.02) {
    // One star to a cell of equal size on the dome; few bright, most faint.
    float el = asin(min(y, 1.0)) * 26.0, row = floor(el);
    float n = floor(6.2831853 * 26.0 * cos((row + 0.5) / 26.0)) + 1.0;
    float q = (az + 0.5) * n, col = floor(q);
    vec3 h = fract(sin(vec3(row * 127.1 + col * 311.7, row * 269.5 + col * 183.3, row * 419.2 + col * 371.9)) * 43758.5453);
    float r = length(vec2(q, el) - vec2(col, row) - 0.2 - 0.6 * h.xy);
    float mag = pow(h.z, 7.0), px = fwidth(el);
    float tw = 0.8 + 0.2 * sin(uTime * (1.5 + h.x * 3.0) + h.y * 40.0);
    c += mix(vec3(1.0, 0.86, 0.72), vec3(0.78, 0.87, 1.0), h.x) * smoothstep(px * (0.7 + mag * 1.2), 0.0, r) * (0.12 + 1.4 * mag) * step(0.35, h.z) * tw * uStars * smoothstep(0.04, 0.5, y);
  }
  // The sun, a little squashed by the haze.
  float disc = smoothstep(0.99930, 0.99955, dot(d, uDir)) * (1.0 - uStars * 0.6);
  c = mix(c, mix(uGlow, vec3(1.0, 0.95, 0.82), 0.6) * 1.15, disc);
  // Two ranges of far mesas standing in the haze.
  float far = mesas(az, 0.13, 2.0) * 0.040 + 0.004;
  float near = mesas(az + 0.37, 0.57, 3.0) * 0.026 + 0.002;
  c = mix(c, mix(uHorizon, uRidge, 0.42), smoothstep(far + 0.0015, far - 0.0005, y));
  c = mix(c, mix(uHaze, uRidge, 0.62), smoothstep(near + 0.0015, near - 0.0005, y));
  c = mix(c, uHaze, smoothstep(0.012, -0.03, y));
  // Below ground, what shows past the ends of the section is dark earth.
  c = mix(c, vec3(0.012, 0.009, 0.008), uUnder);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;

  constructor() {
    this.u = {
      uNoise: NOISE, uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
      uRidge: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uDir: { value: new THREE.Vector3() }, uStars: { value: 0 }, uTime: { value: 0 }, uUnder: { value: 0 },
    };
    const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
    this.mesh.frustumCulled = false;
    // Drawn after the solid world, at the far plane: only the sky you can see is shaded.
    this.mesh.renderOrder = 1;
    m.depthFunc = THREE.LessEqualDepth;
  }

  set(m: Mood, time: number, under: number): void {
    const u = this.u;
    u.uZenith!.value.copy(m.zenith);
    u.uMid!.value.copy(m.mid);
    u.uHorizon!.value.copy(m.horizon);
    u.uHaze!.value.copy(m.haze);
    u.uRidge!.value.copy(m.ridge);
    u.uGlow!.value.copy(m.glow);
    u.uDir!.value.copy(m.dir);
    u.uStars!.value = m.stars;
    u.uTime!.value = time;
    u.uUnder!.value = under;
  }
}
