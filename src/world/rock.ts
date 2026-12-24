/**
 * Rock, as the section shows it: every formation drawn as the stone it is, bedded along its own lie,
 * lit by a lamp at the bit and falling away into the dark. One shader; the formations differ in kind,
 * colour and pattern scale. The lithology symbols a geologist would print are still there, cut into the
 * face rather than inked on it.
 */
import * as THREE from "three";
import { NOISE } from "./noise";
import { TIME } from "./kit";

/** What each formation is made of: kind, dark, mid, light, gloss. */
interface Look { kind: number; dark: number; mid: number; light: number; gloss: number }
const LOOKS: Record<string, Look> = {
  redbeds: { kind: 0, dark: 0x6d2c1d, mid: 0xb2573a, light: 0xd58a5e, gloss: 0.05 },
  salt: { kind: 1, dark: 0xb39a90, mid: 0xe2d2c4, light: 0xfff6ea, gloss: 0.9 },
  sanandres: { kind: 2, dark: 0x77715f, mid: 0xaca691, light: 0xd9d3bd, gloss: 0.12 },
  clearfork: { kind: 3, dark: 0x94683c, mid: 0xc99f68, light: 0xe9cf9c, gloss: 0.08 },
  spraberry: { kind: 3, dark: 0x565736, mid: 0x8d8a62, light: 0xb9b283, gloss: 0.1 },
  dean: { kind: 3, dark: 0xa87a38, mid: 0xdab567, light: 0xf6dfa4, gloss: 0.25 },
  wolfcamp: { kind: 4, dark: 0x29272b, mid: 0x55504f, light: 0x837a72, gloss: 0.4 },
  pay: { kind: 5, dark: 0x3a2411, mid: 0x9a6526, light: 0xf0b64c, gloss: 0.9 },
  wolfcampb: { kind: 4, dark: 0x322d2a, mid: 0x5e554d, light: 0x8d8072, gloss: 0.35 },
};

/** Shared by every bed: where the lamp is, how big a pattern cell is, and how much daylight reaches down. */
export const ROCK = {
  uLamp: { value: new THREE.Vector2(0, -3) },
  uLampR: { value: 8 },
  uLampC: { value: new THREE.Color(0xffd9a0) },
  uCell: { value: 0.5 },
  uDay: { value: new THREE.Color(1, 1, 1) },
};

