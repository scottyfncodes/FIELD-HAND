/**
 * A competent driller, for tests and browser checks: holds each rock's sweet spot, sets the mud
 * ahead of the next formation, follows the plan through the curve and steers on the prognosis and
 * the logged pay in the lateral. It sees only what the player sees.
 */
import { FORMATIONS, PAY } from "./geology";
import { PLAN_RADIUS, callTD, prognosisAt, tripForBit, type Drill } from "./drill";
import type { Knowledge } from "./geology";

export function autoDrive(d: Drill, k: Knowledge, opts: { tdAt?: number } = {}): void {
  if (d.status !== "drilling") return;
  const f = FORMATIONS[d.formation]!;
  const next = FORMATIONS[Math.min(PAY, d.formation + 1)]!;
  d.wob = f.wob;
  d.rpm = f.rpm;
  const near = next.top - d.tvd < 500 && d.formation < PAY;
  const want = near ? next.pore + 0.2 : f.pore + 0.2;
  d.mwTarget = Math.round(Math.min(want, f.frac - 0.05) * 10) / 10;
  if (d.mw < f.pore + 0.05) d.mwTarget = Math.round((f.pore + 0.25) * 10) / 10;
  if (d.cuttings > 0.75) d.wob = 0;
  let wantInc = 0;
  if (d.md > d.plan.kop) wantInc = Math.min(90, ((d.md - d.plan.kop) / PLAN_RADIUS) * (180 / Math.PI));
  if (d.landed) {
    const [t, b] = prognosisAt(d.seed, k, d.plan, d.h + 150);
    const tgt = (t + b) / 2;
    const last = d.path[d.path.length - 1]!;
    const mid = (last.top + last.base) / 2;
    const aim = Math.abs(mid - tgt) < 40 ? mid : tgt;
    wantInc = 90 - (Math.atan2(aim - d.tvd, 250) * 180) / Math.PI;
  }
  const err = wantInc - d.inc;
  const offAzi = Math.abs(d.azi) > 3;
  d.slide = Math.abs(err) > 1.2 || offAzi;
  d.toolface = offAzi && Math.abs(err) < 1.2 ? (d.azi > 0 ? 270 : 90) : err > 0 ? 0 : 180;
  if (d.wear > 0.97) tripForBit(d);
  if (d.landed && opts.tdAt !== undefined && d.lateralFt >= opts.tdAt) callTD(d, "TD called.");
}
