/**
 * Saving and resuming a company. Pure, apart from the storage it is handed (localStorage in the
 * browser, a fake in tests).
 *
 * The save is one JSON envelope: { app, v, t, sum, data }. `data` is the company and where the game
 * stood, kept as a string so its checksum (FNV-1a) is taken over exactly the bytes that were written.
 * Reading checks the app tag, the version (older saves are migrated; a newer one is never loaded or
 * overwritten without the player's say-so), the checksum and the shape of what is inside. A second
 * copy is kept at milestones (back on the lease, a campaign's end); if the main save is damaged, the
 * backup is used instead.
 *
 * Geology and prices are pure functions of the seed, so they are not stored: only what the company
 * did and knows.
 */
import { FORMATIONS, PADS, prospect, type Knowledge, type PadSite } from "./sim/geology";
import type { Drill, Plan } from "./sim/drill";
import type { Book } from "./sim/economy";
import type { Company, Operation, WellRecord } from "./sim/company";

export const SAVE_VERSION = 1;
export const SAVE_KEY = "fh-save";
export const BACKUP_KEY = "fh-save-backup";
const APP = "field-hand";

/** What comes after a spell of pumping: the lease, or the card that marks a new well's first months. */
export type After = { then: "explore" } | { then: "graduation" | "two-months"; well: number };

/** Where the game stood when it was saved. */
export type Phase =
  | { at: "lease" }
  | { at: "rigup"; op: OperationData }
  | { at: "drill"; op: OperationData; drill: DrillData }
  | { at: "result"; op: OperationData; drill: DrillData }
  | { at: "wait"; left: number; after: After }
  | { at: "over"; kind: "drilled-up" | "broke" | "closed" | "stranded"; reason: string };

export interface PlanData extends Omit<Plan, "pad"> {
  pad: string;
}
export interface OperationData extends Omit<Operation, "plan"> {
  plan: PlanData;
}
export interface DrillData extends Omit<Drill, "plan" | "events"> {
  plan: PlanData;
}

export interface SaveData {
  seed: string;
  company: {
    book: Book;
    hours: number;
    wells: WellRecord[];
    k: Knowledge;
    cureBy: number | null;
    bankCalls: number;
  };
  phase: Phase;
  /** Field notes already shown. */
  tips: string[];
}

/** A summary of a save for the title screen. */
export interface SaveSummary {
  hours: number;
  wells: number;
  cents: number;
  phase: Phase["at"];
  wellName?: string;
  md?: number;
}

export type LoadResult =
  | { kind: "none" }
  | { kind: "ok"; data: SaveData; recovered: boolean; savedAt: number }
  | { kind: "newer"; version: number }
  | { kind: "corrupt" };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const browserStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

// ── Packing: live objects to plain data and back.

const padById = (id: string): PadSite => {
  const p = PADS.find((x) => x.id === id);
  if (!p) throw new Error(`no pad ${id}`);
  return p;
};

export const packPlan = (p: Plan): PlanData => ({ ...p, pad: p.pad.id });
export const unpackPlan = (p: PlanData): Plan => ({ ...p, pad: padById(p.pad) });
export const packOp = (op: Operation): OperationData => ({ ...op, plan: packPlan(op.plan) });
export const unpackOp = (op: OperationData): Operation => ({ ...op, plan: unpackPlan(op.plan) });

export function packDrill(d: Drill): DrillData {
  const { events: _events, plan, ...rest } = d;
  void _events;
  return { ...rest, plan: packPlan(plan) };
}

export function unpackDrill(d: DrillData): Drill {
  return { ...d, plan: unpackPlan(d.plan), events: [] };
}

export function packCompany(c: Company): SaveData["company"] {
  return { book: c.book, hours: c.hours, wells: c.wells, k: c.k, cureBy: c.cureBy, bankCalls: c.bankCalls };
}

export function unpackCompany(seed: string, d: SaveData["company"]): Company {
  return { seed, book: d.book, hours: d.hours, wells: d.wells, k: d.k, prospect: prospect(seed), cureBy: d.cureBy, bankCalls: d.bankCalls };
}

// ── The envelope.

/** FNV-1a, 32 bit, as 8 hex digits: enough to catch a torn or edited save. */
export function checksum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Upgrades from each older version to the next. Empty while there is only version 1. */
const MIGRATIONS: Record<number, (d: unknown) => unknown> = {};

