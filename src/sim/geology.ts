/**
 * The Caprock Draw lease's ground. Same rules as BLACK GOLD's geology (sim/geology/truth):
 * truth is a pure function of the world seed, regenerated on demand and never shown directly.
 * The player sees a prognosis built only from what the company knows (offset wells, seismic,
 * its own logs), drawn dashed, and the truth only where a wellbore has logged it, drawn solid.
 *
 * Units: feet. Plan: x east, y north, origin at the lease centre. Depth: TVD below ground.
 */
import { rngUnit, type Seed } from "./rng";

export const LEASE_HALF_FT = 4000;
/** Texas Rule 37: a well may not be completed closer than 330 ft to a lease line. */
export const SETBACK_FT = 330;

export type Pattern = "dots" | "dash" | "brick" | "cross" | "blank" | "chert";

export interface Formation {
  id: string;
  name: string;
  /** Prognosed regional top (ft TVD) at the lease centre. The pay bench's top comes from payTop(). */
  top: number;
  color: string;
  pattern: Pattern;
  /** Base rate of penetration (ft/hr) at the sweet spot with a sharp bit. */
  rop: number;
  /** The founder points: weight on bit and rotary speed (0..1 of the levers) past which more only shakes the string. */
  wob: number;
  rpm: number;
  /** How quickly it wears a bit (1 = typical). */
  abrasive: number;
  /** Mud window (ppg): below pore the well flows (or salt washes out); above frac the rock takes mud. */
  pore: number;
  frac: number;
  /** Gamma ray (API): shale reads hot, clean rock reads cool. */
  gamma: number;
  /** What the offset well's driller wrote about it. */
  note: string;
}

export const FORMATIONS: readonly Formation[] = [
  { id: "redbeds", name: "Dockum red beds", top: 0, color: "#b0573d", pattern: "dash", rop: 260, wob: 0.42, rpm: 0.88, abrasive: 0.35, pore: 8.5, frac: 12.4, gamma: 88, note: "Soft red clay. Light weight, spin it fast. Heavy weight balls the bit." },
  { id: "salt", name: "Salado salt", top: 1150, color: "#e5dccb", pattern: "cross", rop: 210, wob: 0.55, rpm: 0.72, abrasive: 0.25, pore: 9.9, frac: 13.0, gamma: 18, note: "Salt. Carry 10 ppg or better or the hole washes out." },
  { id: "sanandres", name: "San Andres dolomite", top: 2650, color: "#a9a596", pattern: "brick", rop: 95, wob: 0.82, rpm: 0.4, abrasive: 0.7, pore: 8.4, frac: 10.3, gamma: 28, note: "Hard and vuggy. Lean on it, slow the table. Heavy mud gets lost here." },
  { id: "clearfork", name: "Clear Fork", top: 4450, color: "#c8a878", pattern: "dots", rop: 150, wob: 0.66, rpm: 0.6, abrasive: 0.5, pore: 8.8, frac: 11.6, gamma: 66, note: "Mixed sand and dolomite. Middle of the road." },
  { id: "spraberry", name: "Spraberry", top: 6050, color: "#8f8a6a", pattern: "dots", rop: 165, wob: 0.58, rpm: 0.74, abrasive: 0.55, pore: 9.2, frac: 12.2, gamma: 92, note: "Silty sand. Takes speed well." },
  { id: "dean", name: "Dean sand", top: 7380, color: "#d1b373", pattern: "dots", rop: 120, wob: 0.52, rpm: 0.5, abrasive: 1.0, pore: 9.7, frac: 12.4, gamma: 58, note: "Abrasive sand. Chews bits. Go easy." },
  { id: "wolfcamp", name: "Wolfcamp shale", top: 7660, color: "#4f4a45", pattern: "dash", rop: 135, wob: 0.6, rpm: 0.66, abrasive: 0.45, pore: 10.3, frac: 12.9, gamma: 128, note: "Overpressured. Weight up past 10.3 before you get here." },
  { id: "pay", name: "Wolfcamp A bench", top: 8240, color: "#2a2018", pattern: "chert", rop: 150, wob: 0.62, rpm: 0.72, abrasive: 0.45, pore: 10.4, frac: 13.0, gamma: 42, note: "The pay. Clean, cool gamma. Stay in it." },
  { id: "wolfcampb", name: "Wolfcamp B shale", top: 8290, color: "#5c544c", pattern: "dash", rop: 120, wob: 0.6, rpm: 0.62, abrasive: 0.5, pore: 10.6, frac: 13.2, gamma: 112, note: "Below the pay. Hot gamma." },
];
export const PAY = FORMATIONS.findIndex((f) => f.id === "pay");
export const ABOVE_PAY = PAY - 1;