const vert = /* glsl */ `
attribute vec2 aBed;
varying vec2 vP;
varying vec2 vBed;
void main() {
  vP = position.xy;
  vBed = aBed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uDark, uMid, uLight, uLampC, uDay;
uniform vec2 uLamp;
uniform float uLampR, uCell, uGloss, uOpacity, uTime, uGlow;
varying vec2 vP;
varying vec2 vBed;

// p: along the bed, and up from its top (so lamination follows the lie), in pattern cells.
void stone(vec2 p, out vec3 c, out float h, out float g) {
  vec4 a = texture2D(uNoise, p * 0.021), b = texture2D(uNoise, p * 0.13 + 0.37), f = texture2D(uNoise, p * 0.5 + 0.11);
  g = 1.0;
#if KIND == 0
  // Mudstone: soft beds of red and maroon, bleached spots, dried-out cracks.
  float y = p.y + (a.r - 0.5) * 3.4 + (b.r - 0.5) * 0.8;
  float bed = texture2D(uNoise, vec2(p.x * 0.0022 + 0.1, y * 0.043)).r;
  float thin = texture2D(uNoise, vec2(p.x * 0.008, y * 0.26)).g;
  c = mix(uDark, uMid, smoothstep(0.34, 0.62, bed * 0.7 + thin * 0.34));
  c = mix(c, uLight, smoothstep(0.62, 0.74, thin) * 0.6);
  vec4 sp = texture2D(uNoise, p * 0.047 + 0.2);
  float spot = smoothstep(0.88, 0.90, sp.a) * smoothstep(0.42, 0.6, sp.b);
  c = mix(c, vec3(0.42, 0.47, 0.34), spot * 0.55);
  float crack = smoothstep(0.0, 0.055, b.b);
  c *= mix(0.72, 1.0, crack);
  h = thin * 0.8 + f.g * 0.35 + crack * 0.35;
#elif KIND == 1
  // Rock salt: big cloudy crystals, each catching the lamp its own way, parted by dirty anhydrite.
  vec2 q = p + (b.rg - 0.5) * 0.9;
  vec4 v = texture2D(uNoise, q * 0.052), w = texture2D(uNoise, q * 0.13 + 0.4);
  float edge = smoothstep(0.0, 0.12, v.b);
  c = mix(uDark, uMid, 0.45 + 0.55 * v.a);
  c = mix(c, uLight, 0.65 * w.a * edge);
  c = mix(c, vec3(0.80, 0.44, 0.34), smoothstep(0.54, 0.74, a.r) * 0.34);
  c *= mix(0.74, 1.0, edge);
  float y = p.y + (a.r - 0.5) * 6.0 + (b.r - 0.5) * 1.0;
  float part = smoothstep(0.055, 0.0, abs(texture2D(uNoise, vec2(p.x * 0.0015, y * 0.028)).r - 0.5));
  c = mix(c, vec3(0.27, 0.23, 0.22), part * 0.62);
  h = v.a * 0.7 + w.a * 0.45 + edge * 0.5 - part * 0.6;
  g = 0.25 + 1.5 * step(0.6, w.a);
#elif KIND == 2
  // Dolomite: thick blocky beds, open joints, vugs lined with crystal.
  vec2 q = p + vec2((b.r - 0.5) * 0.7, (a.r - 0.5) * 2.6 + (b.g - 0.5) * 0.35);
  float row = floor(q.y * 0.62);
  float fy = abs(fract(q.y * 0.62) - 0.5) * 2.0;
  float jx = q.x * (0.24 + 0.1 * fract(row * 0.618)) + fract(row * 0.377);
  float fx = abs(fract(jx) - 0.5) * 2.0;
  float block = fract(sin(row * 12.9 + floor(jx) * 78.2) * 43758.5);
  float seam = smoothstep(1.0, 0.90, fy) * smoothstep(1.0, 0.965, fx);
  c = mix(uDark, uMid, 0.55 + 0.3 * block + 0.3 * (f.g - 0.5));
  c = mix(c, uLight, smoothstep(0.52, 0.74, b.r) * 0.6);
  vec4 vg = texture2D(uNoise, q * 0.066 + 0.7);
  float inVug = smoothstep(0.86, 0.88, vg.a) * smoothstep(0.26, 0.40, vg.b), rim = smoothstep(0.86, 0.88, vg.a) * smoothstep(0.14, 0.24, vg.b) * (1.0 - inVug);
  c = mix(c * mix(0.66, 1.0, seam), vec3(0.13, 0.11, 0.09), inVug * 0.8);
  c = mix(c, uLight * 1.1, rim * 0.6);
  h = seam * 0.5 + f.g * 0.35 + b.g * 0.5 + block * 0.12 + rim * 0.5 - inVug * 1.1;
  g = 0.5 + rim * 4.0;
#elif KIND == 3
  // Sandstone: sets of cross-beds, each leaning its own way, grain you can feel.
  float y = p.y + (a.r - 0.5) * 3.0;
  float set = floor(y * 0.21), fs = fract(y * 0.21);
  float dir = fract(set * 0.618) > 0.5 ? 1.0 : -1.0;
  float lean = p.x * dir * (0.24 + 0.18 * fract(set * 0.37)) + y * (0.8 + 0.5 * fs) + (b.r - 0.5) * 0.7;
  float lam = texture2D(uNoise, vec2(set * 0.17 + p.x * 0.003, lean * 0.15)).g;
  c = mix(uDark, uMid, smoothstep(0.30, 0.56, lam));
  c = mix(c, uLight, smoothstep(0.54, 0.72, lam) * 0.75);
  c = mix(c, uDark, smoothstep(0.55, 0.72, a.g * 0.5 + b.r * 0.5) * 0.35);
  float join = smoothstep(0.0, 0.05, fs);
  c *= mix(0.55, 1.0, join) * (0.78 + 0.44 * f.g);
  h = lam * 0.85 + f.g * 0.55 + join * 0.3;
  g = 0.4 + 2.2 * smoothstep(0.68, 0.76, f.g);
#elif KIND == 4
  // Shale: paper-thin, splitting along itself, with a glitter of pyrite.
  float y = p.y + (a.r - 0.5) * 2.2 + (b.r - 0.5) * 0.35;
  float lam = texture2D(uNoise, vec2(p.x * 0.006, y * 0.33)).g, bed = texture2D(uNoise, vec2(p.x * 0.0016 + 0.6, y * 0.036)).r;
  c = mix(uDark, uMid, smoothstep(0.28, 0.66, lam * 0.55 + bed * 0.5));
  c = mix(c, uLight, smoothstep(0.60, 0.74, lam) * 0.5);
  float split = smoothstep(0.018, 0.0, abs(texture2D(uNoise, vec2(p.x * 0.017 + 0.3, y * 0.12)).r - 0.47)) * smoothstep(0.42, 0.6, b.g);
  c *= 1.0 - 0.6 * split;
  float py = smoothstep(0.93, 0.95, f.a) * smoothstep(0.35, 0.6, f.b);
  c = mix(c, vec3(0.85, 0.66, 0.30), py * 0.55);
  h = lam * 0.95 - split * 0.9 + py * 0.5 + f.g * 0.18;
  g = 0.35 + py * 5.0;
#else
  // The pay: dark carbonate soaked in oil, wet in the lamp, amber where it is open.
  float y = p.y + (a.r - 0.5) * 1.6;
  float lam = texture2D(uNoise, vec2(p.x * 0.011, y * 0.2)).g;
  vec4 v = texture2D(uNoise, p * 0.085 + (b.rg - 0.5) * 0.05);
  float pore = smoothstep(0.20, 0.03, v.b);
  float seep = texture2D(uNoise, vec2(p.x * 0.045 - uTime * 0.012, y * 0.07)).r;
  c = mix(uDark, uMid, smoothstep(0.25, 0.65, lam * 0.6 + b.r * 0.4));
  c = mix(c, uLight, pore * (0.45 + 0.55 * smoothstep(0.40, 0.62, seep)) * 0.95);
  h = lam * 0.55 + (1.0 - pore) * 0.55 + f.g * 0.2;
  g = 0.5 + pore * 1.6;
#endif
}

void main() {
  // Cells keep their size on screen at any zoom: two scales, an octave apart, cross-faded.
  float s = log2(uCell), s0 = exp2(floor(s)), k = smoothstep(0.35, 0.65, fract(s));
  vec2 bp = vec2(vP.x, -vBed.x);
  vec3 c; float h, g;
  stone(bp / s0, c, h, g);
  if (k > 0.001) {
    vec3 c2; float h2, g2;
    stone(bp / (s0 * 2.0), c2, h2, g2);
    c = mix(c, c2, k); h = mix(h, h2, k); g = mix(g, g2, k);
  }
  // Relief, from how the height changes across a pixel.
  float px = max(abs(dFdx(vP.x)), 1e-6) / uCell;
  vec3 n = normalize(vec3(-vec2(dFdx(h), dFdy(h)) / px * 0.17, 1.0));
  // A bed sits a little proud of the one below and is shaded by the one above.
  float lip = vBed.x / uCell, foot = vBed.y / uCell;
  c *= mix(0.42, 1.0, smoothstep(0.0, 1.5, lip + (h - 0.5) * 0.4)) * (1.0 + 0.22 * smoothstep(0.55, 0.0, foot));

  vec2 to = uLamp - vP;
  float d = length(to) / uLampR;
  vec3 L = normalize(vec3(to / uLampR, 0.42));
  float fall = 1.0 / (1.0 + d * d * 2.4);
  float dif = max(dot(n, L), 0.0);
  float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 34.0) * uGloss * g;
  float sky = 0.72 + 0.38 * dot(n, normalize(vec3(-0.45, 0.75, 0.5)));
  // Daylight by the surface, then only what the rock gives back.
  float deep = 1.0 - exp(min(0.0, vP.y) * 0.16);
  vec3 amb = mix(uDay * 0.95, vec3(0.44, 0.43, 0.47), deep) * sky;
  vec3 col = c * (amb + uLampC * dif * fall * 1.12) + uLampC * spec * fall * 0.62;
  col += c * uGlow * (0.55 + 0.25 * sin(uTime * 1.6 + vP.x * 1.3));
  col = col / (1.0 + max(0.0, max(col.r, max(col.g, col.b)) - 0.75) * 0.8);
  gl_FragColor = vec4(col, uOpacity);
  #include <colorspace_fragment>
}`;

