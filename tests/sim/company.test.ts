import { describe, expect, test } from "vitest";
import { PADS, faultSide, ground, payThickness, payQuality, prospect, prospectPoint } from "../../src/sim/geology";
import { makePlan, startDrill, totalCost } from "../../src/sim/drill";
import { COSTS, START_CASH, cash, post, pv10 } from "../../src/sim/economy";
import {
  ADVANCE_RATE, CURE_DAYS, DISCOVERY_NTE, DISCOVERY_TEST_IP, advance, afe, bankRoom, canFund, chargeDrilling, creditLine, finishWell,
  monthsToAfford, newCompany, price, sellWell, spud, standing, summarize, wellIp, caseWell, type Company,
} from "../../src/sim/company";
import { HANDS } from "./hands";
import { BUST_SEEDS, POLICIES, SEEDS, runCampaign, type CampaignResult } from "./campaign";

const SEED = "a1b2c3d4e5f60718";

/** A company with one producing well, as if the discovery had come in. */
function withWell(seed = SEED, ip = 300): Company {
  const c = newCompany(seed);
  c.wells.push({
    pad: "A", name: "Test No. 1H", azi: 90, ip, onlineHour: 0, status: "producing", cost: 1.4e6, grossCost: 1.1e6, md: 13000, days: 8,
    lateralFt: 4000, payFt: 3600, trouble: 0, bits: 2, discovery: true, calledByBank: false,
  });
  return c;
}

describe("the discovery prospect", () => {
  test("is the seed's, faces into the lease, and has room for a full lateral", () => {
    for (const seed of SEEDS) {
      const p = prospect(seed);
      expect(prospect(seed)).toEqual(p);
      expect(PADS).toContain(p.pad);
      const [x, y] = prospectPoint(p, 4600);
      expect(Math.abs(x)).toBeLessThan(3670);
      expect(Math.abs(y)).toBeLessThan(3670);
    }
  });

  test("the main sweet spot lies along it and the fault keeps clear of it", () => {
    for (const seed of SEEDS) {
      const g = ground(seed), p = prospect(seed);
      let q = 0, n = 0;
      for (let s = 800; s <= 4400; s += 200) {
        const [x, y] = prospectPoint(p, s);
        expect(Math.abs(faultSide(g, x, y))).toBeGreaterThan(400);
        q += payQuality(g, x, y);
        n++;
      }
      expect(q / n).toBeGreaterThan(0.55);
      const [mx, my] = prospectPoint(p, 2500);
      expect(payThickness(g, mx, my)).toBeGreaterThan(36);
    }
  });

  test("the lease comes with the 2D line: the prognosis along it is good to a few feet", () => {
    const c = newCompany(SEED);
    expect(c.k.controls.length).toBeGreaterThan(10);
  });
});

