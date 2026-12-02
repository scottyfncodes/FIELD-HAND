/**
 * The company: its books, its wells, what it knows, and what the bank will do. Pure (no DOM), so
 * the game and the campaign simulations run the same rules.
 *
 * Money, 1988, the way an independent operator in the bust actually lived:
 *  - The bank lends against proved producing reserves (a borrowing base): half the PV10 of the
 *    wells on line at today's posted price. No production, no credit. A falling oil price or a
 *    declining well shrinks the line.
 *  - Drawn credit costs interest (prime plus, about 11.5% in 1988), charged as time passes.
 *  - The bank funds a new well only when cash and credit cover its dry-hole AFE (move-in, drilling
 *    to TD and the casing), estimated at the company's own pace. Mid-well, it calls the note when
 *    what is left would not cover the casing.
 *  - If the loan runs past the line, the company has ninety days to cure it (pump it down or sell a
 *    well) before the bank forecloses.
 *  - The first well is the discovery well, drilled under a not-to-exceed contract. That is the only
 *    protection the company ever gets.
 */
import {
  OFFSETS, PADS, prospect, prospectLine, prospectSegment, prognosedQuality, emptyKnowledge, ground, maxLateralReach,
  type Knowledge, type PadSite, type Prospect,
} from "./geology";
import { MAX_LATERAL_FT, PLAN_RADIUS, makePlan, totalCost, type Drill, type Plan } from "./drill";
import {
  COSTS, START_CASH, barrelsBetween, cash, categoryTotal, initialRate, monthOf, netback, oilPrice, openBook, post, pv10, rateAt, type Book,
} from "./economy";

export const INTEREST_APR = 0.115;
/** The bank's advance rate against the PV10 of producing wells. */
export const ADVANCE_RATE = 0.5;
/** Days the bank gives to bring a loan back inside the borrowing base. */
export const CURE_DAYS = 90;
/** In the bust, a buyer pays about 70 cents on the PV10 dollar for a producing well. */
export const SALE_FRACTION = 0.7;
/** The discovery well's contract: day work, not to exceed this for move-in, drilling and casing. */
export const DISCOVERY_NTE = 1_150_000;
/**
 * The 2D line shows the discovery's sweet spot is naturally fractured. Its completion includes an
 * acid job that breaks into those fractures, so the well tests at no less than this, however the
 * lateral was placed. The only production help the company ever gets.
 */
export const DISCOVERY_TEST_IP = 150;
/** The discovery program calls for at least this much lateral before TD. */
export const DISCOVERY_MIN_LATERAL = 2500;
export const CONTRACTOR = "Ector Drilling Co.";
/** Before a company has a track record, AFEs assume a steady crew: drilling cost and hours per foot of hole. */
const NOMINAL_PACE = { costPerFt: 68, hoursPerFt: 0.0175 };

export const WELL_NAMES = ["Caprock Draw 14 No. 1H", "Caprock Draw 14 No. 2H", "Caprock Draw 14 No. 3H", "Caprock Draw 14 No. 4H"];
export const wellName = (i: number) => WELL_NAMES[i] ?? `Caprock Draw 14 No. ${i + 1}H`;

export interface WellRecord {
  pad: string;
  name: string;
  azi: number;
  ip: number;
  onlineHour: number;
  status: "producing" | "plugged" | "sold";
  /** What the company paid for the well, completion or plugging included. */
  cost: number;
  /** What the well actually cost to drill, before any contract cap. */
  grossCost: number;
  md: number;
  days: number;
  lateralFt: number;
  payFt: number;
  trouble: number;
  bits: number;
  discovery: boolean;
  calledByBank: boolean;
  soldHour?: number;
  soldFor?: number;
}

export interface Company {
  seed: string;
  book: Book;
  hours: number;
  wells: WellRecord[];
  k: Knowledge;
  prospect: Prospect;
  /** When the bank's ninety days to cure a borrowing-base deficiency run out (game hours), if it has started counting. */
  cureBy: number | null;
  /** Wells the bank cut short. */
  bankCalls: number;
}

