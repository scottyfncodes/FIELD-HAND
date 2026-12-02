/**
 * Player profiles for campaign simulations. Each "hands" drives the drilling console the way a
 * person of that skill does, using only what the HUD shows: the rock's name and note, the gauges,
 * the mud window, the inclination and offset, the gamma and the pay-in / pay-out calls, the dashed
 * prognosis. Decisions come at human intervals, not every tick. Deterministic: noise is keyed to
 * the seed.
 */
import { FORMATIONS, PAY } from "../../src/sim/geology";
import { PLAN_RADIUS, callTD, prognosisAt, tripForBit, type Drill } from "../../src/sim/drill";
import type { Knowledge } from "../../src/sim/geology";
import { rngUnit } from "../../src/sim/rng";

export interface Hands {
  name: string;
  /** Fraction of each rock's founder points the hands run at, and how far they wander from it. */
  lever: number;
  leverNoise: number;
  /** Chance per rock of setting the mud for the next one ahead (the coach asks for it). */
  mudAhead: number;
  /** Inclination error tolerated (degrees) before a correction, and game hours between looks. */
  band: number;
  every: number;
  /** How the lateral is steered: on the dashed prognosis and the logged pay, or by reacting to pay-out calls. */
  lateral: "prognosis" | "react";
  /** TVD error (ft) from the target tolerated in the lateral. */
  tvdBand: number;
  /** Bit wear at which they trip. */
  tripAt: number;
  /** Fraction of decisions spent off bottom, fiddling. */
  idle: number;
  /** Chance per look of answering a flowing well or losses straight away. */
  react: number;
  /** Where they call TD: at the setback, or after this much lateral. */
  td: "setback" | number;
}

export const HANDS: Record<string, Hands> = {
  skilled: { name: "skilled", lever: 0.97, leverNoise: 0.04, mudAhead: 1, band: 1.2, every: 0.15, lateral: "prognosis", tvdBand: 4, tripAt: 0.92, idle: 0, react: 1, td: "setback" },
  competent: { name: "competent", lever: 0.85, leverNoise: 0.12, mudAhead: 0.85, band: 2.5, every: 0.35, lateral: "prognosis", tvdBand: 9, tripAt: 0.9, idle: 0.04, react: 1, td: "setback" },
  /** Competent hands on a hole that fights back: the salt washes out and the Wolfcamp kicks on every well. */
  unlucky: { name: "unlucky", lever: 0.85, leverNoise: 0.12, mudAhead: 0, band: 2.5, every: 0.35, lateral: "prognosis", tvdBand: 9, tripAt: 0.9, idle: 0.04, react: 0, td: "setback" },
  novice: { name: "novice", lever: 0.62, leverNoise: 0.3, mudAhead: 0.45, band: 4.5, every: 0.7, lateral: "react", tvdBand: 14, tripAt: 1.0, idle: 0.1, react: 0.6, td: 2600 },
  reckless: { name: "reckless", lever: 1.35, leverNoise: 0.2, mudAhead: 0, band: 6, every: 1.0, lateral: "react", tvdBand: 20, tripAt: 1.0, idle: 0.14, react: 0.04, td: 1800 },
};

interface State {
  next: number;
  rock: number;
  wob: number;
  rpm: number;
  mudPlanned: Set<number>;
  wantDown: number;
  wantUp: number;
}

const states = new WeakMap<Drill, State>();

