import { describe, expect, test } from "vitest";
import { PADS, ground } from "../../src/sim/geology";
import { makePlan, startDrill, step } from "../../src/sim/drill";
import { cash, post } from "../../src/sim/economy";
import { autoDrive } from "../../src/sim/autodriller";
import {
  advance, bestAzimuth, chargeDrilling, companyValue, creditLine, newCompany, spud, standing, summarize, type Company,
} from "../../src/sim/company";
import {
  BACKUP_KEY, SAVE_KEY, SAVE_VERSION, checksum, clearSave, decode, encode, packCompany, packDrill, packOp, readSave, unpackCompany,
  unpackDrill, unpackOp, valid, writeSave, type SaveData,
} from "../../src/save";

const SEED = "a1b2c3d4e5f60718";

class FakeStore {
  m = new Map<string, string>();
  full = false;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.full) throw new Error("QuotaExceededError"); this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

/** A company two wells in, with a loan, plus a third well half drilled. */
function midWell() {
  const c = newCompany(SEED);
  c.wells.push(
    { pad: "A", name: "Caprock Draw 14 No. 1H", azi: 90, ip: 420, onlineHour: 300, status: "producing", cost: 1.47e6, grossCost: 1.1e6, md: 13200, days: 7, lateralFt: 4000, payFt: 3900, trouble: 0, bits: 2, discovery: true, calledByBank: false },
    { pad: "B", name: "Caprock Draw 14 No. 2H", azi: 90, ip: 0, onlineHour: 2000, status: "plugged", cost: 1.3e6, grossCost: 1.3e6, md: 9000, days: 9, lateralFt: 300, payFt: 0, trouble: 160000, bits: 3, discovery: false, calledByBank: true },
  );
  post(c.book, 100, "drilling", "x", -3_000_000);
  advance(c, 24 * 200);
  c.k.seismic = true;
  const pad = PADS.find((p) => p.id === "C")!;
  const plan = makePlan(ground(SEED), c.k, pad, bestAzimuth(c, pad));
  const op = spud(c, plan);
  const d = startDrill(SEED, plan);
  for (let i = 0; i < 2600 && d.lateralFt < 600; i++) {
    autoDrive(d, c.k);
    step(d, c.k, 0.05);
    d.events.length = 0;
    advance(c, 0.05);
    chargeDrilling(c, op, d);
  }
  return { c, op, d };
}

function saveOf(c: Company, extra: Partial<SaveData> = {}): SaveData {
  return { seed: c.seed, company: packCompany(c), phase: { at: "lease" }, tips: ["spud", "mud"], ...extra };
}

