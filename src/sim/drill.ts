/**
 * The drilling sequence: one horizontal well from a pad, as a deterministic step function.
 *
 * Real principles, kept honest but arcade-sized:
 *  - rate of penetration rises with weight on bit and rotary speed up to each rock's founder point,
 *    then stops rising while vibration (and bit wear) climbs;
 *  - a bent-housing mud motor steers only while sliding (no rotary): the bit builds, drops or turns
 *    toward the toolface; rotating holds the angle, drills faster and cleans the hole;
 *  - cuttings settle in high-angle hole unless the pipe turns or the pumps circulate off bottom;
 *  - the mud weight must sit inside each rock's window: below pore pressure the well kicks
 *    (in salt, the hole washes out), above the fracture gradient the rock takes mud;
 *  - gamma ray tells clean pay (cool) from shale (hot), and is how the lateral is steered.
 */
import { rngUnit } from "./rng";
import {
  FORMATIONS, PAY, formationAt, gammaAt, ground, payQuality, payThickness, payTop, prognosedThickness,
  prognosedTop, maxLateralReach, type Ground, type Knowledge, type PadSite,
} from "./geology";
import { COSTS } from "./economy";

/** Planned build rate (deg per 100 ft); the motor's slide rate is a little higher so there is room to rotate. */
export const PLAN_BUILD = 10;
export const MOTOR_BUILD = 12.5;
export const PLAN_RADIUS = 5729.6 / PLAN_BUILD;
export const CORRIDOR_FT = 300;
/** The longest lateral a 1988 rig and motor will push. */
export const MAX_LATERAL_FT = 4000;
const BIT_LIFE_FT = 5600;

export type CostKey = "spread" | "bits" | "mud" | "trouble";
export type Phase = "vertical" | "curve" | "lateral";
export type Status = "drilling" | "tripping" | "incident" | "td";

export interface Plan {
  pad: PadSite;
  azi: number;
  kop: number;
  landTvd: number;
  /** Planned lateral length beyond the landing point (ft): as far as the setback allows. */
  reach: number;
}

export interface PathPoint {
  md: number;
  h: number;
  tvd: number;
  off: number;
  /** True pay top and base beneath this point: revealed (drawn solid) only behind the bit. */
  top: number;
  base: number;
}

export interface DrillEvent {
  kind: "top" | "incident" | "trip-done" | "bit-dead" | "pay-in" | "pay-out" | "landed" | "setback" | "losses" | "kick-warn" | "fault";
  text: string;
  formation?: number;
}

export interface Drill {
  plan: Plan;
  // Controls (0..1 levers, degrees for toolface, ppg for mud).
  wob: number;
  rpm: number;
  slide: boolean;
  toolface: number;
  mwTarget: number;
  // Hole.
  md: number;
  tvd: number;
  h: number;
  off: number;
  inc: number;
  azi: number;
  formation: number;
  // Condition.
  mw: number;
  wear: number;
  cuttings: number;
  kick: number;
  stress: number;
  rop: number;
  losses: boolean;
  gamma: number;
  // Time and money.
  hours: number;
  costs: Record<CostKey, number>;
  status: Status;
  busyLeft: number;
  /** How long the current trip or incident takes in all (hours), for showing its progress. */
  busyTotal: number;
  busyLabel: string;
  bits: number;
  // Lateral accounting.
  landed: boolean;
  inPay: boolean;
  payFt: number;
  effFt: number;
  lateralFt: number;
  path: PathPoint[];
  log: { md: number; gamma: number }[];
  events: DrillEvent[];
  logged: { x: number; y: number; top: number }[];
  /** Why the well ended, once it has. */
  tdReason: string;
  seed: string;
}

export function makePlan(g: Ground, k: Knowledge, pad: PadSite, azi: number): Plan {
  const a = (azi * Math.PI) / 180;
  const lx = pad.x + Math.sin(a) * PLAN_RADIUS, ly = pad.y + Math.cos(a) * PLAN_RADIUS;
  const landTvd = prognosedTop(g, k, lx, ly) + prognosedThickness(g, k, lx, ly) * 0.45;
  return { pad, azi, kop: Math.round(landTvd - PLAN_RADIUS), landTvd, reach: Math.max(0, Math.min(MAX_LATERAL_FT, maxLateralReach(pad.x, pad.y, azi) - PLAN_RADIUS)) };
}