/** An offset well: an old vertical hole outside the lease that logged the pay. Public record. */
export interface OffsetWell {
  name: string;
  operator: string;
  year: number;
  x: number;
  y: number;
}

export const OFFSETS: readonly OffsetWell[] = [
  { name: "Brunson No. 1", operator: "Humble Oil & Refining", year: 1957, x: -4450, y: 2600 },
  { name: "J. T. Pruett No. 2", operator: "Magnolia Petroleum", year: 1962, x: 4420, y: 3900 },
  { name: "Caprock State No. 1", operator: "Sun Oil", year: 1971, x: 900, y: -4430 },
];

/** Surveyed pad sites: graded, staked, waiting for a rig. */
export interface PadSite {
  id: string;
  label: string;
  x: number;
  y: number;
}

export const PADS: readonly PadSite[] = [
  { id: "A", label: "Pad A", x: -2500, y: -1900 },
  { id: "B", label: "Pad B", x: -2300, y: 2100 },
  { id: "C", label: "Pad C", x: 1500, y: -2500 },
  { id: "D", label: "Pad D", x: 2100, y: 1500 },
];

/**
 * The discovery prospect: every company opens on the same deal, a staked line that the previous
 * operator shot one 2D seismic line along and never drilled. Which pad and which way it runs is
 * the seed's; the main sweet spot sits on it and the fault keeps clear of it, so the first well
 * finds oil. Only the pads' inward-facing lines are candidates: each has a full 4,000 ft lateral.
 */
export interface Prospect {
  pad: PadSite;
  azi: number;
}
const PROSPECT_LINES: readonly [string, number][] = [["A", 90], ["A", 0], ["B", 90], ["B", 180], ["C", 270], ["C", 0], ["D", 270], ["D", 180]];
/** Where the lateral of a line starts and ends (ft from the pad), matching the planned curve. */
const PROSPECT_NEAR = 600, PROSPECT_FAR = 4600;

export function prospect(seed: Seed): Prospect {
  const [id, azi] = PROSPECT_LINES[Math.floor(rngUnit(seed, "prospect") * PROSPECT_LINES.length)]!;
  return { pad: PADS.find((p) => p.id === id)!, azi };
}

/** A point on the prospect line, `along` ft from its pad. */
export function prospectPoint(p: Prospect, along: number): [number, number] {
  const a = (p.azi * Math.PI) / 180;
  return [p.pad.x + Math.sin(a) * along, p.pad.y + Math.cos(a) * along];
}

// ── Noise (pure, keyed): smooth value noise from BLACK GOLD's counter-based rng.

function lattice(seed: Seed, key: string, ix: number, iy: number): number {
  return rngUnit(seed, key, ix, iy) * 2 - 1;
}
const fade = (t: number) => t * t * (3 - 2 * t);

