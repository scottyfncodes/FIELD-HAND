/**
 * Whole campaigns, headless: a company, a pair of hands and a way of making decisions, run through
 * the same company rules the game uses (src/sim/company.ts) until the lease is drilled up, the bank
 * forecloses, or the owner quits.
 */
import { ground } from "../../src/sim/geology";
import { callTD, makePlan, startDrill, step, type Drill } from "../../src/sim/drill";
import { COSTS, cash, post, pv10 } from "../../src/sim/economy";
import {
  DISCOVERY_MIN_LATERAL, advance, afe, bankRoom, bestAzimuth, canComplete, canFund, caseWell, chargeDrilling, creditLine,
  finishWell, freePads, newCompany, onDiscovery, price, producing, salePrice, sellWell, spud, standing, summarize, wellIp,
  type Company, type Summary, type WellRecord,
} from "../../src/sim/company";
import { drive, type Hands } from "./hands";

export interface Policy {
  name: string;
  /** Shoot seismic once the discovery well is on line. */
  seismic: boolean;
  /** Complete a well when the bank allows and PV10 at least covers this fraction of the completion cost. */
  completeAt: number;
  /** Sell a well to cure a deficiency (otherwise ride it out). */
  sell: boolean;
  /** Give up when the next well is more than this many months of cash flow away. */
  patience: number;
}

export const POLICIES: Record<string, Policy> = {
  disciplined: { name: "disciplined", seismic: true, completeAt: 1.2, sell: true, patience: 36 },
  ordinary: { name: "ordinary", seismic: false, completeAt: 1.0, sell: true, patience: 48 },
  naive: { name: "naive", seismic: false, completeAt: 0.3, sell: false, patience: 60 },
  reckless: { name: "reckless", seismic: false, completeAt: 0, sell: false, patience: 60 },
  /** Never sells, never quits: rides the company until the bank takes it or the lease is drilled. */
  stubborn: { name: "stubborn", seismic: false, completeAt: 0, sell: false, patience: Infinity },
};

export interface WellLog {
  name: string;
  days: number;
  lateral: number;
  payPct: number;
  ip: number;
  cost: number;
  gross: number;
  completed: boolean;
  bankCalled: boolean;
  cashAfter: number;
  creditAfter: number;
}

export interface CampaignResult {
  seed: string;
  hands: string;
  policy: string;
  end: "drilled-up" | "broke" | "stranded" | "quit" | "timeout";
  reason: string;
  wells: WellLog[];
  summary: Summary;
  /** The company's position two months after the discovery well came on line. */
  afterDiscovery: { cash: number; credit: number; ip: number; production: number } | null;
}

const DT = 0.05;

function drillWell(c: Company, hands: Hands, pol: Policy): WellLog {
  const g = ground(c.seed);
  const disc = onDiscovery(c);
  const pad = disc ? c.prospect.pad : pickPad(c, pol);
  const plan = makePlan(g, c.k, pad, bestAzimuth(c, pad));
  const op = spud(c, plan);
  advance(c, 96);
  const d: Drill = startDrill(c.seed, plan);
  let acc = 0;
  const atTD = () => d.status === "td";
  for (let i = 0; i < 60000 && !atTD(); i++) {
    drive(hands, d, c.k, disc ? DISCOVERY_MIN_LATERAL : 0);
    step(d, c.k, DT);
    d.events.length = 0;
    acc += DT;
    if (acc >= 1 || atTD()) {
      advance(c, acc);
      acc = 0;
      chargeDrilling(c, op, d);
      if (bankRoom(c, op) < 0 && !atTD()) {
        op.calledByBank = true;
        callTD(d, "The bank called the note.");
      }
    }
    // Safety net for a hopeless driller: the game has no such limit, but a campaign must end.
    if (d.hours > 24 * 40) callTD(d, "Out of time.");
  }
  chargeDrilling(c, op, d);
  caseWell(c, op, d);
  const ip = wellIp(op, d);
  const value = pv10(ip, price(c));
  const complete = ip >= 25 && canComplete(c, op, d) && value >= COSTS.completion * pol.completeAt;
  const w = finishWell(c, op, d, complete);
  if (complete) advance(c, 24 * 61);
  return {
    name: w.name, days: w.days, lateral: w.lateralFt, payPct: w.payFt / Math.max(1, w.lateralFt), ip, cost: w.cost, gross: w.grossCost,
    completed: complete, bankCalled: op.calledByBank, cashAfter: cash(c.book), creditAfter: creditLine(c),
  };
}