describe("the bank", () => {
  test("lends nothing against no production, and half the PV10 of what pumps", () => {
    expect(creditLine(newCompany(SEED))).toBe(0);
    const c = withWell();
    const v = pv10(300, price(c));
    expect(creditLine(c)).toBeLessThanOrEqual(v * ADVANCE_RATE);
    expect(creditLine(c)).toBeGreaterThan(v * ADVANCE_RATE - 1000);
  });

  test("charges interest on what is owed, not on cash in hand", () => {
    const a = newCompany(SEED);
    advance(a, 24 * 30);
    expect(cash(a.book)).toBe(START_CASH);
    const b = newCompany(SEED);
    post(b.book, 0, "drilling", "x", -(START_CASH + 1_000_000));
    advance(b, 8760);
    expect(cash(b.book)).toBeLessThan(-1_100_000);
    expect(cash(b.book)).toBeGreaterThan(-1_130_000);
  });

  test("funds a well only when cash and credit cover its dry-hole AFE", () => {
    const c = withWell();
    const plan = makePlan(ground(SEED), c.k, PADS[1]!, 90);
    const a = afe(c, plan);
    expect(a.dryHole).toBe(a.moveIn + a.drilling + a.casing);
    expect(canFund(c, a)).toBe(true);
    post(c.book, 0, "drilling", "x", -(cash(c.book) + creditLine(c) - a.dryHole + 1));
    expect(canFund(c, a)).toBe(false);
  });

  test("calls the note mid-well when the drilling runs past what is left, less the casing", () => {
    const c = withWell();
    const op = spud(c, makePlan(ground(SEED), c.k, PADS[1]!, 90));
    const d = startDrill(SEED, op.plan);
    chargeDrilling(c, op, d);
    expect(bankRoom(c, op)).toBeGreaterThan(0);
    d.costs.spread = bankRoom(c, op) + op.charged + 1000 - (totalCost(d) - d.costs.spread);
    chargeDrilling(c, op, d);
    expect(bankRoom(c, op)).toBeLessThan(0);
    expect(bankRoom(c, op)).toBeGreaterThan(-1500);
  });

  test("a loan past the line starts a ninety-day clock; uncured, the bank forecloses", () => {
    const c = withWell(SEED, 60);
    post(c.book, 0, "drilling", "x", -(cash(c.book) + creditLine(c) + 400_000));
    const s = standing(c);
    expect(s.kind).toBe("deficient");
    advance(c, CURE_DAYS * 24 + 1);
    expect(standing(c).kind).toBe("broke");
  });

  test("nothing pumping and not enough to drill: bankrupt if it owes the bank, out of business if not", () => {
    const dry = (owe: boolean) => {
      const c = withWell();
      c.wells[0]!.status = "plugged";
      c.wells[0]!.ip = 0;
      post(c.book, 0, "drilling", "x", -(cash(c.book) + (owe ? 50_000 : -300_000)));
      return standing(c).kind;
    };
    expect(dry(true)).toBe("broke");
    expect(dry(false)).toBe("stranded");
  });

  test("selling a well brings in seventy cents on the PV10 dollar", () => {
    const c = withWell();
    const v = pv10(300, price(c));
    const before = cash(c.book);
    const got = sellWell(c, c.wells[0]!);
    expect(got).toBeCloseTo(v * 0.7, -4);
    expect(cash(c.book)).toBeCloseTo(before + got, 2);
    expect(c.wells[0]!.status).toBe("sold");
    expect(creditLine(c)).toBe(0);
  });

  test("the thin-account projection counts the decline: weak wells never get there", () => {
    const c = withWell(SEED, 40);
    post(c.book, 0, "drilling", "x", -cash(c.book));
    expect(monthsToAfford(c, 1_300_000)).toBe(Infinity);
    const r = withWell(SEED, 450);
    post(r.book, 0, "drilling", "x", -cash(r.book) - creditLine(r) + 1_000_000);
    expect(monthsToAfford(r, 1_300_000)).toBeLessThan(18);
  });
});

describe("the discovery well's protections", () => {
  test("the contract caps what the company pays to casing point, and only on the discovery well", () => {
    const c = newCompany(SEED);
    const op = spud(c, makePlan(ground(SEED), c.k, c.prospect.pad, c.prospect.azi));
    const d = startDrill(SEED, op.plan);
    d.costs.spread = 3_000_000;
    chargeDrilling(c, op, d);
    caseWell(c, op, d);
    expect(START_CASH - cash(c.book)).toBe(DISCOVERY_NTE);
    expect(totalCost(d)).toBeGreaterThan(DISCOVERY_NTE);
    expect(bankRoom(c, op)).toBe(Infinity);
    const w = finishWell(c, op, d, true);
    expect(w.cost).toBe(DISCOVERY_NTE + COSTS.completion);
    expect(w.grossCost).toBeGreaterThan(3_000_000);
    // The next well is the company's own.
    const op2 = spud(c, makePlan(ground(SEED), c.k, PADS.find((p) => p.id !== w.pad)!, 90));
    expect(op2.discovery).toBe(false);
    expect(bankRoom(c, op2)).toBeLessThan(Infinity);
  });

  test("the discovery tests commercial however the lateral went; later wells get no such help", () => {
    const c = newCompany(SEED);
    const op = spud(c, makePlan(ground(SEED), c.k, c.prospect.pad, c.prospect.azi));
    const d = startDrill(SEED, op.plan);
    expect(wellIp(op, d)).toBe(DISCOVERY_TEST_IP);
    expect(wellIp({ ...op, discovery: false }, d)).toBe(0);
  });
});