export function newCompany(seed: string): Company {
  const k = emptyKnowledge();
  k.controls.push(...prospectLine(seed));
  k.lines = [prospectSegment(seed)];
  return { seed, book: openBook(), hours: 0, wells: [], k, prospect: prospect(seed), cureBy: null, bankCalls: 0 };
}

export const price = (c: Company) => oilPrice(c.seed, monthOf(c.hours));
export const producing = (c: Company) => c.wells.filter((w) => w.status === "producing");
export const freePads = (c: Company): PadSite[] => PADS.filter((p) => !c.wells.some((w) => w.pad === p.id));
/** The next well is the discovery well until one has been drilled. */
export const onDiscovery = (c: Company) => c.wells.length === 0;

export function production(c: Company): number {
  return producing(c).reduce((s, w) => s + rateAt(w.ip, c.hours - w.onlineHour), 0);
}

/** The borrowing base: what the bank will lend against the wells on line (whole thousands). */
export function creditLine(c: Company): number {
  const p = price(c);
  const v = producing(c).reduce((s, w) => s + pv10(w.ip, p, c.hours - w.onlineHour), 0);
  return Math.floor((v * ADVANCE_RATE) / 1000) * 1000;
}

export const debt = (c: Company) => Math.max(0, -cash(c.book));
/** Cash plus undrawn credit. */
export const headroom = (c: Company) => cash(c.book) + creditLine(c);

/** Net oil revenue a month at today's rates and price, less this month's interest. */
export function monthlyCashFlow(c: Company): number {
  const nb = netback(price(c));
  const oil = producing(c).reduce((s, w) => s + rateAt(w.ip, c.hours - w.onlineHour) * 30.44 * nb, 0);
  return oil - (debt(c) * INTEREST_APR) / 12;
}

/**
 * Months until cash and credit cover `need`, at today's price, with the wells declining and the
 * loan accruing interest. Infinity when it never gets there inside ten years.
 */
export function monthsToAfford(c: Company, need: number, atPrice = price(c)): number {
  const p = atPrice, nb = netback(p);
  let money = cash(c.book);
  const ws = producing(c);
  for (let m = 0; m <= 120; m++) {
    const t = c.hours + m * 730;
    const line = Math.floor((ws.reduce((s, w) => s + pv10(w.ip, p, t - w.onlineHour), 0) * ADVANCE_RATE) / 1000) * 1000;
    if (money + line >= need) return m;
    for (const w of ws) money += barrelsBetween(w.ip, t - w.onlineHour, t + 730 - w.onlineHour) * nb;
    if (money < 0) money -= (-money * INTEREST_APR) / 12;
  }
  return Infinity;
}

/** Let time pass: the wells pump, the oil is sold, and the loan accrues interest. */
export function advance(c: Company, dh: number): void {
  while (dh > 1e-9) {
    const step = Math.min(dh, 24);
    const h0 = c.hours, h1 = h0 + step;
    const nb = netback(oilPrice(c.seed, monthOf(h0)));
    let income = 0;
    for (const w of producing(c)) income += barrelsBetween(w.ip, h0 - w.onlineHour, h1 - w.onlineHour) * nb;
    if (income) post(c.book, h0, "oil sales", "Oil sales", income);
    const owed = debt(c);
    if (owed > 0) post(c.book, h0, "interest", "Interest on the loan", (-owed * INTEREST_APR * step) / 8760);
    c.hours = h1;
    dh -= step;
  }
}

// ── Estimates

export const plannedMd = (plan: Plan) => plan.kop + PLAN_RADIUS * (Math.PI / 2) + plan.reach;

