/**
 * The cutaway: the diorama sliced along the well's azimuth. The near half is clipped away and the
 * cut face shows the section, drawn the way BLACK GOLD draws certainty: prognosis dashed, what the
 * wellbore has logged solid. Local frame: x = horizontal distance along the azimuth (units),
 * y = -TVD (units), section plane at z = 0, camera on +z.
 */
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { ABOVE_PAY, FORMATIONS, PAY, ground, prognosedTopOf, trueTop, type Knowledge } from "../sim/geology";
import { planXY, PLAN_RADIUS, type Drill, type Plan } from "../sim/drill";
import { BLOCK, FT, toWorldX, toWorldZ } from "./coords";
import type { Terrain } from "./terrain";

const PATTERN_ID: Record<string, number> = { blank: 0, dots: 1, dash: 2, brick: 3, cross: 4, chert: 5 };
export const SECTION_BOTTOM = -92;

const vert = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const frag = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uInk;
uniform int uPattern;
uniform float uScale;
uniform float uOpacity;
uniform float uInk_k;
varying vec2 vP;
float aa(float d, float w) { return 1.0 - smoothstep(-w, w, d); }
void main() {
  vec2 p = vP / uScale;
  vec2 fw = fwidth(p);
  float w = max(fw.x, fw.y);
  float ink = 0.0;
  float row = floor(p.y);
  if (uPattern == 1) {
    vec2 g = fract(p + vec2(0.5 * mod(row, 2.0), 0.0)) - 0.5;
    ink = aa(length(g) - 0.09, w);
  } else if (uPattern == 2) {
    vec2 g = fract(p + vec2(0.5 * mod(row, 2.0), 0.0));
    ink = aa(abs(g.y - 0.5) - 0.045, w) * aa(abs(g.x - 0.5) - 0.24, w);
  } else if (uPattern == 3) {
    vec2 g = fract(vec2(p.x * 0.5 + 0.5 * mod(row, 2.0), p.y));
    ink = max(aa(abs(g.y) - 0.04, w), aa(abs(g.x) - 0.02, w));
  } else if (uPattern == 4) {
    vec2 g = fract(p + vec2(0.5 * mod(row, 2.0), 0.0)) - 0.5;
    ink = max(aa(abs(g.x) - 0.035, w) * aa(abs(g.y) - 0.18, w), aa(abs(g.y) - 0.035, w) * aa(abs(g.x) - 0.18, w));
  } else if (uPattern == 5) {
    vec2 g = fract(p * 1.3 + vec2(0.5 * mod(floor(p.y * 1.3), 2.0), 0.0)) - 0.5;
    ink = aa(length(g) - 0.07, w);
  }
  float fade = 1.0 - smoothstep(0.12, 0.3, w);
  vec3 c = mix(uColor, uInk, ink * uInk_k * fade);
  gl_FragColor = vec4(c, uOpacity);
  #include <colorspace_fragment>
}`;

function patternMaterial(color: string, pattern: string, opacity = 1, inkK = 0.38): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uInk: { value: new THREE.Color(0x1b1410) },
      uPattern: { value: PATTERN_ID[pattern] ?? 0 },
      uScale: { value: 0.5 },
      uOpacity: { value: opacity },
      uInk_k: { value: inkK },
    },
  });
}

function band(xs: number[], top: number[], bot: number[], z: number, mat: THREE.Material): THREE.Mesh {
  const pos: number[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i]!, x1 = xs[i + 1]!;
    const a = top[i]!, b = top[i + 1]!, c = bot[i]!, d = bot[i + 1]!;
    if (a <= c && b <= d) continue;
    pos.push(x0, a, z, x0, c, z, x1, b, z, x1, b, z, x0, c, z, x1, d, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

function line(color: number, width: number, dashed = false, opacity = 1): Line2 {
  const mat = new LineMaterial({ color, linewidth: width, dashed, dashSize: 0.3, gapSize: 0.2, transparent: opacity < 1, opacity, worldUnits: false });
  const l = new Line2(new LineGeometry(), mat);
  l.frustumCulled = false;
  return l;
}

function setLine(l: Line2, pts: number[], colors?: number[]): void {
  if (pts.length < 6) {
    l.visible = false;
    return;
  }
  l.visible = true;
  const g = new LineGeometry();
  g.setPositions(pts);
  if (colors) g.setColors(colors);
  l.geometry.dispose();
  l.geometry = g;
  l.computeLineDistances();
}

export class Cutaway {
  readonly group = new THREE.Group();
  readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e6);
  private seed: string;
  private k: Knowledge;
  private plan: Plan;
  private hMin: number;
  private hMax: number;
  private patternMats: THREE.ShaderMaterial[] = [];
  private lines: LineMaterial[] = [];
  private payTruth: THREE.Mesh | null = null;
  private payTruthTop = line(0xe2b04a, 2.5);
  private payTruthBase = line(0xe2b04a, 2.5);
  private bore = line(0x17110d, 6);
  private boreInner = line(0xffffff, 3);
  private bit = new THREE.Group();
  private bitSpin = new THREE.Group();
  private halo: THREE.Mesh;
  private cuttings: THREE.Points;
  private tops: Line2[] = [];
  private loggedTicks = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color: 0xf4ead6, linewidth: 2.2, worldUnits: false }));
  private flowT = 0;
  private lastBuild = -1;
  private sinceBuild = 0;
  readonly labelAnchors: { name: string; y: number; formation: number }[] = [];

  constructor(seed: string, k: Knowledge, plan: Plan, terrain: Terrain, groundY: number) {
    this.seed = seed;
    this.k = k;
    this.plan = plan;
    const px = toWorldX(plan.pad.x), pz = toWorldZ(plan.pad.y);
    this.group.position.set(px, groundY, pz);
    const az = (plan.azi * Math.PI) / 180;
    this.group.rotation.y = Math.PI / 2 - az;
    // Where the section line leaves the block.
    const dx = Math.sin(az), dz = -Math.cos(az);
    const exit = (sgn: number) => {
      let t = Infinity;
      for (const [p, d] of [[px, dx * sgn], [pz, dz * sgn]] as const) {
        if (d > 1e-6) t = Math.min(t, (BLOCK - p) / d);
        if (d < -1e-6) t = Math.min(t, (-BLOCK - p) / d);
      }
      return t;
    };
    this.hMax = exit(1) - 0.02;
    this.hMin = -exit(-1) + 0.02;

    const g = ground(seed);
    const xs: number[] = [];
    for (let h = this.hMin; h <= this.hMax + 1e-6; h += 0.5) xs.push(Math.min(h, this.hMax));
    if (xs[xs.length - 1]! < this.hMax) xs.push(this.hMax);
    const surf = xs.map((h) => terrain.heightAt(px + dx * h, pz + dz * h) - groundY);
    const topsY = FORMATIONS.map((_, i) =>
      xs.map((h, j) => {
        if (i === 0) return surf[j]!;
        const [x, y] = planXY(plan, h * FT, 0);
        return Math.min(surf[j]! - 0.3, -prognosedTopOf(i, x, y, g, k) / FT);
      }),
    );
    // Overburden bands, prognosed (the regional tops are well known; only the pay's lie is the question).
    for (let i = 0; i <= ABOVE_PAY; i++) {
      const f = FORMATIONS[i]!;
      const bot = i === ABOVE_PAY ? xs.map(() => SECTION_BOTTOM) : topsY[i + 1]!;
      const mat = patternMaterial(f.color, f.pattern);
      this.patternMats.push(mat);
      this.group.add(band(xs, topsY[i]!, bot, -0.06, mat));
      if (i > 0) {
        const tl = line(0x1b1410, 1.2, true, 0.55);
        setLine(tl, xs.flatMap((h, j) => [h, topsY[i]![j]!, -0.04]));
        this.tops.push(tl);
        this.lines.push(tl.material);
        this.group.add(tl);
        this.labelAnchors.push({ name: f.name, y: -prognosedTopOf(i, plan.pad.x, plan.pad.y, g, k) / FT, formation: i });
      }
    }
    // Wolfcamp B under the pay (prognosed), and the prognosed pay band with dashed limits.
    const pTop = topsY[PAY]!, pBase = topsY[PAY + 1]!;
    const bMat = patternMaterial(FORMATIONS[PAY + 1]!.color, "dash");
    this.patternMats.push(bMat);
    this.group.add(band(xs, pBase, xs.map(() => SECTION_BOTTOM), -0.055, bMat));
    const progMat = patternMaterial("#c9a35e", "chert", 0.32, 0.25);
    this.patternMats.push(progMat);
    this.group.add(band(xs, pTop, pBase, -0.05, progMat));
    for (const arr of [pTop, pBase]) {
      const l = line(0xe2b04a, 1.8, true, 0.95);
      setLine(l, xs.flatMap((h, j) => [h, arr[j]!, -0.035]));
      this.lines.push(l.material);
      this.group.add(l);
    }
    this.labelAnchors.push({ name: "Wolfcamp A (prognosis)", y: (pTop[Math.floor(xs.length / 2)]! + pBase[Math.floor(xs.length / 2)]!) / 2, formation: PAY });

    // The plan.
    const planLine = line(0xf1c36a, 2, true, 0.9);
    const pts: number[] = [];
    for (let md = 0; md <= plan.kop + PLAN_RADIUS * (Math.PI / 2) + plan.reach; md += 25) {
      let h: number, tvd: number;
      if (md <= plan.kop) {
        h = 0;
        tvd = md;
      } else if (md <= plan.kop + PLAN_RADIUS * (Math.PI / 2)) {
        const a = (md - plan.kop) / PLAN_RADIUS;
        h = PLAN_RADIUS * (1 - Math.cos(a));
        tvd = plan.kop + PLAN_RADIUS * Math.sin(a);
      } else {
        h = PLAN_RADIUS + (md - plan.kop - PLAN_RADIUS * (Math.PI / 2));
        tvd = plan.landTvd;
      }
      pts.push(h / FT, -tvd / FT, -0.02);
    }
    setLine(planLine, pts);
    this.lines.push(planLine.material);
    this.group.add(planLine);

    for (const l of [this.payTruthTop, this.payTruthBase, this.bore, this.boreInner]) {
      this.lines.push(l.material);
      this.group.add(l);
    }
    this.loggedTicks.frustumCulled = false;
    this.lines.push(this.loggedTicks.material);
    this.group.add(this.loggedTicks);
    this.boreInner.material.vertexColors = true;
    this.boreInner.material.needsUpdate = true;

    // The bit: bent housing, motor and a tricone face, with a soft lamp so it can be found at a glance.
    const sb = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x9a9d9f, metalness: 0.75, roughness: 0.35, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x7d8185, metalness: 0.6, roughness: 0.4, flatShading: true });
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 3.2, 8), dark);
    motor.position.y = 1.9;
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.6, 8), steel);
    housing.position.y = 0.55;
    housing.rotation.z = 0.12;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.55, 6), steel);
    cone.rotation.x = Math.PI;
    cone.position.y = 0;
    this.bitSpin.add(cone);
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 5), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.6, roughness: 0.4, flatShading: true }));
      const a = (i / 3) * Math.PI * 2;
      c.position.set(Math.cos(a) * 0.2, -0.12, Math.sin(a) * 0.2);
      c.rotation.set(Math.PI, 0, 0);
      this.bitSpin.add(c);
    }
    sb.add(motor, housing, this.bitSpin);
    sb.rotation.x = 0;
    this.bit.add(sb);
    this.halo = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.25, 40), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.55, depthWrite: false }));
    this.halo.position.z = -0.01;
    this.group.add(this.bit, this.halo);

    // Cuttings riding the mud up the annulus.
    const N = 90;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    this.cuttings = new THREE.Points(cg, new THREE.PointsMaterial({ color: 0xf0dcb0, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false }));
    this.cuttings.frustumCulled = false;
    this.group.add(this.cuttings);
  }

  /** The plane that clips the world: keeps local z < 0, i.e. the far half of the diorama. */
  updatePlane(offset: number): void {
    const n = new THREE.Vector3(0, 0, -1).applyQuaternion(this.group.quaternion).normalize();
    this.plane.setFromNormalAndCoplanarPoint(n, this.group.position.clone().add(n.clone().multiplyScalar(-offset)));
  }

  /** Refit pattern and dash scales to the zoom so the section reads the same at any depth. */
  setZoom(viewHeight: number, width: number, height: number): void {
    const s = viewHeight / 42;
    for (const m of this.patternMats) m.uniforms.uScale!.value = s;
    for (const l of this.lines) {
      l.resolution.set(width, height);
      if (l.dashed) {
        l.dashSize = viewHeight / 70;
        l.gapSize = viewHeight / 110;
      }
    }
    const hs = viewHeight * 0.028;
    this.bit.scale.setScalar(hs);
    this.halo.scale.setScalar(hs * 1.4);
  }

  /** Redraw what the wellbore has logged and move the bit. */
  update(d: Drill, dt: number): void {
    const bx = d.h / FT, by = -d.tvd / FT;
    const inc = (d.inc * Math.PI) / 180;
    this.bit.position.set(bx, by, 0.05);
    // Point the assembly along the hole: local -y of the bit model is the direction of drilling.
    this.bit.rotation.set(0, 0, inc);
    this.halo.position.set(bx, by, -0.008);
    const turning = d.status === "drilling" && d.wob >= 0.03;
    if (turning) this.bitSpin.rotation.y += dt * (d.slide ? 10 : 10 + d.rpm * 22);
    const hm = this.halo.material as THREE.MeshBasicMaterial;
    hm.opacity = 0.25 + 0.25 * Math.sin(performance.now() * 0.004);

    this.sinceBuild += dt;
    if (d.path.length !== this.lastBuild && (this.sinceBuild > 0.12 || d.status !== "drilling")) {
      this.lastBuild = d.path.length;
      this.sinceBuild = 0;
      this.rebuild(d);
    }

    // Cuttings flow.
    this.flowT += dt * (d.status === "drilling" ? 0.7 : 0.25);
    const pts = d.path;
    const posAttr = this.cuttings.geometry.getAttribute("position") as THREE.BufferAttribute;
    const n = posAttr.count;
    const span = Math.min(d.md, 2200 + d.cuttings * 1200);
    const density = Math.min(1, 0.25 + d.rop / 160 + d.cuttings * 0.6);
    let j = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const f = (i / n + this.flowT * 0.12) % 1;
      const visible = i / n < density;
      const md = d.md - f * span;
      while (j > 0 && pts[j]!.md > md) j--;
      const p = pts[Math.max(0, j)]!;
      const wob = ((i * 7919) % 13) / 13 - 0.5;
      // Settled cuttings beds lag along the low side in high-angle hole.
      const low = Math.abs(d.inc) > 40 ? 0.04 + d.cuttings * 0.06 : 0;
      posAttr.setXYZ(i, p.h / FT + wob * 0.06, -p.tvd / FT + wob * 0.06 - low, visible ? 0.03 : 1e4);
      j = pts.length - 1;
    }
    posAttr.needsUpdate = true;
  }

  private rebuild(d: Drill): void {
    const pts = d.path;
    const pos: number[] = [], col: number[] = [];
    const c = new THREE.Color();
    for (const p of pts) {
      pos.push(p.h / FT, -p.tvd / FT, 0.0);
      const inPay = p.tvd >= p.top && p.tvd <= p.base;
      c.setHex(inPay ? 0xffc65a : 0xd9d2c4);
      col.push(c.r, c.g, c.b);
    }
    pos.push(d.h / FT, -d.tvd / FT, 0);
    col.push(c.r, c.g, c.b);
    setLine(this.bore, pos);
    setLine(this.boreInner, pos.map((v, i) => (i % 3 === 2 ? 0.01 : v)), col);

    // The pay as logged: solid, wherever the wellbore came near enough to correlate it.
    const seen = pts.filter((p) => p.tvd > p.top - 140);
    if (this.payTruth) {
      this.group.remove(this.payTruth);
      this.payTruth.geometry.dispose();
    }
    if (seen.length > 1) {
      const xs = seen.map((p) => p.h / FT), top = seen.map((p) => -p.top / FT), base = seen.map((p) => -p.base / FT);
      // Widen the logged strip a little behind and ahead of the samples so it reads as a band.
      const mat = (this.payTruth?.material as THREE.ShaderMaterial | undefined) ?? patternMaterial("#a97a34", "chert", 1, 0.5);
      if (!this.patternMats.includes(mat)) this.patternMats.push(mat);
      this.payTruth = band(xs, top, base, -0.03, mat);
      this.group.add(this.payTruth);
      setLine(this.payTruthTop, seen.flatMap((p) => [p.h / FT, -p.top / FT, -0.015]));
      setLine(this.payTruthBase, seen.flatMap((p) => [p.h / FT, -p.base / FT, -0.015]));
    }
    // Formation tops the bore has crossed: short solid ticks.
    const ticks: number[] = [];
    let lastF = 0;
    const g = ground(this.seed);
    for (const p of pts) {
      const [x, y] = planXY(this.plan, p.h, p.off);
      let i = 0;
      for (let f = 1; f <= ABOVE_PAY; f++) if (p.tvd >= trueTop(g, f, x, y)) i = f;
      if (i > lastF && i <= ABOVE_PAY) {
        ticks.push(p.h / FT - 1.6, -p.tvd / FT, -0.012, p.h / FT + 1.6, -p.tvd / FT, -0.012);
        lastF = i;
      }
    }
    if (ticks.length >= 6) {
      const sg = new LineSegmentsGeometry();
      sg.setPositions(ticks);
      this.loggedTicks.geometry.dispose();
      this.loggedTicks.geometry = sg;
    }
    void this.k;
  }

  get extent(): [number, number] {
    return [this.hMin, this.hMax];
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
  }
}