describe("the books", () => {
  test("running charges fold even while they take turns", () => {
    const c = withWell();
    const n = c.book.entries.length;
    for (let i = 0; i < 200; i++) {
      post(c.book, i, "drilling", "Well: drilling", -100);
      advance(c, 1);
    }
    expect(c.book.entries.length).toBeLessThan(n + 5);
  });

  test("the summary reports only what happened", () => {
    const s = summarize(newCompany(SEED));
    expect(s.wells).toBe(0);
    expect(s.revenue).toBe(0);
    expect(s.best).toBeNull();
    expect(s.factors).toEqual([]);
  });
});

// ── Whole campaigns, five kinds of player

const run = (h: keyof typeof HANDS, p: keyof typeof POLICIES, seeds: string[]) => seeds.map((s) => runCampaign(s, HANDS[h]!, POLICIES[p]!));
const avgValue = (rs: CampaignResult[]) => rs.reduce((t, r) => t + r.summary.value, 0) / rs.length;
const SIX = SEEDS.slice(0, 6);

describe("campaigns", () => {
  const skilled = run("skilled", "disciplined", SIX);
  const competent = run("competent", "ordinary", SIX);
  const novice = run("novice", "naive", SIX);
  const reckless = run("reckless", "reckless", SIX);
  const unlucky = run("unlucky", "ordinary", BUST_SEEDS.slice(0, 4));
  const all = [...skilled, ...competent, ...novice, ...reckless, ...unlucky];

  test("the discovery well always comes in commercial and leaves the company on its feet", () => {
    for (const r of all) {
      const a = r.afterDiscovery!;
      expect(a.ip).toBeGreaterThanOrEqual(DISCOVERY_TEST_IP);
      expect(r.wells[0]!.completed).toBe(true);
      expect(a.credit).toBeGreaterThan(400_000);
      expect(a.cash).toBeGreaterThan(1_100_000);
    }
  });

  test("a novice can afford the next well, with room for an overrun", () => {
    for (const r of novice) {
      const a = r.afterDiscovery!;
      expect(a.cash + a.credit).toBeGreaterThan(1.3 * 1_250_000);
    }
  });

  test("skill pays: skilled beats competent beats novice beats reckless", () => {
    expect(avgValue(skilled)).toBeGreaterThan(avgValue(competent));
    expect(avgValue(competent)).toBeGreaterThan(avgValue(novice) * 2);
    expect(avgValue(novice)).toBeGreaterThan(avgValue(reckless));
    expect(skilled[0]!.afterDiscovery!.ip).toBeGreaterThan(novice[0]!.afterDiscovery!.ip * 1.5);
  });

  test("competent, disciplined play builds a company", () => {
    for (const r of [...competent, ...skilled]) {
      expect(r.end).toBe("drilled-up");
      expect(r.summary.value).toBeGreaterThan(r.summary.start * 1.5);
    }
  });

  test("bad luck hurts without ending the campaign", () => {
    for (const r of unlucky) {
      expect(r.end).toBe("drilled-up");
      expect(r.summary.trouble).toBeGreaterThan(400_000);
    }
    expect(avgValue(unlucky)).toBeLessThan(avgValue(competent));
  });

  test("reckless play loses the company's money", () => {
    for (const r of reckless) expect(r.summary.value).toBeLessThan(r.summary.start * 0.75);
    expect(reckless.filter((r) => r.end !== "drilled-up").length).toBeGreaterThanOrEqual(4);
  });

  test("an owner who won't quit is put out of business, not left waiting forever", () => {
    const stubborn = run("reckless", "stubborn", SIX);
    const out = stubborn.filter((r) => r.end === "stranded" || r.end === "broke");
    expect(out.length).toBeGreaterThanOrEqual(3);
    for (const r of out) expect(r.summary.value).toBeLessThan(r.summary.start * 0.6);
  });

  test("every campaign ends in a decision or a verdict, never a stall", () => {
    for (const r of all) expect(["drilled-up", "broke", "stranded", "quit", "timeout"]).toContain(r.end);
    // A timeout means the policy chose to keep waiting on pumping wells, which the game always lets you stop.
    expect(all.filter((r) => r.end === "timeout").length).toBeLessThanOrEqual(2);
  });
});
