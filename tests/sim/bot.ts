/** Scripted drillers for tests and tuning: the shared careful autodriller, or a sloppy one. */
import { FORMATIONS, PADS, emptyKnowledge, ground, type Knowledge } from "../../src/sim/geology";
import { callTD, makePlan, phaseOf, startDrill, step, timeScale, tripForBit, type Drill } from "../../src/sim/drill";
import { autoDrive } from "../../src/sim/autodriller";

export interface BotResult {
  d: Drill;
  hours: number;
  cost: number;
  real: Record<string, number>;
}

export function runBot(seed: string, style: "careful" | "sloppy", padIdx = 0, azi = 90, k: Knowledge = emptyKnowledge()): BotResult {
  const g = ground(seed);
  const plan = makePlan(g, k, PADS[padIdx]!, azi);
  const d = startDrill(seed, plan);
  const real: Record<string, number> = { vertical: 0, curve: 0, lateral: 0, busy: 0 };
  for (let i = 0; i < 40000 && d.status !== "td"; i++) {
    if (style === "careful") autoDrive(d, k);
    else {
      // Pedal to the metal, never touches the mud, slides the whole curve.
      d.wob = 0.95;
      d.rpm = 0.95;
      d.slide = d.md > plan.kop && d.inc < 88;
      d.toolface = 0;
      if (d.wear >= 1) tripForBit(d);
      if (d.lateralFt > 1500 || d.hours > 400) callTD(d, "bot");
      void FORMATIONS;
    }
    real[d.status === "drilling" ? phaseOf(d) : "busy"]! += 0.05 / timeScale(d);
    step(d, k, 0.05);
    d.events.length = 0;
  }
  return { d, hours: d.hours, cost: d.costs.spread + d.costs.bits + d.costs.mud + d.costs.trouble, real };
}