export function startDrill(seed: string, plan: Plan): Drill {
  const g = ground(seed);
  const top = payTop(g, plan.pad.x, plan.pad.y);
  return {
    plan, wob: 0.35, rpm: 0.5, slide: false, toolface: 0, mwTarget: 9.0,
    md: 0, tvd: 0, h: 0, off: 0, inc: 0, azi: 0, formation: 0,
    mw: 9.0, wear: 0, cuttings: 0, kick: 0, stress: 0, rop: 0, losses: false, gamma: FORMATIONS[0]!.gamma,
    hours: 0, costs: { spread: 0, bits: COSTS.bit, mud: 0, trouble: 0 }, status: "drilling", busyLeft: 0, busyTotal: 0, busyLabel: "", bits: 1,
    landed: false, inPay: false, payFt: 0, effFt: 0, lateralFt: 0,
    path: [{ md: 0, h: 0, tvd: 0, off: 0, top, base: top + payThickness(g, plan.pad.x, plan.pad.y) }],
    log: [], events: [], logged: [], tdReason: "", seed,
  };
}

/** Plan-view position of a point on the well (ft, lease coordinates). */
export function planXY(plan: Plan, h: number, off: number): [number, number] {
  const a = (plan.azi * Math.PI) / 180;
  return [plan.pad.x + Math.sin(a) * h + Math.cos(a) * off, plan.pad.y + Math.cos(a) * h - Math.sin(a) * off];
}

export function phaseOf(d: Drill): Phase {
  if (d.landed) return "lateral";
  if (d.inc > 4 || d.md > d.plan.kop - 40) return "curve";
  return "vertical";
}

/** Real seconds to game hours: brisk through the overburden, slow where the steering matters. */
export function timeScale(d: Drill): number {
  if (d.status !== "drilling") return 2.4;
  const p = phaseOf(d);
  return p === "vertical" ? 1.5 : p === "curve" ? 0.42 : 0.55;
}

const bell = (x: number, mu: number, w: number) => Math.exp(-(((x - mu) / w) ** 2));
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export interface Rates {
  rop: number;
  stress: number;
}

/** Rate of penetration and vibration for the current levers in a formation. Exposed for tests and the HUD. */
export function rates(d: Pick<Drill, "wob" | "rpm" | "slide" | "wear" | "cuttings" | "losses">, fi: number): Rates {
  const f = FORMATIONS[fi]!;
  if (d.wob < 0.03) return { rop: 0, stress: 0 };
  const wf = d.wob <= f.wob ? d.wob / f.wob : 1 + 0.1 * ((d.wob - f.wob) / (1 - f.wob));
  const rpm = d.slide ? 0 : d.rpm;
  const rf = d.slide ? 0.5 : 0.3 + 0.7 * (rpm <= f.rpm ? rpm / f.rpm : 1 + 0.08 * ((rpm - f.rpm) / (1 - f.rpm)));
  const overW = Math.max(0, d.wob - f.wob) / (1 - f.wob);
  const overR = d.slide ? 0 : Math.max(0, rpm - f.rpm) / (1 - f.rpm);
  // Stick-slip: heavy weight with the table barely turning, in hard rock.
  const stick = !d.slide && f.wob > 0.7 && rpm < 0.2 && d.wob > 0.4 ? 0.35 : 0;
  const stress = clamp(overW * 1.25 + overR * 1.05 + stick, 0, 1.5);
  let rop = f.rop * wf * rf;
  rop *= 1 - 0.6 * d.wear ** 1.5;
  rop *= 1 - 0.35 * Math.max(0, stress - 0.55);
  rop *= 1 - 0.45 * Math.max(0, d.cuttings - 0.6) / 0.4;
  if (d.losses) rop *= 0.7;
  return { rop: Math.max(0, rop), stress };
}

function charge(d: Drill, key: CostKey, dollars: number): void {
  d.costs[key] += dollars;
}

export const totalCost = (d: Drill) => d.costs.spread + d.costs.bits + d.costs.mud + d.costs.trouble;

function busy(d: Drill, status: Status, hours: number, label: string): void {
  d.status = status;
  d.busyLeft = hours;
  d.busyTotal = hours;
  d.busyLabel = label;
  d.slide = false;
}

export function tripForBit(d: Drill): void {
  if (d.status !== "drilling") return;
  charge(d, "bits", COSTS.bit);
  d.bits++;
  busy(d, "tripping", 2 + (2 * d.md) / 1500, "Tripping for a new bit");
}

export function callTD(d: Drill, reason: string): void {
  if (d.status === "td") return;
  d.status = "td";
  d.slide = false;
  d.tdReason = reason;
}