/** The company's drilling pace from its last two wells (cost and hours per foot), or a steady crew's before it has any. */
export function pace(c: Company): { costPerFt: number; hoursPerFt: number; basis: "nominal" | "track record" } {
  const recent = c.wells.filter((w) => w.md > 500).slice(-2);
  if (recent.length === 0) return { ...NOMINAL_PACE, basis: "nominal" };
  const md = recent.reduce((s, w) => s + w.md, 0);
  const drilling = recent.reduce((s, w) => s + w.grossCost - COSTS.moveIn - COSTS.casing, 0);
  const hours = recent.reduce((s, w) => s + w.days * 24, 0);
  // The engineer weighs the record two to one against a steady crew, and a well that never got
  // out of the curve does not make the next one cost five times as much.
  const blend = (mine: number, nominal: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, (2 * mine + nominal) / 3));
  return {
    costPerFt: blend(drilling / md, NOMINAL_PACE.costPerFt, 38, 130),
    hoursPerFt: blend(hours / md, NOMINAL_PACE.hoursPerFt, 0.009, 0.035),
    basis: "track record",
  };
}

export interface Afe {
  moveIn: number;
  drilling: number;
  casing: number;
  /** Move-in, drilling and casing: what the well costs whether or not it finds oil. */
  dryHole: number;
  completion: number;
  total: number;
  days: number;
  /** For the discovery well: the most the company can pay to casing point. */
  cap?: number;
  basis: "nominal" | "track record" | "contract";
}

export function afe(c: Company, plan: Plan): Afe {
  const p = pace(c);
  const md = plannedMd(plan);
  const drilling = Math.round((md * p.costPerFt) / 1000) * 1000;
  const dryHole = COSTS.moveIn + drilling + COSTS.casing;
  const disc = onDiscovery(c);
  const out: Afe = {
    moveIn: COSTS.moveIn, drilling, casing: COSTS.casing, dryHole: disc ? Math.min(dryHole, DISCOVERY_NTE) : dryHole,
    completion: COSTS.completion, total: 0, days: (md * p.hoursPerFt) / 24, basis: disc ? "contract" : p.basis,
  };
  if (disc) out.cap = DISCOVERY_NTE;
  out.total = out.dryHole + out.completion;
  return out;
}

/** The bank funds a well when cash and credit cover its dry-hole AFE. */
export const canFund = (c: Company, a: Afe) => headroom(c) >= a.dryHole;

/** The planner's opening suggestion: the longest, richest line the company can see from a pad. */
export function bestAzimuth(c: Company, pad: PadSite): number {
  if (onDiscovery(c) && pad.id === c.prospect.pad.id) return c.prospect.azi;
  const g = ground(c.seed);
  let best = -1, azi = 90;
  for (let a = 0; a < 360; a += 15) {
    const reach = Math.min(MAX_LATERAL_FT, maxLateralReach(pad.x, pad.y, a) - PLAN_RADIUS);
    if (reach < 1500) continue;
    let s = 0;
    for (let h = PLAN_RADIUS; h < PLAN_RADIUS + reach; h += 250) {
      const r = (a * Math.PI) / 180;
      s += prognosedQuality(g, c.k, pad.x + Math.sin(r) * h, pad.y + Math.cos(r) * h);
    }
    if (s > best) {
      best = s;
      azi = a;
    }
  }
  return azi;
}

/** The cheapest full well the company could drill on a pad still open: the bar for "can we drill again". */
export function nextWellNeed(c: Company): number {
  const g = ground(c.seed);
  let need = Infinity;
  for (const pad of freePads(c)) need = Math.min(need, afe(c, makePlan(g, c.k, pad, bestAzimuth(c, pad))).dryHole);
  return need;
}

// ── A well, from spud to decision

export interface Operation {
  plan: Plan;
  name: string;
  discovery: boolean;
  /** Drilling cost posted to the books so far (after any contract cap). */
  charged: number;
  calledByBank: boolean;
}

export function spud(c: Company, plan: Plan): Operation {
  post(c.book, c.hours, "move-in", `${plan.pad.label}: road, pad and rig move`, -COSTS.moveIn);
  return { plan, name: wellName(c.wells.length), discovery: onDiscovery(c), charged: 0, calledByBank: false };
}

/** The most the company pays for drilling on this well (the contract cap leaves room for move-in and casing). */
const drillingCap = (op: Operation) => (op.discovery ? DISCOVERY_NTE - COSTS.moveIn - COSTS.casing : Infinity);

