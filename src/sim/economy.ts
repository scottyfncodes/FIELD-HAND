/**
 * Money, 1988. A West Texas operator in the bust: oil in the mid-teens and nobody's lending.
 * The company's books are kept in whole cents (BLACK GOLD's rule); the one-eighth landowner's
 * royalty is BLACK GOLD's too.
 */
import { rngUnit, type Seed } from "./rng";

export const COSTS = {
  /** Rig, crew, directional hands, mud logger, fuel and rentals, per hour on location. */
  spreadPerHour: 2800,
  bit: 24000,
  weightUpPerPpg: 24000,
  cutBackPerPpg: 9000,
  lossesPerHour: 2600,
  washout: 45000,
  kick: 160000,
  stuck: 60000,
  /** Lease road, pad, rig move and rig-up. */
  moveIn: 140000,
  seismic: 85000,
  /** Surface and intermediate casing, cemented. */
  casing: 210000,
  completion: 320000,
  plugAndAbandon: 45000,
} as const;

export const START_CASH = 2_600_000;
export const ROYALTY = 1 / 8;
export const SEVERANCE_TAX = 0.046;
export const LOE_PER_BBL = 3.5;
/** Initial rate (bbl/day) per effective foot of lateral in the pay. */
export const IP_PER_FT = 0.13;
/** Hyperbolic decline (b = 1): q = IP / (1 + D t), D a year. */
export const DECLINE = 0.9;
const HOURS_A_YEAR = 8760;

/** The posted price for West Texas Intermediate, by month from March 1988. A seeded walk around the bust's real range. */
export function oilPrice(seed: Seed, month: number): number {
  let p = 15.8;
  for (let m = 1; m <= month; m++) {
    const shock = (rngUnit(seed, "price", m) - 0.5) * 2.2;
    p += shock + (16 - p) * 0.15;
    p = Math.min(24, Math.max(11, p));
  }
  return Math.round(p * 100) / 100;
}

export const monthOf = (hours: number) => Math.floor(hours / (24 * 30.44));

/** What the company keeps from a barrel after royalty, severance tax and lifting cost. */
export function netback(price: number): number {
  return price * (1 - ROYALTY) * (1 - SEVERANCE_TAX) - LOE_PER_BBL;
}

export const initialRate = (effFt: number) => Math.round(IP_PER_FT * effFt);

export function rateAt(ip: number, hoursOnline: number): number {
  return ip / (1 + (DECLINE * Math.max(0, hoursOnline)) / HOURS_A_YEAR);
}

/** Barrels produced between two times on line (exact integral of the hyperbolic decline). */
export function barrelsBetween(ip: number, h0: number, h1: number): number {
  const k = DECLINE / HOURS_A_YEAR;
  return ((ip / 24) * (Math.log(1 + k * Math.max(0, h1)) - Math.log(1 + k * Math.max(0, h0)))) / k;
}

/** Present value at 10% of ten years' production at a flat price (whole dollars). */
export function pv10(ip: number, price: number, hoursOnline = 0): number {
  const nb = netback(price);
  let v = 0;
  for (let m = 0; m < 120; m++) {
    const h0 = hoursOnline + m * 730, h1 = h0 + 730;
    const bbl = barrelsBetween(ip, h0, h1);
    v += Math.max(0, bbl * nb) / 1.1 ** (m / 12);
  }
  return Math.round(v);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Calendar date from game hours (the game opens 1 March 1988). */
export function dateOf(hours: number): string {
  const d = new Date(Date.UTC(1988, 2, 1) + hours * 3600_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

// ── The books: a single-entry cash book in whole cents, enough for one company and its wells.

export type Category = "capital" | "drilling" | "move-in" | "seismic" | "completion" | "casing" | "abandonment" | "oil sales" | "interest" | "well sale";

export interface Entry {
  hour: number;
  category: Category;
  memo: string;
  cents: number;
}

export interface Book {
  cents: number;
  entries: Entry[];
}

export const openBook = (): Book => ({ cents: START_CASH * 100, entries: [{ hour: 0, category: "capital", memo: "Opening capital", cents: START_CASH * 100 }] });

export function post(b: Book, hour: number, category: Category, memo: string, dollars: number): void {
  const cents = Math.round(dollars * 100);
  if (cents === 0) return;
  b.cents += cents;
  // Running charges (rig time, oil sales, interest) fold into one line per category and memo, even
  // while they take turns: look back over the last few lines.
  const n = b.entries.length;
  for (let i = n - 1; i >= Math.max(0, n - 4); i--) {
    const e = b.entries[i]!;
    if (e.category === category && e.memo === memo) {
      e.cents += cents;
      return;
    }
  }
  b.entries.push({ hour, category, memo, cents });
}

export const cash = (b: Book) => b.cents / 100;

/** Everything the books have posted to one category (dollars, signed). */
export function categoryTotal(b: Book, category: Category): number {
  let c = 0;
  for (const e of b.entries) if (e.category === category) c += e.cents;
  return c / 100;
}