/** Advance the well by `dt` game hours. Events raised are appended to d.events. */
export function step(d: Drill, k: Knowledge, dt: number): void {
  if (d.status === "td" || dt <= 0) return;
  const g = ground(d.seed);
  d.hours += dt;
  charge(d, "spread", COSTS.spreadPerHour * dt);

  // Mud weight drifts toward the target as barite is added or the system is cut back.
  const dm = d.mwTarget - d.mw;
  if (Math.abs(dm) > 1e-4) {
    const move = dm > 0 ? Math.min(dm, 0.45 * dt) : Math.max(dm, -0.3 * dt);
    d.mw += move;
    charge(d, "mud", Math.abs(move) * (move > 0 ? COSTS.weightUpPerPpg : COSTS.cutBackPerPpg));
  }

  if (d.status === "tripping" || d.status === "incident") {
    d.busyLeft -= dt;
    d.rop = 0;
    d.stress = 0;
    d.cuttings = Math.max(0, d.cuttings - 0.8 * dt);
    if (d.busyLeft <= 0) {
      if (d.status === "tripping") {
        d.wear = 0;
        d.events.push({ kind: "trip-done", text: "New bit on bottom." });
      }
      d.status = "drilling";
      d.busyLabel = "";
    }
    return;
  }

  const fi = d.formation;
  const f = FORMATIONS[fi]!;
  const r = rates(d, fi);
  d.stress = r.stress;
  d.rop = d.wear >= 1 ? 0 : r.rop;

  // Mud window.
  d.losses = d.mw > f.frac + 0.02;
  if (d.losses) charge(d, "mud", COSTS.lossesPerHour * (1 + (d.mw - f.frac) * 2) * dt);
  const under = f.pore - d.mw;
  if (under > 0.02) {
    const before = d.kick;
    d.kick += under * 0.75 * dt;
    if (before < 0.4 && d.kick >= 0.4) d.events.push({ kind: "kick-warn", text: fi === 1 ? "Salt is washing out. Weight up." : "Pit gain. The well is flowing. Weight up." });
  } else {
    d.kick = Math.max(0, d.kick - 0.5 * dt);
  }
  if (d.kick >= 1) {
    d.kick = 0;
    d.mwTarget = Math.max(d.mwTarget, Math.round((f.pore + 0.3) * 10) / 10);
    d.mw = d.mwTarget;
    if (fi === 1) {
      charge(d, "trouble", COSTS.washout);
      busy(d, "incident", 12, "Washout: spotting a cement plug");
      d.events.push({ kind: "incident", text: "The salt washed out. Twelve hours and $45,000 to cement and redrill." });
    } else {
      charge(d, "trouble", COSTS.kick);
      busy(d, "incident", 30, "Well control: shut in and kill");
      d.events.push({ kind: "incident", text: "Kick. Shut in and circulated out with kill mud: thirty hours and $160,000." });
    }
    return;
  }

  // Hole cleaning: cuttings load against circulation.
  const incR = Math.abs(d.inc);
  const incF = 1 + 1.6 * bell(incR, 55, 22) + (incR > 70 ? 1.0 : 0);
  const highAngle = incR > 35;
  const boost = (d.wob < 0.03 ? 2.6 : 1) * (highAngle ? (d.slide ? 0.45 : 1 + 1.5 * d.rpm) : 1);
  d.cuttings = clamp(d.cuttings + (0.00079 * d.rop * incF - 0.35 * d.cuttings * boost) * dt, 0, 1);
  if (d.cuttings >= 0.995) {
    d.cuttings = 0.35;
    charge(d, "trouble", COSTS.stuck);
    busy(d, "incident", 20, "Stuck pipe: jarring free");
    d.events.push({ kind: "incident", text: "Stuck pipe in a cuttings bed. Twenty hours on the jars and $60,000." });
    return;
  }

  if (d.wear >= 1) return;

  // Drill ahead in short sub-steps.
  let left = d.rop * dt;
  while (left > 1e-6) {
    const ds = Math.min(left, 4);
    left -= ds;
    advance(d, g, k, ds);
    if (d.status !== "drilling") break;
  }
}

