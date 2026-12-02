import { describe, expect, test } from "vitest";
import { FORMATIONS, PADS, PAY, emptyKnowledge, formationAt, ground, maxLateralReach, payTop, prognosedTop, LEASE_HALF_FT, SETBACK_FT } from "../../src/sim/geology";
import { MAX_LATERAL_FT, PLAN_RADIUS, makePlan, rates, startDrill, step, totalCost } from "../../src/sim/drill";
import { START_CASH, barrelsBetween, initialRate, netback, oilPrice, openBook, post, cash, pv10, rateAt } from "../../src/sim/economy";
import { runBot } from "./bot";

const SEED = "a1b2c3d4e5f60718";

describe("geology", () => {
  test("is a pure function of the seed", () => {
    const a = ground(SEED), b = ground("0123456789abcdef");
    expect(payTop(a, 100, 200)).toBe(payTop(ground(SEED), 100, 200));
    expect(payTop(a, 100, 200)).not.toBe(payTop(b, 100, 200));
  });

  test("the stack is in order at every pad", () => {
    const g = ground(SEED);
    for (const p of PADS) {
      let last = 0;
      for (let tvd = 0; tvd < 9000; tvd += 25) {
        const f = formationAt(g, p.x, p.y, tvd);
        expect(f).toBeGreaterThanOrEqual(last);
        last = f;
      }
      expect(last).toBe(PAY + 1);
    }
  });

  test("seismic tightens the prognosis, and the company's own logs tighten it further", () => {
    const g = ground(SEED);
    const k0 = emptyKnowledge();
    const k1 = { seismic: true, controls: [] as { x: number; y: number; top: number }[] };
    const err = (k: typeof k0) => {
      let s = 0, n = 0;
      for (let x = -3000; x <= 3000; x += 500) for (let y = -3000; y <= 3000; y += 500) {
        s += Math.abs(prognosedTop(g, k, x, y) - payTop(g, x, y));
        n++;
      }
      return s / n;
    };
    expect(err(k1)).toBeLessThan(err(k0));
    const k2 = { seismic: true, controls: [] as { x: number; y: number; top: number }[] };
    for (let x = -3000; x <= 3000; x += 400) k2.controls.push({ x, y: 0, top: payTop(g, x, 0) });
    const near = (k: typeof k0) => Math.abs(prognosedTop(g, k, 150, 80) - payTop(g, 150, 80));
    expect(near(k2)).toBeLessThan(near(k1) + 1e-9);
  });

  test("laterals stop at the 330 ft setback", () => {
    const lim = LEASE_HALF_FT - SETBACK_FT;
    expect(maxLateralReach(0, 0, 90)).toBeCloseTo(lim, 6);
    expect(maxLateralReach(lim - 100, 0, 90)).toBeCloseTo(100, 6);
    const plan = makePlan(ground(SEED), emptyKnowledge(), PADS[2]!, 180);
    expect(plan.reach).toBeLessThanOrEqual(MAX_LATERAL_FT);
    expect(plan.kop).toBeCloseTo(plan.landTvd - PLAN_RADIUS, 0);
  });
});