export function rockMaterial(id: string, opacity = 1, glow = 0): THREE.ShaderMaterial {
  const l = LOOKS[id]!;
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    defines: { KIND: l.kind },
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    uniforms: {
      ...ROCK, uNoise: NOISE, uTime: TIME,
      uDark: { value: new THREE.Color(l.dark) }, uMid: { value: new THREE.Color(l.mid) }, uLight: { value: new THREE.Color(l.light) },
      uGloss: { value: l.gloss }, uOpacity: { value: opacity }, uGlow: { value: glow },
    },
  });
}

/** One of each kind of rock, to compile ahead of need. Kept: a disposed material takes its program with it. */
let warm: THREE.Group | null = null;
export function warmRock(): THREE.Group {
  if (!warm) {
    warm = new THREE.Group();
    const g = new THREE.PlaneGeometry(1, 1);
    const kinds = new Map(Object.entries(LOOKS).map(([id, l]) => [l.kind, id]));
    for (const id of kinds.values()) warm.add(new THREE.Mesh(g, rockMaterial(id)));
    warm.add(new THREE.Mesh(g, rockMaterial("pay", 0.34)));
  }
  return warm;
}

/** Things that died in the mud, for the driller with an eye for them: an ammonoid, a run of bone, a fern. */
export function fossilTexture(kind: number): THREE.CanvasTexture {
  const S = 160, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const x = cv.getContext("2d")!;
  x.translate(S / 2, S / 2);
  x.lineCap = "round";
  // Drawn twice, a hair apart: shade below, light above, so it stands in the rock.
  for (const [o, style] of [[2.2, "rgba(20,12,8,0.75)"], [0, "rgba(255,240,212,0.72)"]] as const) {
    x.save();
    x.translate(o, o);
    x.strokeStyle = x.fillStyle = style;
    if (kind === 0) {
      const at = (t: number, w: number) => { const q = 4.2 * Math.exp(t * 0.148) * w; return [Math.cos(t) * q, Math.sin(t) * q] as const; };
      x.lineWidth = 3;
      x.beginPath();
      for (let t = 0; t < 18.6; t += 0.1) x.lineTo(...at(t, 1));
      x.stroke();
      x.lineWidth = 1.8;
      for (let t = 5; t < 18.6; t += 0.24) { x.beginPath(); x.moveTo(...at(t, 0.52)); x.lineTo(...at(t + 0.1, 0.94)); x.stroke(); }
    } else if (kind === 1) {
      for (let i = 0; i < 9; i++) {
        const px = -60 + i * 15, py = Math.sin(i * 0.5) * 9, r = 5.6 - Math.abs(i - 3) * 0.45;
        x.beginPath();
        x.ellipse(px, py, r, r * 0.8, 0.3, 0, 7);
        x.fill();
        x.lineWidth = 2.2;
        x.beginPath();
        x.moveTo(px, py + 5);
        x.quadraticCurveTo(px + 8, py + 22, px - 3, py + 36 - i * 2);
        x.moveTo(px, py - 5);
        x.lineTo(px + 4, py - 14);
        x.stroke();
      }
    } else {
      x.lineWidth = 2.4;
      x.beginPath();
      x.moveTo(-14, 64);
      x.quadraticCurveTo(0, 0, 18, -62);
      x.stroke();
      for (let i = 0; i < 13; i++) {
        const t = i / 13, cx = -14 + 32 * t, cy = 60 - 118 * t, l = 34 * Math.sin(0.35 + t * 2.7);
        for (const s of [-1, 1]) { x.beginPath(); x.ellipse(cx + s * l * 0.5, cy - 5, l * 0.52, 3.1, s * -0.4, 0, 7); x.fill(); }
      }
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