/** Post the drilling cost run up since the last call. */
export function chargeDrilling(c: Company, op: Operation, d: Drill): void {
  const owed = Math.min(totalCost(d), drillingCap(op));
  if (owed !== op.charged) post(c.book, c.hours, "drilling", `${op.name}: drilling`, -(owed - op.charged));
  op.charged = owed;
}

/** Whether the contractor is carrying the overrun now (discovery well only). */
export const overCap = (op: Operation, d: Drill) => op.discovery && totalCost(d) > drillingCap(op);

/** What is left before the bank calls the note mid-well: it keeps the casing covered. Infinite on the discovery well. */
export function bankRoom(c: Company, op: Operation): number {
  if (op.discovery) return Infinity;
  return headroom(c) - COSTS.casing;
}

/** At TD: run and cement the casing, and keep what the hole logged. */
export function caseWell(c: Company, op: Operation, d: Drill): void {
  post(c.book, c.hours, "casing", `${op.name}: casing and cement`, -COSTS.casing);
  for (const l of d.logged) c.k.controls.push({ x: l.x, y: l.y, top: l.top });
}

/** What the company has paid for the well to casing point. */
export const wellCostSoFar = (op: Operation) => COSTS.moveIn + op.charged + COSTS.casing;

/** The initial rate the well's lateral earns. */
export const drilledIp = (d: Drill) => initialRate(d.effFt);
/** The initial rate the well will test at: what it earned, or the discovery's acid-job floor. */
export const wellIp = (op: Operation, d: Drill) => (op.discovery ? Math.max(DISCOVERY_TEST_IP, drilledIp(d)) : drilledIp(d));
/** What a lateral this long would make if all of it were in the heart of the pay, here: the yardstick for the discovery's lesson. */
export const potentialIp = (d: Drill) => initialRate(d.lateralFt * 0.95);

/** The bank lends against a new well's own reserves to complete it, on top of the existing line. */
export function canComplete(c: Company, op: Operation, d: Drill): boolean {
  if (op.discovery) return true;
  const extra = pv10(wellIp(op, d), price(c)) * ADVANCE_RATE;
  return cash(c.book) - COSTS.completion >= -(creditLine(c) + extra);
}

export function finishWell(c: Company, op: Operation, d: Drill, complete: boolean): WellRecord {
  const ip = complete ? wellIp(op, d) : 0;
  post(c.book, c.hours, complete ? "completion" : "abandonment", `${op.name}: ${complete ? "completion" : "plug and abandon"}`, -(complete ? COSTS.completion : COSTS.plugAndAbandon));
  advance(c, 24 * (complete ? 10 : 3));
  const w: WellRecord = {
    pad: op.plan.pad.id, name: op.name, azi: op.plan.azi, ip, onlineHour: c.hours, status: complete ? "producing" : "plugged",
    cost: wellCostSoFar(op) + (complete ? COSTS.completion : COSTS.plugAndAbandon),
    grossCost: COSTS.moveIn + totalCost(d) + COSTS.casing,
    md: d.md, days: d.hours / 24, lateralFt: d.lateralFt, payFt: d.payFt, trouble: d.costs.trouble, bits: d.bits,
    discovery: op.discovery, calledByBank: op.calledByBank,
  };
  c.wells.push(w);
  if (op.calledByBank) c.bankCalls++;
  return w;
}

/** What the company would have after selling every well and paying off the bank. */
export const sellOutValue = (c: Company) => cash(c.book) + producing(c).reduce((t, w) => t + salePrice(c, w), 0);

/** Sell a producing well to a buyer at seventy cents on the PV10 dollar. */
export function salePrice(c: Company, w: WellRecord): number {
  return Math.round((pv10(w.ip, price(c), c.hours - w.onlineHour) * SALE_FRACTION) / 1000) * 1000;
}

export function sellWell(c: Company, w: WellRecord): number {
  const v = salePrice(c, w);
  post(c.book, c.hours, "well sale", `${w.name}: sold`, v);
  w.status = "sold";
  w.soldHour = c.hours;
  w.soldFor = v;
  return v;
}