describe("saving and resuming", () => {
  test("a company and a well in progress round-trip through the envelope unchanged", () => {
    const { c, op, d } = midWell();
    expect(d.landed).toBe(true);
    const data = saveOf(c, { phase: { at: "drill", op: packOp(op), drill: packDrill(d) } });
    const back = decode(encode(data));
    expect(back.kind).toBe("ok");
    if (back.kind !== "ok") return;
    const c2 = unpackCompany(back.data.seed, back.data.company);
    expect(cash(c2.book)).toBe(cash(c.book));
    expect(c2.book.entries).toEqual(c.book.entries);
    expect(creditLine(c2)).toBe(creditLine(c));
    expect(companyValue(c2)).toBe(companyValue(c));
    expect(summarize(c2)).toEqual(summarize(c));
    expect(c2.prospect).toEqual(c.prospect);
    expect(c2.k).toEqual(c.k);
    expect(back.data.tips).toEqual(["spud", "mud"]);
    if (back.data.phase.at !== "drill") throw new Error("phase");
    expect(unpackOp(back.data.phase.op)).toEqual(op);
    expect(unpackDrill(back.data.phase.drill).plan.pad).toBe(op.plan.pad);
  });

  test("a resumed well drills on exactly as if it had never stopped", () => {
    const { c, op, d } = midWell();
    const raw = encode(saveOf(c, { phase: { at: "drill", op: packOp(op), drill: packDrill(d) } }));
    const back = decode(raw);
    if (back.kind !== "ok" || back.data.phase.at !== "drill") throw new Error("load");
    const c2 = unpackCompany(back.data.seed, back.data.company);
    const op2 = unpackOp(back.data.phase.op);
    const d2 = unpackDrill(back.data.phase.drill);
    for (const [cc, oo, dd] of [[c, op, d], [c2, op2, d2]] as const) {
      for (let i = 0; i < 3000 && dd.status !== "td"; i++) {
        autoDrive(dd, cc.k, { tdAt: 2400 });
        step(dd, cc.k, 0.05);
        dd.events.length = 0;
        advance(cc, 0.05);
        chargeDrilling(cc, oo, dd);
      }
    }
    expect(d2.md).toBe(d.md);
    expect(d2.effFt).toBe(d.effFt);
    expect(d2.costs).toEqual(d.costs);
    expect(d2.path.length).toBe(d.path.length);
    expect(cash(c2.book)).toBe(cash(c.book));
  });

  test("a well's save stays small enough to write every few seconds", () => {
    const { c, op, d } = midWell();
    const raw = encode(saveOf(c, { phase: { at: "drill", op: packOp(op), drill: packDrill(d) } }));
    expect(raw.length).toBeLessThan(400_000);
  });

  test("a damaged save is refused, and the backup taken instead", () => {
    const s = new FakeStore();
    const c = newCompany(SEED);
    expect(writeSave(saveOf(c), true, s)).toBe(s.getItem(SAVE_KEY));
    const good = s.getItem(SAVE_KEY)!;
    // A torn write: the main copy cut short.
    s.setItem(SAVE_KEY, good.slice(0, good.length - 40));
    const r = readSave(s);
    expect(r.kind).toBe("ok");
    expect(r.kind === "ok" && r.recovered).toBe(true);
    // An edited one: valid JSON, wrong checksum.
    const env = JSON.parse(good);
    env.data = env.data.replace('"hours":0', '"hours":5');
    s.setItem(SAVE_KEY, JSON.stringify(env));
    expect(decode(s.getItem(SAVE_KEY)).kind).toBe("corrupt");
    expect(readSave(s).kind).toBe("ok");
    // Both gone bad: nothing to load, and nothing pretends otherwise.
    s.setItem(BACKUP_KEY, "{not json");
    expect(readSave(s).kind).toBe("corrupt");
    clearSave(s);
    expect(readSave(s).kind).toBe("none");
  });

  test("a save from a newer version is recognised and left alone", () => {
    const s = new FakeStore();
    const body = JSON.stringify({ anything: true });
    const raw = JSON.stringify({ app: "field-hand", v: SAVE_VERSION + 1, t: 0, sum: checksum(body), data: body });
    s.setItem(SAVE_KEY, raw);
    const r = readSave(s);
    expect(r).toEqual({ kind: "newer", version: SAVE_VERSION + 1 });
    expect(s.getItem(SAVE_KEY)).toBe(raw);
  });

  test("the shape is checked before anything is trusted", () => {
    const { c, op, d } = midWell();
    const ok = saveOf(c, { phase: { at: "result", op: packOp(op), drill: packDrill(d) } });
    expect(valid(JSON.parse(JSON.stringify(ok)))).toBe(true);
    const broken = (f: (x: any) => void) => {
      const x = JSON.parse(JSON.stringify(ok));
      f(x);
      return valid(x);
    };
    expect(broken((x) => { x.seed = "nope"; })).toBe(false);
    expect(broken((x) => { x.company.book.cents = "12"; })).toBe(false);
    expect(broken((x) => { x.company.wells[0].pad = "Z"; })).toBe(false);
    expect(broken((x) => { delete x.phase.drill.path; })).toBe(false);
    expect(broken((x) => { x.phase.drill.md = null; })).toBe(false);
    expect(broken((x) => { x.phase = { at: "wait", left: 10, after: { then: "graduation", well: 9 } }; })).toBe(false);
    expect(broken((x) => { x.phase = { at: "sideways" }; })).toBe(false);
    expect(broken((x) => { x.phase = { at: "over", kind: "broke", reason: "x" }; })).toBe(true);
    // Values a hand-edited save could slip past a type check, each of which would crash or hang a resume.
    expect(broken((x) => { x.phase.drill.formation = 1.5; })).toBe(false);
    expect(broken((x) => { x.phase.drill.formation = 99; })).toBe(false);
    expect(broken((x) => { x.phase = { at: "wait", left: 10, after: { then: "two-months", well: 0.5 } }; })).toBe(false);
    expect(broken((x) => { x.phase = { at: "wait", left: 1e12, after: { then: "explore" } }; })).toBe(false);
    expect(broken((x) => { x.company.hours = 1e15; })).toBe(false);
    expect(broken((x) => { x.phase.op.plan.pad = "A"; x.phase.drill.plan.pad = "A"; })).toBe(false);
    expect(broken((x) => { x.company.wells[0].status = "sold"; })).toBe(false);
    expect(broken((x) => { Object.assign(x.company.wells[0], { status: "sold", soldHour: 900, soldFor: 600000 }); })).toBe(true);
    // Every well state and every phase the game writes passes.
    expect(broken((x) => { x.phase = { at: "wait", left: 1464, after: { then: "two-months", well: 0 } }; })).toBe(true);
    expect(broken((x) => { x.phase = { at: "rigup", op: x.phase.op }; })).toBe(true);
  });

  test("a browser that refuses storage reports it instead of throwing", () => {
    const s = new FakeStore();
    s.full = true;
    expect(writeSave(saveOf(newCompany(SEED)), true, s)).toBeNull();
    expect(readSave(null).kind).toBe("none");
  });

  test("the bank's clock survives a save: a deficiency still forecloses on time", () => {
    const c = newCompany(SEED);
    c.wells.push({ pad: "A", name: "x", azi: 90, ip: 30, onlineHour: 0, status: "producing", cost: 1, grossCost: 1, md: 1, days: 1, lateralFt: 1, payFt: 1, trouble: 0, bits: 1, discovery: true, calledByBank: false });
    post(c.book, 0, "drilling", "x", -3_000_000);
    expect(standing(c).kind).toBe("deficient");
    const back = decode(encode(saveOf(c)));
    if (back.kind !== "ok") throw new Error("load");
    const c2 = unpackCompany(back.data.seed, back.data.company);
    expect(c2.cureBy).toBe(c.cureBy);
    advance(c2, 91 * 24);
    expect(standing(c2).kind).toBe("broke");
  });
});