describe("drilling physics", () => {
  const base = { slide: false, wear: 0, cuttings: 0, losses: false };

  test("ROP climbs with weight to the founder point, then stops paying while vibration rises", () => {
    const fi = 2; // San Andres
    const f = FORMATIONS[fi]!;
    const at = (wob: number) => rates({ ...base, wob, rpm: f.rpm }, fi);
    expect(at(f.wob * 0.5).rop).toBeLessThan(at(f.wob).rop);
    expect(at(f.wob).stress).toBe(0);
    const over = at(Math.min(1, f.wob + 0.15));
    expect(over.stress).toBeGreaterThan(0.3);
    expect(over.rop).toBeLessThan(at(f.wob).rop * 1.08);
  });

  test("sliding drills slower than rotating", () => {
    const f = FORMATIONS[4]!;
    const rot = rates({ ...base, wob: f.wob, rpm: f.rpm }, 4).rop;
    const sl = rates({ ...base, wob: f.wob, rpm: f.rpm, slide: true }, 4).rop;
    expect(sl).toBeLessThan(rot);
  });

  test("a worn bit and a loaded hole both slow the bit", () => {
    const f = FORMATIONS[0]!;
    const fresh = rates({ ...base, wob: f.wob, rpm: f.rpm }, 0).rop;
    expect(rates({ ...base, wob: f.wob, rpm: f.rpm, wear: 0.9 }, 0).rop).toBeLessThan(fresh * 0.6);
    expect(rates({ ...base, wob: f.wob, rpm: f.rpm, cuttings: 0.95 }, 0).rop).toBeLessThan(fresh * 0.7);
  });

  test("drilling with light mud into the salt washes it out, at a price", () => {
    const d = startDrill(SEED, makePlan(ground(SEED), emptyKnowledge(), PADS[0]!, 90));
    const k = emptyKnowledge();
    d.wob = FORMATIONS[0]!.wob;
    d.rpm = FORMATIONS[0]!.rpm;
    d.mwTarget = 8.6;
    let incident = false;
    for (let i = 0; i < 4000 && !incident; i++) {
      step(d, k, 0.05);
      incident = d.events.some((e) => e.kind === "incident");
      d.events.length = 0;
    }
    expect(incident).toBe(true);
    expect(d.costs.trouble).toBeGreaterThan(0);
  });

  test("steering: sliding high side builds angle, rotating holds it", () => {
    const d = startDrill(SEED, makePlan(ground(SEED), emptyKnowledge(), PADS[0]!, 90));
    d.md = d.tvd = 3000;
    d.formation = 3;
    d.mw = d.mwTarget = 9.5;
    d.wob = 0.66;
    d.rpm = 0.6;
    d.slide = true;
    d.toolface = 0;
    const k = emptyKnowledge();
    for (let i = 0; i < 60; i++) step(d, k, 0.05);
    const built = d.inc;
    expect(built).toBeGreaterThan(2);
    d.slide = false;
    d.inc = 30;
    const before = d.inc;
    for (let i = 0; i < 60; i++) step(d, k, 0.05);
    expect(Math.abs(d.inc - before)).toBeLessThan(2);
  });
});

describe("a whole well", () => {
  test("a careful driller lands the curve and stays mostly in the pay", () => {
    const r = runBot(SEED, "careful", 0, 90);
    expect(r.d.status).toBe("td");
    expect(r.d.landed).toBe(true);
    expect(r.d.payFt / r.d.lateralFt).toBeGreaterThan(0.75);
    expect(initialRate(r.d.effFt)).toBeGreaterThan(200);
  });

  test("a sloppy driller spends far more for far less", () => {
    const good = runBot(SEED, "careful", 0, 90);
    const bad = runBot(SEED, "sloppy", 0, 90);
    expect(bad.cost).toBeGreaterThan(good.cost * 1.5);
    expect(bad.d.effFt).toBeLessThan(good.d.effFt * 0.5);
  });

  test("the same seed and the same hands drill the same well", () => {
    const a = runBot(SEED, "careful", 3, 0), b = runBot(SEED, "careful", 3, 0);
    expect(a.d.md).toBe(b.d.md);
    expect(totalCost(a.d)).toBe(totalCost(b.d));
  });
});

describe("economics", () => {
  test("the books are kept in whole cents", () => {
    const b = openBook();
    post(b, 0, "drilling", "Drilling", -0.004);
    post(b, 0, "drilling", "Drilling", -1234.567);
    expect(Number.isInteger(b.cents)).toBe(true);
    expect(cash(b)).toBeCloseTo(START_CASH - 1234.57, 2);
  });

  test("decline integrates consistently", () => {
    const ip = 400;
    const day1 = barrelsBetween(ip, 0, 24);
    expect(day1).toBeGreaterThan(399);
    expect(day1).toBeLessThan(400.01);
    expect(barrelsBetween(ip, 0, 2000)).toBeCloseTo(barrelsBetween(ip, 0, 1000) + barrelsBetween(ip, 1000, 2000), 6);
    expect(rateAt(ip, 8760)).toBeLessThan(ip * 0.6);
  });

  test("royalty, tax and lifting cost come off every barrel", () => {
    expect(netback(16)).toBeCloseTo(16 * 0.875 * 0.954 - 3.5, 6);
    expect(pv10(400, 16)).toBeGreaterThan(pv10(200, 16));
  });

  test("the oil price stays inside the bust's range", () => {
    for (let m = 0; m < 60; m++) {
      const p = oilPrice(SEED, m);
      expect(p).toBeGreaterThanOrEqual(11);
      expect(p).toBeLessThanOrEqual(24);
    }
  });
});