// ── Where the company stands

export type Standing =
  | { kind: "ok" }
  | { kind: "drilled-up" }
  | { kind: "thin"; need: number; have: number; monthly: number; months: number }
  | { kind: "deficient"; owe: number; line: number; cureBy: number; monthly: number }
  /** Can never fund another well, even at the bust's long-run price: the company is out of the drilling business. */
  | { kind: "stranded"; need: number; have: number }
  | { kind: "broke"; reason: string };

/** The bust's long-run posted price: the fair yardstick for "never", so a passing dip doesn't strand a company. */
export const LONG_RUN_PRICE = 16;

/** Check the company against the bank's rules. Starts (or clears) the cure clock as a side effect. */
export function standing(c: Company): Standing {
  const line = creditLine(c);
  const owe = debt(c);
  const pumping = producing(c).length > 0;
  const monthly = monthlyCashFlow(c);
  if (owe > line + 1) {
    if (!pumping) return { kind: "broke", reason: "The loan is past what the bank will lend, and nothing is pumping to pay it down." };
    if (c.cureBy === null) c.cureBy = c.hours + CURE_DAYS * 24;
    // (A hair of tolerance: a fast-forward that lands on the deadline must not fall a float short of it.)
    if (c.hours >= c.cureBy - 1e-6) return { kind: "broke", reason: "Ninety days passed and the loan was still past the borrowing base. The bank foreclosed." };
    return { kind: "deficient", owe, line, cureBy: c.cureBy, monthly };
  }
  c.cureBy = null;
  if (freePads(c).length === 0) return { kind: "drilled-up" };
  const need = nextWellNeed(c), have = headroom(c);
  if (have < need) {
    // Nothing pumping and not enough to drill: finished. Bankrupt only if it owes the bank.
    if (!pumping) return debt(c) > 0
      ? { kind: "broke", reason: `There is ${fmtK(have)} to drill with, the next well needs about ${fmtK(need)}, and nothing is pumping.` }
      : { kind: "stranded", need, have };
    const months = monthsToAfford(c, need);
    if (months === Infinity && monthsToAfford(c, need, Math.max(price(c), LONG_RUN_PRICE)) === Infinity) return { kind: "stranded", need, have };
    return { kind: "thin", need, have, monthly, months };
  }
  return { kind: "ok" };
}

const fmtK = (n: number) => `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n) / 1000).toLocaleString("en-US")}k`;

// ── The campaign in numbers

export interface Summary {
  months: number;
  wells: number;
  producing: number;
  good: number;
  marginal: number;
  plugged: number;
  sold: number;
  barrels: number;
  revenue: number;
  spent: number;
  interest: number;
  sales: number;
  cash: number;
  debt: number;
  value: number;
  start: number;
  footage: number;
  lateral: number;
  pay: number;
  days: number;
  trouble: number;
  best: WellRecord | null;
  factors: string[];
}

/** Barrels a well made up to now (or until it was sold). */
export function wellBarrels(c: Company, w: WellRecord): number {
  if (w.ip <= 0) return 0;
  const end = (w.status === "sold" ? w.soldHour! : c.hours) - w.onlineHour;
  return barrelsBetween(w.ip, 0, Math.max(0, end));
}

/** The company's worth: cash plus the PV10 of its producing wells at today's price. */
export function companyValue(c: Company): number {
  const p = price(c);
  return cash(c.book) + producing(c).reduce((s, w) => s + pv10(w.ip, p, c.hours - w.onlineHour), 0);
}