export function encode(data: SaveData, now = Date.now()): string {
  const body = JSON.stringify(data);
  return JSON.stringify({ app: APP, v: SAVE_VERSION, t: now, sum: checksum(body), data: body });
}

export function decode(raw: string | null): LoadResult {
  if (raw === null) return { kind: "none" };
  let env: { app?: unknown; v?: unknown; t?: unknown; sum?: unknown; data?: unknown };
  try {
    env = JSON.parse(raw);
  } catch {
    return { kind: "corrupt" };
  }
  if (!env || typeof env !== "object" || env.app !== APP || typeof env.v !== "number" || !Number.isInteger(env.v) || env.v < 1) return { kind: "corrupt" };
  if (env.v > SAVE_VERSION) return { kind: "newer", version: env.v };
  if (typeof env.data !== "string" || env.sum !== checksum(env.data)) return { kind: "corrupt" };
  let data: unknown;
  try {
    data = JSON.parse(env.data);
    for (let v = env.v; v < SAVE_VERSION; v++) {
      const up = MIGRATIONS[v];
      if (!up) return { kind: "corrupt" };
      data = up(data);
    }
  } catch {
    return { kind: "corrupt" };
  }
  if (!valid(data)) return { kind: "corrupt" };
  return { kind: "ok", data, recovered: false, savedAt: typeof env.t === "number" ? env.t : 0 };
}

// ── Shape checks: everything the game will touch on resume must be there and the right type.

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const nums = (o: Record<string, unknown>, keys: string[]) => keys.every((k) => isNum(o[k]));
const isPad = (x: unknown) => isStr(x) && PADS.some((p) => p.id === x);
const isIndex = (x: unknown, n: number) => isNum(x) && Number.isInteger(x) && x >= 0 && x < n;
/** No campaign runs this long; anything past it is not a real save. */
const MAX_HOURS = 24 * 365 * 60;

function validPlan(p: unknown): boolean {
  return isObj(p) && isPad(p.pad) && nums(p, ["azi", "kop", "landTvd", "reach"]);
}

function validOp(op: unknown): boolean {
  return isObj(op) && validPlan(op.plan) && isStr(op.name) && typeof op.discovery === "boolean" && isNum(op.charged) && typeof op.calledByBank === "boolean";
}

function validDrill(d: unknown): boolean {
  if (!isObj(d) || !validPlan(d.plan)) return false;
  if (!nums(d, ["wob", "rpm", "toolface", "mwTarget", "md", "tvd", "h", "off", "inc", "azi", "formation", "mw", "wear", "cuttings", "kick", "stress", "rop", "gamma", "hours", "busyLeft", "busyTotal", "bits", "payFt", "effFt", "lateralFt"])) return false;
  if (!["drilling", "tripping", "incident", "td"].includes(d.status as string)) return false;
  if (!isIndex(d.formation, FORMATIONS.length) || !isNum(d.hours) || d.hours < 0 || d.hours > MAX_HOURS || (d.md as number) < 0) return false;
  if (!isObj(d.costs) || !nums(d.costs, ["spread", "bits", "mud", "trouble"])) return false;
  if (!Array.isArray(d.path) || d.path.length < 1 || !d.path.every((p) => isObj(p) && nums(p, ["md", "h", "tvd", "off", "top", "base"]))) return false;
  if (!Array.isArray(d.log) || !d.log.every((p) => isObj(p) && nums(p, ["md", "gamma"]))) return false;
  if (!Array.isArray(d.logged) || !d.logged.every((p) => isObj(p) && nums(p, ["x", "y", "top"]))) return false;
  return typeof d.slide === "boolean" && typeof d.landed === "boolean" && typeof d.inPay === "boolean" && typeof d.losses === "boolean" && isStr(d.seed) && isStr(d.tdReason) && isStr(d.busyLabel);
}

function validWell(w: unknown): boolean {
  return isObj(w) && isPad(w.pad) && isStr(w.name) && ["producing", "plugged", "sold"].includes(w.status as string)
    && nums(w, ["azi", "ip", "onlineHour", "cost", "grossCost", "md", "days", "lateralFt", "payFt", "trouble", "bits"])
    && typeof w.discovery === "boolean" && typeof w.calledByBank === "boolean"
    && (w.status !== "sold" || (isNum(w.soldHour) && isNum(w.soldFor)));
}