function advance(d: Drill, g: Ground, k: Knowledge, ds: number): void {
  const f = FORMATIONS[d.formation]!;
  d.md += ds;
  // Wear.
  d.wear = Math.min(1, d.wear + (ds * f.abrasive * (1 + 4 * d.stress * d.stress)) / BIT_LIFE_FT);
  if (d.wear >= 1) d.events.push({ kind: "bit-dead", text: "The bit is finished. Trip for a new one." });

  // Steering.
  const incR = (d.inc * Math.PI) / 180;
  if (d.slide) {
    const eff = 1 - Math.max(0, d.cuttings - 0.5) * 1.3;
    const br = (MOTOR_BUILD / 100) * Math.max(0.2, eff) * ds;
    const tf = (d.toolface * Math.PI) / 180;
    d.inc += br * Math.cos(tf);
    d.azi += (br * Math.sin(tf)) / Math.max(0.35, Math.abs(Math.sin(incR)));
  } else {
    const jitter = (rngUnit(d.seed, "walk", Math.floor(d.md / 30)) - 0.5) * 0.25;
    if (Math.abs(d.inc) < 12) d.inc += (-d.inc * 0.006 + jitter * 0.02) * ds;
    else d.inc += ((-0.55 + jitter) / 100) * ds;
    d.azi += (0.35 / 100) * ds * Math.min(1, Math.abs(Math.sin(incR)) * 2);
  }
  d.inc = clamp(d.inc, -25, 115);
  d.azi = clamp(d.azi, -60, 60);

  const i2 = (d.inc * Math.PI) / 180, a2 = (d.azi * Math.PI) / 180;
  d.tvd += ds * Math.cos(i2);
  d.h += ds * Math.sin(i2) * Math.cos(a2);
  d.off += ds * Math.sin(i2) * Math.sin(a2);
  const [x, y] = planXY(d.plan, d.h, d.off);

  // Rock and gamma.
  const fi = formationAt(g, x, y, d.tvd);
  if (fi !== d.formation) {
    const deeper = fi > d.formation;
    if (deeper && fi <= PAY && !(fi === PAY && d.landed)) {
      d.events.push({ kind: "top", formation: fi, text: `${FORMATIONS[fi]!.name} at ${Math.round(d.tvd).toLocaleString("en-US")} ft` });
    }
    d.formation = fi;
  }
  d.gamma = gammaAt(g, x, y, d.tvd);
  const last = d.log[d.log.length - 1];
  if (!last || d.md - last.md >= 8) d.log.push({ md: d.md, gamma: d.gamma });

  // Landing and the lateral.
  const top = payTop(g, x, y), base = top + payThickness(g, x, y);
  const inPay = d.tvd >= top && d.tvd <= base;
  if (!d.landed && d.inc >= 80 && (inPay || d.tvd > top - 10)) {
    d.landed = true;
    d.events.push({ kind: "landed", text: inPay ? "Landed in the pay." : "Curve landed. Find the pay." });
  }
  if (d.landed) {
    d.lateralFt += ds;
    if (inPay !== d.inPay) d.events.push({ kind: inPay ? "pay-in" : "pay-out", text: inPay ? "Back in the pay" : d.tvd < top ? "Out the top of the pay" : "Out the bottom of the pay" });
    if (Math.abs(d.off) <= CORRIDOR_FT) {
      if (inPay) {
        const mid = (top + base) / 2, half = (base - top) / 2;
        const core = Math.abs(d.tvd - mid) <= half * 0.6;
        d.payFt += ds;
        d.effFt += ds * (0.55 + 0.45 * payQuality(g, x, y)) * (core ? 1 : 0.78);
      } else if (d.tvd > top - 6 && d.tvd < base + 6) {
        d.effFt += ds * 0.08;
      }
    }
    const lg = d.logged[d.logged.length - 1];
    if ((!lg || Math.hypot(lg.x - x, lg.y - y) > 160) && Math.abs(d.tvd - top) < 60) d.logged.push({ x, y, top });
  }
  d.inPay = inPay;

  const lp = d.path[d.path.length - 1]!;
  if (d.md - lp.md >= 12) d.path.push({ md: d.md, h: d.h, tvd: d.tvd, off: d.off, top, base });

  if (d.landed && d.h >= PLAN_RADIUS + d.plan.reach) {
    const atLine = d.plan.reach < MAX_LATERAL_FT;
    d.events.push({ kind: "setback", text: atLine ? "At the lease-line setback. TD." : "Four thousand feet out: as far as the string will push. TD." });
    callTD(d, atLine ? "Reached the 330 ft setback from the lease line." : "Reached the furthest the drill string will push (4,000 ft of lateral).");
  }
  void k;
}

/** Bit position in lease coordinates (ft). */
export function bitXY(d: Drill): [number, number] {
  return planXY(d.plan, d.h, d.off);
}

/** Prognosed pay top and base at a horizontal distance along the plan. */
export function prognosisAt(seed: string, k: Knowledge, plan: Plan, h: number): [number, number] {
  const g = ground(seed);
  const [x, y] = planXY(plan, h, 0);
  const t = prognosedTop(g, k, x, y);
  return [t, t + prognosedThickness(g, k, x, y)];
}