export function summarize(c: Company): Summary {
  const b = c.book;
  const ws = c.wells;
  const spentCats = ["drilling", "move-in", "seismic", "completion", "casing", "abandonment", "interest"] as const;
  const spent = -spentCats.reduce((s, k) => s + categoryTotal(b, k), 0);
  const best = ws.filter((w) => w.ip > 0).sort((a, z) => wellBarrels(c, z) - wellBarrels(c, a))[0] ?? null;
  const s: Summary = {
    months: c.hours / (24 * 30.44),
    wells: ws.length,
    producing: ws.filter((w) => w.status === "producing").length,
    good: ws.filter((w) => w.ip >= 120).length,
    marginal: ws.filter((w) => w.ip > 0 && w.ip < 120).length,
    plugged: ws.filter((w) => w.status === "plugged").length,
    sold: ws.filter((w) => w.status === "sold").length,
    barrels: ws.reduce((t, w) => t + wellBarrels(c, w), 0),
    revenue: categoryTotal(b, "oil sales"),
    spent,
    interest: -categoryTotal(b, "interest"),
    sales: categoryTotal(b, "well sale"),
    cash: cash(b),
    debt: debt(c),
    value: companyValue(c),
    start: START_CASH,
    footage: ws.reduce((t, w) => t + w.md, 0),
    lateral: ws.reduce((t, w) => t + w.lateralFt, 0),
    pay: ws.reduce((t, w) => t + w.payFt, 0),
    days: ws.reduce((t, w) => t + w.days, 0),
    trouble: ws.reduce((t, w) => t + w.trouble, 0),
    best,
    factors: [],
  };
  s.factors = factors(c, s);
  return s;
}

/** What hurt the company most, in its own numbers, the costliest first. */
function factors(c: Company, s: Summary): string[] {
  const out: [number, string][] = [];
  const own = c.wells.filter((w) => !w.discovery);
  const money = (n: number) => `$${Math.round(n / 1000).toLocaleString("en-US")}k`;
  if (own.length) {
    const days = own.reduce((t, w) => t + w.days, 0) / own.length;
    // Against a steady crew's eight days a well, at the spread rate.
    const extra = own.reduce((t, w) => t + Math.max(0, w.days - 8), 0) * 24 * COSTS.spreadPerHour;
    if (extra > 150_000) out.push([extra, `Slow drilling: ${days.toFixed(1)} days a well on average. The rig time past a steady crew's pace cost about ${money(extra)}.`]);
    const lat = own.reduce((t, w) => t + w.lateralFt, 0), pay = own.reduce((t, w) => t + w.payFt, 0);
    if (lat > 0 && pay / lat < 0.6) out.push([(1 - pay / lat) * 600_000 * own.length, `Low reservoir contact: ${Math.round((100 * pay) / lat)}% of the lateral in the pay. Rock out of the pay makes next to no oil.`]);
    const dry = own.filter((w) => w.status === "plugged");
    if (dry.length) out.push([dry.reduce((t, w) => t + w.cost, 0), `${dry.length} well${dry.length > 1 ? "s" : ""} plugged: ${money(dry.reduce((t, w) => t + w.cost, 0))} in the ground with nothing to show.`]);
    const weak = own.filter((w) => w.ip > 0 && pv10(w.ip, price(c)) < w.cost);
    if (weak.length) out.push([weak.reduce((t, w) => t + w.cost - pv10(w.ip, price(c)), 0), `${weak.length} completed well${weak.length > 1 ? "s" : ""} worth less than ${weak.length > 1 ? "they" : "it"} cost.`]);
  }
  if (s.trouble > 100_000) out.push([s.trouble, `Trouble downhole (kicks, washouts, stuck pipe): ${money(s.trouble)}.`]);
  if (c.bankCalls) out.push([c.bankCalls * 400_000, `The bank cut ${c.bankCalls === 1 ? "a well" : `${c.bankCalls} wells`} short when the money ran past the line.`]);
  if (s.interest > 60_000) out.push([s.interest, `Interest on the loan: ${money(s.interest)}.`]);
  const p0 = oilPrice(c.seed, 0), p1 = price(c);
  if (p1 < p0 - 1.5) out.push([(p0 - p1) * 40_000, `The oil price fell from $${p0.toFixed(2)} to $${p1.toFixed(2)}.`]);
  return out.sort((a, z) => z[0] - a[0]).slice(0, 3).map(([, t]) => t);
}

/** The offset nearest a point: the company's best-known neighbour. */
export function nearestOffset(x: number, y: number) {
  return [...OFFSETS].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
}