/** Smooth value noise in [-1, 1] with feature size `scale` ft. */
export function noise2(seed: Seed, key: string, x: number, y: number, scale: number): number {
  const fx = x / scale, fy = y / scale;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fade(fx - ix), ty = fade(fy - iy);
  const a = lattice(seed, key, ix, iy), b = lattice(seed, key, ix + 1, iy);
  const c = lattice(seed, key, ix, iy + 1), d = lattice(seed, key, ix + 1, iy + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

// ── Truth

export interface Ground {
  seed: Seed;
  dipX: number;
  dipY: number;
  /** A normal fault across the lease: points on the far side of the line are thrown down. */
  fault: { x: number; y: number; nx: number; ny: number; throw: number };
  sweet: { x: number; y: number; r: number }[];
  /** How far each shallow formation's true top lies from its prognosis (ft). */
  topOffsets: number[];
}

const cache = new Map<Seed, Ground>();

export function ground(seed: Seed): Ground {
  const hit = cache.get(seed);
  if (hit) return hit;
  const u = (...k: (string | number)[]) => rngUnit(seed, "ground", ...k);
  const fa = u("fault-angle") * Math.PI;
  // The main sweet spot sits on the prospect line, somewhere along its lateral; the second roams.
  const pr = prospect(seed);
  const [s0x, s0y] = prospectPoint(pr, 1700 + u("s0-along") * 1600);
  const side = (u("s0-side") - 0.5) * 500, a = (pr.azi * Math.PI) / 180;
  const fault = {
    x: (u("fx") - 0.5) * 3000,
    y: (u("fy") - 0.5) * 3000,
    nx: Math.cos(fa),
    ny: Math.sin(fa),
    throw: 26 + u("throw") * 22,
  };
  // Keep the fault at least 450 ft off the prospect lateral, moving it the shorter way.
  let lo = Infinity, hi = -Infinity;
  for (let s = PROSPECT_NEAR; s <= PROSPECT_FAR; s += 200) {
    const [x, y] = prospectPoint(pr, s);
    const d = (x - fault.x) * fault.nx + (y - fault.y) * fault.ny;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  const clear = 450;
  if (lo < clear && hi > -clear) {
    const shift = Math.abs(clear - lo) < Math.abs(hi + clear) ? clear - lo : -(hi + clear);
    fault.x -= fault.nx * shift;
    fault.y -= fault.ny * shift;
  }
  const g: Ground = {
    seed,
    dipX: (u("dipx") - 0.5) * 0.03,
    dipY: (u("dipy") - 0.5) * 0.03,
    fault,
    sweet: [
      { x: s0x + Math.cos(a) * side, y: s0y - Math.sin(a) * side, r: 2100 + u("sr", 0) * 800 },
      { x: (u("sx", 1) - 0.5) * 6000, y: (u("sy", 1) - 0.5) * 6000, r: 1100 + u("sr", 1) * 600 },
    ],
    topOffsets: FORMATIONS.map((_, i) => (i === 0 ? 0 : (u("top", i) - 0.5) * 70)),
  };
  cache.set(seed, g);
  return g;
}

/** Signed distance (ft) across the fault; positive is the downthrown side. */
export function faultSide(g: Ground, x: number, y: number): number {
  return (x - g.fault.x) * g.fault.nx + (y - g.fault.y) * g.fault.ny;
}

function undulation(seed: Seed, x: number, y: number): number {
  return 17 * noise2(seed, "und", x, y, 2600) + 6 * noise2(seed, "und2", x, y, 900);
}
function roughness(seed: Seed, x: number, y: number): number {
  return 2.5 * noise2(seed, "rough", x, y, 260);
}
const throwAt = (g: Ground, x: number, y: number) => {
  const s = faultSide(g, x, y);
  return g.fault.throw * Math.min(1, Math.max(0, (s + 12) / 24));
};

/** True top of the pay bench (ft TVD). */
export function payTop(g: Ground, x: number, y: number): number {
  return 8240 + g.dipX * x + g.dipY * y + undulation(g.seed, x, y) + roughness(g.seed, x, y) + throwAt(g, x, y);
}

/** The bench thickens where it is richest: up to a dozen feet more in the heart of the main sweet spot. */
export function payThickness(g: Ground, x: number, y: number): number {
  const s = g.sweet[0]!;
  const core = Math.exp(-(((x - s.x) ** 2 + (y - s.y) ** 2) / (s.r * s.r)) * 1.2);
  return 38 + 11 * noise2(g.seed, "thick", x, y, 2200) + 12 * core;
}

/** Reservoir quality, 0..1: porosity and fractures, richest in the sweet spots. */
export function payQuality(g: Ground, x: number, y: number): number {
  let q = 0.18;
  for (const [i, s] of g.sweet.entries()) {
    const d2 = ((x - s.x) ** 2 + (y - s.y) ** 2) / (s.r * s.r);
    q += (i === 0 ? 0.72 : 0.5) * Math.exp(-d2 * 1.6);
  }
  q += 0.12 * noise2(g.seed, "qual", x, y, 1300);
  return Math.min(1, Math.max(0, q));
}

/** Which formation the point is in (index into FORMATIONS). */
export function formationAt(g: Ground, x: number, y: number, tvd: number): number {
  const top = payTop(g, x, y);
  if (tvd >= top + payThickness(g, x, y)) return PAY + 1;
  if (tvd >= top) return PAY;
  for (let i = ABOVE_PAY; i > 0; i--) {
    if (tvd >= trueTop(g, i, x, y)) return i;
  }
  return 0;
}

/** True top of a formation above the pay. */
export function trueTop(g: Ground, i: number, x: number, y: number): number {
  const f = FORMATIONS[i]!;
  const base = f.top + g.topOffsets[i]! + (g.dipX * x + g.dipY * y) * (f.top / 8240);
  if (i === ABOVE_PAY) return Math.min(base, payTop(g, x, y) - 120);
  return base;
}

/** Gamma ray at a point: a formation's own reading, shading toward its neighbour within a few feet of a bed boundary. */
export function gammaAt(g: Ground, x: number, y: number, tvd: number): number {
  const i = formationAt(g, x, y, tvd);
  let gr = FORMATIONS[i]!.gamma;
  if (i === PAY || i === ABOVE_PAY || i === PAY + 1) {
    const top = payTop(g, x, y), base = top + payThickness(g, x, y);
    const shoulder = 7;
    const dTop = tvd - top, dBase = base - tvd;
    if (i === PAY) {
      const hot = Math.max(0, 1 - Math.min(dTop, dBase) / shoulder);
      gr += hot * hot * 55;
    } else if (i === ABOVE_PAY && -dTop < shoulder) {
      gr -= (1 - -dTop / shoulder) * 35;
    } else if (i === PAY + 1 && -dBase < shoulder) {
      gr -= (1 - -dBase / shoulder) * 30;
    }
  }
  return gr + 6 * noise2(g.seed, "gr", x + tvd * 3.1, y, 22);
}

// ── Knowledge: what the company can know, and the prognosis it builds from it.

export interface Control {
  x: number;
  y: number;
  /** Logged pay top here (ft TVD). */
  top: number;
}

export interface Knowledge {
  seismic: boolean;
  /** Points where the company's own wellbores logged the pay (and the 2D line's depth ties). */
  controls: Control[];
  /** 2D seismic lines the company holds: [x0, y0, x1, y1]. Each shows the rock's quality along it, a few hundred feet wide. */
  lines?: [number, number, number, number][];
}

export const emptyKnowledge = (): Knowledge => ({ seismic: false, controls: [] });

/** The prospect's 2D line as a segment, pad to the far end of its lateral. */
export function prospectSegment(seed: Seed): [number, number, number, number] {
  const p = prospect(seed);
  const [x1, y1] = prospectPoint(p, PROSPECT_FAR);
  return [p.pad.x, p.pad.y, x1, y1];
}

/**
 * The previous operator's 2D seismic line along the prospect, depth-tied to the offsets: the pay
 * top every 400 ft along the line, good to about five feet. It comes with the lease.
 */
export function prospectLine(seed: Seed): Control[] {
  const g = ground(seed), pr = prospect(seed);
  const out: Control[] = [];
  for (let s = 0; s <= PROSPECT_FAR; s += 400) {
    const [x, y] = prospectPoint(pr, s);
    out.push({ x, y, top: payTop(g, x, y) + (rngUnit(seed, "line", s) - 0.5) * 10 });
  }
  return out;
}

/** The regional plane fitted through the three offset wells' logged tops. */
function offsetPlane(g: Ground): [number, number, number] {
  const p = OFFSETS.map((o) => [o.x, o.y, payTop(g, o.x, o.y)] as const);
  const [a, b, c] = [p[0]!, p[1]!, p[2]!];
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  // z = a.z - (nx (x - a.x) + ny (y - a.y)) / nz
  return [a[2] + (nx * a[0] + ny * a[1]) / nz, -nx / nz, -ny / nz];
}

/** The seismic interpretation's depth-conversion error: a constant the company cannot see. */
function seismicBias(g: Ground): number {
  return (rngUnit(g.seed, "ground", "seis-bias") - 0.5) * 22;
}

/** Prognosed pay top before any of the company's own wells. */
function basePrognosis(g: Ground, k: Knowledge, x: number, y: number): number {
  if (!k.seismic) {
    const [c, mx, my] = offsetPlane(g);
    return c + mx * x + my * y;
  }
  // Seismic resolves the structure and the fault, not the fine roughness, and sits a little off in depth.
  const shift = 90;
  const s = faultSide(g, x, y) - shift;
  const thr = g.fault.throw * 0.9 * Math.min(1, Math.max(0, (s + 30) / 60));
  return 8240 + g.dipX * x + g.dipY * y + undulation(g.seed, x, y) + thr + seismicBias(g);
}

/** Prognosed pay top (ft TVD): the base prognosis, tied to the company's own logs nearby. */
export function prognosedTop(g: Ground, k: Knowledge, x: number, y: number): number {
  const base = basePrognosis(g, k, x, y);
  if (k.controls.length === 0) return base;
  let wsum = 0.25, rsum = 0;
  const sigma2 = 2 * 900 * 900;
  for (const c of k.controls) {
    const w = Math.exp(-((x - c.x) ** 2 + (y - c.y) ** 2) / sigma2);
    if (w < 1e-4) continue;
    wsum += w;
    rsum += w * (c.top - basePrognosis(g, k, c.x, c.y));
  }
  return base + rsum / wsum;
}

export function prognosedThickness(g: Ground, k: Knowledge, x: number, y: number): number {
  return k.seismic ? payThickness(g, x, y) * 0.9 + 4 : 38;
}

/** Prognosed quality: offset-well average without seismic; a fair attribute map with it, or close to a 2D line. */
export function prognosedQuality(g: Ground, k: Knowledge, x: number, y: number): number {
  const seen = Math.min(1, Math.max(0, payQuality(g, x, y) + 0.08 * noise2(g.seed, "seis-q", x, y, 700)));
  if (k.seismic) return seen;
  let ws = 0, qs = 0;
  for (const o of OFFSETS) {
    const w = 1 / (1 + ((x - o.x) ** 2 + (y - o.y) ** 2) / 1.2e7);
    ws += w;
    qs += w * payQuality(g, o.x, o.y);
  }
  const guess = 0.15 + 0.7 * (qs / ws);
  // A 2D line sees a strip a few hundred feet either side of it, fading out.
  let near = 0;
  for (const [x0, y0, x1, y1] of k.lines ?? []) {
    const dx = x1 - x0, dy = y1 - y0;
    const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
    near = Math.max(near, 1 - Math.min(1, Math.max(0, (d - 200) / 250)));
  }
  return guess + (seen - guess) * near;
}

/** True tops above the pay as the prognosis has them (the regional tops plus dip). */
export function prognosedTopOf(i: number, x: number, y: number, g: Ground, k: Knowledge): number {
  if (i === PAY) return prognosedTop(g, k, x, y);
  if (i === PAY + 1) return prognosedTop(g, k, x, y) + prognosedThickness(g, k, x, y);
  const f = FORMATIONS[i]!;
  return f.top + (g.dipX * x + g.dipY * y) * (f.top / 8240) * (k.seismic ? 1 : 0.6);
}

/** Furthest a lateral can run from (x, y) along azimuth (deg from north) and stay inside the setback. */
export function maxLateralReach(x: number, y: number, aziDeg: number): number {
  const a = (aziDeg * Math.PI) / 180;
  const dx = Math.sin(a), dy = Math.cos(a);
  const lim = LEASE_HALF_FT - SETBACK_FT;
  let t = Infinity;
  if (dx > 1e-6) t = Math.min(t, (lim - x) / dx);
  if (dx < -1e-6) t = Math.min(t, (-lim - x) / dx);
  if (dy > 1e-6) t = Math.min(t, (lim - y) / dy);
  if (dy < -1e-6) t = Math.min(t, (-lim - y) / dy);
  return Math.max(0, t);
}
