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
import { DrillString } from "./bha";
import { ROCK, fossilTexture, rockMaterial } from "./rock";

export const SECTION_BOTTOM = -130;

/** A bed between two profiles. Each vertex knows how far it lies below the bed's top and above its base. */
function band(xs: number[], top: number[], bot: number[], z: number, mat: THREE.Material): THREE.Mesh {
  const pos: number[] = [], bed: number[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i]!, x1 = xs[i + 1]!;
    const a = top[i]!, b = top[i + 1]!, c = bot[i]!, d = bot[i + 1]!;
    if (a <= c && b <= d) continue;
    pos.push(x0, a, z, x0, c, z, x1, b, z, x1, b, z, x0, c, z, x1, d, z);
    bed.push(0, a - c, a - c, 0, 0, b - d, 0, b - d, a - c, 0, b - d, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aBed", new THREE.Float32BufferAttribute(bed, 2));
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

/** A round, soft-edged dot for the points in the mud and the lamp at the bit. */
function softDot(core: number): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const x = cv.getContext("2d")!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(core, "rgba(255,255,255,0.9)");
  g.addColorStop(core + (1 - core) * 0.35, "rgba(255,255,255,0.28)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

const FOSSILS: { x: number; y: number; size: number; kind: number; turn: number }[] = [
  { x: 2.6, y: -5.4, size: 1.5, kind: 1, turn: 0.2 }, { x: -3.4, y: -8.6, size: 0.9, kind: 2, turn: -0.5 },
  { x: 3.2, y: -30.5, size: 1.1, kind: 0, turn: 0.6 }, { x: -2.4, y: -36.2, size: 0.8, kind: 0, turn: 2.1 }, { x: 4.4, y: -39.8, size: 1.3, kind: 0, turn: 4 },
  { x: -3.1, y: -49, size: 0.9, kind: 2, turn: 0.4 }, { x: 2.8, y: -64, size: 1.0, kind: 1, turn: -0.3 }, { x: 1.7, y: -78.6, size: 0.55, kind: 0, turn: 1 },
];

const CHIPS = 70;
const WHITE = new THREE.Color(0xfff2dc), LAMP = new THREE.Color(0xffdcb0), LAMP_PAY = new THREE.Color(0xffb846);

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
  private lines: LineMaterial[] = [];
  private payTruth: THREE.Mesh | null = null;
  private payTruthTop = line(0xe2b04a, 2.5);
  private payTruthBase = line(0xe2b04a, 2.5);
  /** The hole (dark wall) and, inside it, the log trace: gold where it logged the pay. */
  private boreShade = line(0x050302, 26, false, 0.32);
  private boreLip = line(0x050302, 15, false, 0.5);
  private bore = line(0x0c0806, 10);
  private boreInner = line(0xffffff, 6.5);
  private string = new DrillString();
  private bitPos = new THREE.Vector3();
  private halo: THREE.Mesh;
  private beacon: THREE.Mesh;
  /** Chips thrown off the bottom of the hole: position is a point's, velocity and life are ours. */
  private chips: THREE.Points;
  private chipV = new Float32Array(CHIPS * 3);
  private chipNext = 0;
  private chipDue = 0;
  private payGlow = 0;
  private flare = 0;
  private wasInPay = false;
  private viewH = 20;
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
      this.group.add(band(xs, topsY[i]!, bot, -0.06, rockMaterial(f.id)));
      if (i > 0) {
        const tl = line(0x120c09, 1.2, true, 0.6);
        setLine(tl, xs.flatMap((h, j) => [h, topsY[i]![j]!, -0.04]));
        this.tops.push(tl);
        this.lines.push(tl.material);
        this.group.add(tl);
        this.labelAnchors.push({ name: f.name, y: -prognosedTopOf(i, plan.pad.x, plan.pad.y, g, k) / FT, formation: i });
      }
    }
    // Wolfcamp B under the pay (prognosed), and the prognosed pay band with dashed limits.
    const pTop = topsY[PAY]!, pBase = topsY[PAY + 1]!;
    this.group.add(band(xs, pBase, xs.map(() => SECTION_BOTTOM), -0.055, rockMaterial(FORMATIONS[PAY + 1]!.id)));
    this.group.add(band(xs, pTop, pBase, -0.05, rockMaterial("pay", 0.34)));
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

    for (const l of [this.payTruthTop, this.payTruthBase, this.boreShade, this.boreLip, this.bore, this.boreInner]) {
      this.lines.push(l.material);
      this.group.add(l);
    }
    this.loggedTicks.frustumCulled = false;
    this.lines.push(this.loggedTicks.material);
    this.group.add(this.loggedTicks);
    this.boreInner.material.vertexColors = true;
    this.boreInner.material.needsUpdate = true;

    // The drill string and its bottom-hole assembly, with a soft lamp at the bit so it can be found at a glance.
    this.string.group.position.z = 0;
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: softDot(0.02), color: 0xffd9a0, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beacon = new THREE.Mesh(new THREE.RingGeometry(0.975, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.4, depthWrite: false }));
    this.group.add(this.string.group, this.halo, this.beacon);

    // Cuttings riding the mud up the annulus.
    const N = 90;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    const dot = softDot(0.45);
    this.cuttings = new THREE.Points(cg, new THREE.PointsMaterial({ map: dot, color: 0xffe9c0, size: 4.2, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false }));
    this.cuttings.frustumCulled = false;
    this.group.add(this.cuttings);
    const hg = new THREE.BufferGeometry();
    hg.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(CHIPS * 3).fill(1e4), 3));
    hg.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(CHIPS * 3), 3));
    this.chips = new THREE.Points(hg, new THREE.PointsMaterial({ map: dot, size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    this.chips.frustumCulled = false;
    this.group.add(this.chips);

    for (const f of FOSSILS) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(f.size, f.size), new THREE.MeshBasicMaterial({ map: fossilTexture(f.kind), transparent: true, opacity: 0.6, depthWrite: false }));
      m.position.set(f.x, f.y, -0.045);
      m.rotation.z = f.turn;
      this.group.add(m);
    }
  }

  /** Throw rock off the bit: more the faster it drills, and sparks when it is being beaten. */
  private throwChips(d: Drill, dt: number, bx: number, by: number): void {
    const p = this.chips.geometry.getAttribute("position") as THREE.BufferAttribute, c = this.chips.geometry.getAttribute("color") as THREE.BufferAttribute;
    const u = this.viewH, v = this.chipV, col = this.tint;
    if (d.status === "drilling" && d.wob >= 0.03 && d.wear < 1) this.chipDue += dt * (6 + d.rop * 0.22 + d.stress * 26);
    const inc = (d.inc * Math.PI) / 180, dx = Math.sin(inc), dy = -Math.cos(inc);
    for (; this.chipDue >= 1; this.chipDue--) {
      const i = this.chipNext;
      this.chipNext = (i + 1) % CHIPS;
      const side = (Math.random() - 0.5) * 2, back = 0.25 + Math.random() * 0.75, fast = (0.05 + Math.random() * 0.08) * u;
      p.setXYZ(i, bx + dx * u * 0.004, by + dy * u * 0.004, 0.05);
      v.set([(-dy * side * 0.8 - dx * back) * fast, (dx * side * 0.8 - dy * back) * fast, 1], i * 3);
      if (Math.random() < d.stress * 0.55) col.setRGB(1, 0.72, 0.25);
      else col.set(d.inPay ? "#f0b64c" : FORMATIONS[d.formation]!.color).lerp(WHITE, 0.35);
      c.setXYZ(i, col.r, col.g, col.b);
    }
    for (let i = 0; i < CHIPS; i++) {
      if (v[i * 3 + 2]! <= 0) continue;
      v[i * 3 + 2]! -= dt * 1.7;
      if (v[i * 3 + 2]! <= 0) { p.setXYZ(i, 1e4, 1e4, 0); continue; }
      v[i * 3 + 1]! -= u * 0.11 * dt;
      p.setXYZ(i, p.getX(i) + v[i * 3]! * dt, p.getY(i) + v[i * 3 + 1]! * dt, 0.05);
    }
    p.needsUpdate = c.needsUpdate = true;
  }
  private tint = new THREE.Color();

  /** The plane that clips the world: keeps local z < 0, i.e. the far half of the diorama. */
  updatePlane(offset: number): void {
    const n = new THREE.Vector3(0, 0, -1).applyQuaternion(this.group.quaternion).normalize();
    this.plane.setFromNormalAndCoplanarPoint(n, this.group.position.clone().add(n.clone().multiplyScalar(-offset)));
  }

  /** Refit pattern and dash scales to the zoom so the section reads the same at any depth. */
  setZoom(viewHeight: number, width: number, height: number): void {
    this.viewH = viewHeight;
    ROCK.uCell.value = viewHeight / 42;
    ROCK.uLampR.value = Math.min(viewHeight, (viewHeight * width) / height) * 0.42;
    for (const l of this.lines) {
      l.resolution.set(width, height);
      if (l.dashed) {
        l.dashSize = viewHeight / 70;
        l.gapSize = viewHeight / 110;
      }
    }
    this.string.setZoom(viewHeight, width, height);
  }

  /** Redraw what the wellbore has logged and move the bit. */
  update(d: Drill, dt: number): void {
    const bx = d.h / FT, by = -d.tvd / FT;
    // The lamp: steady on bottom, richer in the pay, and a flash the moment the bit finds it.
    if (d.inPay && !this.wasInPay) this.flare = 1;
    this.wasInPay = d.inPay;
    this.flare = Math.max(0, this.flare - dt * 0.55);
    this.payGlow += ((d.inPay ? 1 : 0) - this.payGlow) * Math.min(1, dt * 2);
    const now = performance.now() * 0.001, cutting = d.status === "drilling" && d.wob >= 0.03 ? 1 : 0;
    ROCK.uLamp.value.set(bx, by);
    ROCK.uLampC.value.copy(LAMP).lerp(LAMP_PAY, this.payGlow * 0.5).multiplyScalar(1 + this.flare * 1.4 + cutting * 0.06 * Math.sin(now * 23) * Math.sin(now * 7.1));
    const ref = ROCK.uLampR.value;
    this.halo.position.set(bx, by, 0.045);
    this.halo.scale.setScalar(ref * (0.20 + this.flare * 0.5));
    (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.34 + this.flare * 0.5;
    const pulse = this.flare > 0 ? 1 - this.flare : (now * 0.45) % 1;
    this.beacon.position.set(bx, by, 0.03);
    this.beacon.scale.setScalar(ref * (this.flare > 0 ? 0.1 + pulse * 1.5 : 0.09 + pulse * 0.16));
    (this.beacon.material as THREE.MeshBasicMaterial).opacity = (1 - pulse) * (this.flare > 0 ? 0.9 : 0.42);
    this.throwChips(d, dt, bx, by);

    this.sinceBuild += dt;
    if (d.path.length !== this.lastBuild && (this.sinceBuild > 0.12 || d.status !== "drilling")) {
      this.lastBuild = d.path.length;
      this.sinceBuild = 0;
      this.rebuild(d);
    }
    this.string.update(d, dt, this.bitPos.set(bx, by, 0));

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
      c.setHex(inPay ? 0xe59a2a : 0x6e5f50);
      col.push(c.r, c.g, c.b);
    }
    pos.push(d.h / FT, -d.tvd / FT, 0);
    col.push(c.r, c.g, c.b);
    setLine(this.boreShade, pos.map((v, i) => (i % 3 === 2 ? -0.006 : v)));
    setLine(this.boreLip, pos.map((v, i) => (i % 3 === 2 ? -0.003 : v)));
    setLine(this.bore, pos);
    setLine(this.boreInner, pos.map((v, i) => (i % 3 === 2 ? 0.01 : v)), col);
    this.string.setPath(pos);

    // The pay as logged: solid, wherever the wellbore came near enough to correlate it.
    const seen = pts.filter((p) => p.tvd > p.top - 140);
    if (this.payTruth) {
      this.group.remove(this.payTruth);
      this.payTruth.geometry.dispose();
    }
    if (seen.length > 1) {
      const xs = seen.map((p) => p.h / FT), top = seen.map((p) => -p.top / FT), base = seen.map((p) => -p.base / FT);
      // Widen the logged strip a little behind and ahead of the samples so it reads as a band.
      const mat = (this.payTruth?.material as THREE.ShaderMaterial | undefined) ?? rockMaterial("pay", 1, 0.5);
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
    this.string.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (mat as THREE.MeshBasicMaterial | undefined)?.map?.dispose();
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
  }
}