/** One look at the console. `minLateral` is the program's TD floor (discovery well). */
export function drive(h: Hands, d: Drill, k: Knowledge, minLateral = 0): void {
  if (d.status !== "drilling") return;
  let s = states.get(d);
  if (!s) {
    s = { next: 0, rock: -1, wob: 0, rpm: 0, mudPlanned: new Set(), wantDown: 0, wantUp: 0 };
    states.set(d, s);
  }
  // Emergencies get an answer right away: a dead bit, a flowing well, losses.
  if (d.wear >= h.tripAt) {
    tripForBit(d);
    return;
  }
  const f = FORMATIONS[d.formation]!;
  const heed = rngUnit(d.seed, "hands", h.name, "react", Math.floor(d.hours / 0.25)) < h.react;
  if (heed && d.kick > 0.3 && d.mwTarget < f.pore + 0.2) d.mwTarget = Math.round((f.pore + 0.3) * 10) / 10;
  if (heed && d.losses && d.mwTarget > f.frac) d.mwTarget = Math.round((f.frac - 0.2) * 10) / 10;
  if (d.hours < s.next) return;
  s.next = d.hours + h.every;
  const r = (key: string, i = 0) => rngUnit(d.seed, "hands", h.name, key, i, Math.floor(d.hours / h.every));

  // Levers: settle on a feel for each new rock.
  if (s.rock !== d.formation) {
    s.rock = d.formation;
    const n = (k2: string) => 1 + (rngUnit(d.seed, "hands", h.name, k2, d.formation, d.bits) - 0.5) * 2 * h.leverNoise;
    s.wob = Math.min(1, f.wob * h.lever * n("w"));
    s.rpm = Math.min(1, f.rpm * h.lever * n("r"));
  }
  // A careful hand backs off when the rig shakes.
  if (d.stress > 0.5 && h.lever < 1.1) {
    s.wob = Math.max(0.1, s.wob - 0.05);
    s.rpm = Math.max(0.1, s.rpm - 0.04);
  }
  d.wob = r("idle") < h.idle ? 0 : s.wob;
  d.rpm = s.rpm;
  if (d.cuttings > 0.75) d.wob = 0;

  // Mud: the coach calls for the next rock's window; some hands listen.
  const nf = FORMATIONS[d.formation + 1];
  if (nf && d.formation + 1 <= PAY && nf.top - d.tvd < 600 && nf.top - d.tvd > 0 && !s.mudPlanned.has(d.formation + 1)) {
    s.mudPlanned.add(d.formation + 1);
    if (r("mud", d.formation) < h.mudAhead) d.mwTarget = Math.round(Math.min(nf.pore + 0.25, f.frac - 0.05) * 10) / 10;
  }

  // Steering.
  let wantInc = 0;
  if (d.md > d.plan.kop) wantInc = Math.min(90, ((d.md - d.plan.kop) / PLAN_RADIUS) * (180 / Math.PI));
  if (d.landed) {
    if (h.lateral === "prognosis") {
      const [t, b] = prognosisAt(d.seed, k, d.plan, d.h + 150);
      const last = d.path[d.path.length - 1]!;
      const mid = (last.top + last.base) / 2;
      const tgt = Math.abs(mid - (t + b) / 2) < 40 ? mid : (t + b) / 2;
      const err = tgt - d.tvd;
      wantInc = Math.abs(err) < h.tvdBand ? 90 : 90 - (Math.atan2(err, 300) * 180) / Math.PI;
    } else {
      // Reacting to the calls: out the top, drop; out the bottom, climb; otherwise hold flat-ish.
      if (!d.inPay) {
        // Above the pay the hole must go deeper (inclination under 90); below it, shallower.
        const last = d.path[d.path.length - 1]!;
        wantInc = d.tvd < last.top ? 86 : 94;
      } else wantInc = 90;
    }
  }
  const err = wantInc - d.inc;
  const offAzi = Math.abs(d.azi) > h.band + 1;
  const steer = Math.abs(err) > h.band || offAzi;
  if (steer) {
    d.slide = true;
    d.toolface = offAzi && Math.abs(err) < h.band ? (d.azi > 0 ? 270 : 90) : err > 0 ? 0 : 180;
  } else if (Math.abs(err) < h.band / 2) d.slide = false;

  // TD.
  const tdAt = h.td === "setback" ? Infinity : Math.max(h.td, minLateral);
  if (d.landed && d.lateralFt >= Math.max(tdAt, minLateral)) callTD(d, "TD called.");
}