/** Disciplined operators pick the pad whose best line the map rates richest; others go in order. */
function pickPad(c: Company, pol: Policy) {
  const pads = freePads(c);
  if (!pol.seismic) return pads[0]!;
  const g = ground(c.seed);
  let best = pads[0]!, bv = -1;
  for (const p of pads) {
    const plan = makePlan(g, c.k, p, bestAzimuth(c, p));
    const v = plan.reach;
    if (v > bv) {
      bv = v;
      best = p;
    }
  }
  return best;
}

export function runCampaign(seed: string, hands: Hands, pol: Policy, maxYears = 8): CampaignResult {
  const c = newCompany(seed);
  const wells: WellLog[] = [];
  let afterDiscovery: CampaignResult["afterDiscovery"] = null;
  let end: CampaignResult["end"] = "timeout", reason = "";
  for (let guard = 0; guard < 200 && c.hours < maxYears * 8760; guard++) {
    const s = standing(c);
    if (s.kind === "drilled-up") { end = "drilled-up"; break; }
    if (s.kind === "broke") { end = "broke"; reason = s.reason; break; }
    if (s.kind === "stranded") {
      for (const w of producing(c)) sellWell(c, w);
      end = cash(c.book) < 0 ? "broke" : "stranded";
      reason = "Out of the drilling business: the wells can never pay for another.";
      break;
    }
    if (s.kind === "deficient") {
      if (pol.sell && producing(c).length > 1) {
        // Sell the smallest well that cures it, or else the biggest.
        const ws = [...producing(c)].sort((a, b) => salePrice(c, a) - salePrice(c, b));
        const owe = s.owe - s.line;
        const w: WellRecord = ws.find((x) => salePrice(c, x) * (1 - 0.5 / 0.7) >= owe) ?? ws[ws.length - 1]!;
        sellWell(c, w);
      } else advance(c, 24 * 91);
      continue;
    }
    if (s.kind === "thin") {
      if (s.months > pol.patience) { end = "quit"; reason = "Closed the company."; break; }
      advance(c, 24 * 91);
      continue;
    }
    if (pol.seismic && !c.k.seismic && !onDiscovery(c)) {
      post(c.book, c.hours, "seismic", "3D seismic survey", -COSTS.seismic);
      advance(c, 24 * 6);
      c.k.seismic = true;
    }
    const pad = onDiscovery(c) ? c.prospect.pad : pickPad(c, pol);
    const plan = makePlan(ground(seed), c.k, pad, bestAzimuth(c, pad));
    if (!canFund(c, afe(c, plan))) {
      advance(c, 24 * 91);
      continue;
    }
    const disc = onDiscovery(c);
    wells.push(drillWell(c, hands, pol));
    if (disc) {
      afterDiscovery = { cash: cash(c.book), credit: creditLine(c), ip: wells[0]!.ip, production: producing(c).reduce((t, w) => t + w.ip, 0) };
    }
  }
  return { seed, hands: hands.name, policy: pol.name, end, reason, wells, summary: summarize(c), afterDiscovery };
}

/** Leases where the posted price sags to the bust's lows (averaging under $14 for two years, against a $15.90 median). */
export const BUST_SEEDS = ["12b046a174788ba8", "2947dddd8b102a04", "48b0a37eaa78f65d", "87e24464e9aa7e93", "c20c53c323d49f3a", "410b12ada2d34454", "4a77be30ac4006ff", "cf54f339311d4d80"];

export const SEEDS = [
  "a1b2c3d4e5f60718", "0123456789abcdef", "deadbeefcafef00d", "1111222233334444", "9f8e7d6c5b4a3921", "aaaabbbbccccdddd",
  "5ca1ab1e0ddba11c", "f00dfacec0ffee00", "13572468abcdef01", "c0c0a1b2d3e4f5a6", "7e57ab1e5eed1234", "b16b00b5cafe0042",
];