function validPhase(p: unknown, wells: { pad: string }[]): boolean {
  if (!isObj(p)) return false;
  // A well in hand must be on a pad that has no well yet.
  const freePad = (op: unknown) => isObj(op) && isObj(op.plan) && !wells.some((w) => w.pad === (op.plan as { pad: unknown }).pad);
  switch (p.at) {
    case "lease":
      return true;
    case "rigup":
      return validOp(p.op) && freePad(p.op);
    case "drill":
    case "result":
      return validOp(p.op) && freePad(p.op) && validDrill(p.drill);
    case "wait": {
      const a = p.after;
      if (!isNum(p.left) || p.left < 0 || p.left > 24 * 400 || !isObj(a)) return false;
      if (a.then === "explore") return true;
      return (a.then === "graduation" || a.then === "two-months") && isIndex(a.well, wells.length);
    }
    case "over":
      return ["drilled-up", "broke", "closed", "stranded"].includes(p.kind as string) && isStr(p.reason);
    default:
      return false;
  }
}

export function valid(x: unknown): x is SaveData {
  if (!isObj(x) || !isStr(x.seed) || !/^[0-9a-f]{16}$/.test(x.seed)) return false;
  const c = x.company;
  if (!isObj(c) || !isNum(c.hours) || c.hours < 0 || c.hours > MAX_HOURS || !isNum(c.bankCalls) || !(c.cureBy === null || isNum(c.cureBy))) return false;
  const b = c.book;
  if (!isObj(b) || !isNum(b.cents) || !Array.isArray(b.entries) || !b.entries.every((e) => isObj(e) && isNum(e.hour) && isStr(e.category) && isStr(e.memo) && isNum(e.cents))) return false;
  if (!Array.isArray(c.wells) || c.wells.length > PADS.length || !c.wells.every(validWell)) return false;
  const k = c.k;
  if (!isObj(k) || typeof k.seismic !== "boolean" || !Array.isArray(k.controls) || !k.controls.every((p) => isObj(p) && nums(p, ["x", "y", "top"]))) return false;
  if (k.lines !== undefined && (!Array.isArray(k.lines) || !k.lines.every((l) => Array.isArray(l) && l.length === 4 && l.every(isNum)))) return false;
  if (!Array.isArray(x.tips) || !x.tips.every(isStr)) return false;
  return validPhase(x.phase, c.wells as { pad: string }[]);
}

// ── Storage.

/** Read the save: the main copy, or the backup if the main one is damaged. */
export function readSave(store: Store | null = browserStore()): LoadResult {
  if (!store) return { kind: "none" };
  let main: LoadResult, backup: LoadResult;
  try {
    main = decode(store.getItem(SAVE_KEY));
  } catch {
    main = { kind: "corrupt" };
  }
  if (main.kind === "ok" || main.kind === "newer") return main;
  try {
    backup = decode(store.getItem(BACKUP_KEY));
  } catch {
    backup = { kind: "corrupt" };
  }
  if (backup.kind === "ok") return { ...backup, recovered: true };
  if (main.kind === "none" && backup.kind === "none") return { kind: "none" };
  return backup.kind === "newer" ? backup : { kind: "corrupt" };
}

/** Write the save; at milestones, the backup too. Returns what was written, or null if the browser refused (full, or private mode). */
export function writeSave(data: SaveData, milestone: boolean, store: Store | null = browserStore()): string | null {
  if (!store) return null;
  try {
    const raw = encode(data);
    store.setItem(SAVE_KEY, raw);
    if (milestone) store.setItem(BACKUP_KEY, raw);
    return raw;
  } catch {
    return null;
  }
}

/** The main save exactly as stored (null if there is none), for a tab to check that it still owns it. */
export function readRaw(store: Store | null = browserStore()): string | null {
  try {
    return store?.getItem(SAVE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function clearSave(store: Store | null = browserStore()): void {
  try {
    store?.removeItem(SAVE_KEY);
    store?.removeItem(BACKUP_KEY);
  } catch {
    /* nothing to clear */
  }
}

export function summarizeSave(d: SaveData): SaveSummary {
  const p = d.phase;
  const out: SaveSummary = { hours: d.company.hours, wells: d.company.wells.length, cents: d.company.book.cents, phase: p.at };
  if (p.at === "drill" || p.at === "result") {
    out.wellName = p.op.name;
    out.md = p.drill.md;
  } else if (p.at === "rigup") out.wellName = p.op.name;
  return out;
}
