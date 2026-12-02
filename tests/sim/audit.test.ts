/**
 * The campaign audit: every player profile through whole campaigns, well by well, written to a
 * file. Opt-in (it is the numbers behind the balance, not a check): npm run audit
 */
import { test } from "vitest";
import { appendFileSync, writeFileSync } from "node:fs";
import { HANDS } from "./hands";
import { BUST_SEEDS, POLICIES, SEEDS, runCampaign } from "./campaign";

const OUT = process.env.AUDIT_OUT;
const log = (...a: unknown[]) => OUT && appendFileSync(OUT, a.join(" ") + "\n");
const k = (n: number) => `${Math.round(n / 1000)}k`;

test.skipIf(!OUT)("campaign audit", () => {
  writeFileSync(OUT!, "");
  const profiles: [string, keyof typeof HANDS, keyof typeof POLICIES][] = [
    ["skilled", "skilled", "disciplined"], ["competent", "competent", "ordinary"], ["novice", "novice", "naive"], ["reckless", "reckless", "reckless"], ["unlucky", "unlucky", "ordinary"], ["stubborn", "reckless", "stubborn"], ["stubborn-bust", "reckless", "stubborn"],
  ];
  for (const [label, h, p] of profiles) {
    log(`\n## ${label}`);
    for (const seed of (label === "unlucky" || label === "stubborn-bust" ? BUST_SEEDS : SEEDS).slice(0, Number(process.env.AUDIT_N ?? 12))) {
      const r = runCampaign(seed, HANDS[h]!, POLICIES[p]!);
      const ad = r.afterDiscovery;
      log(`${seed} end=${r.end} wells=${r.wells.length} months=${r.summary.months.toFixed(0)} value=${k(r.summary.value)} cash=${k(r.summary.cash)} | disc: ${ad ? `ip ${ad.ip} cash ${k(ad.cash)} credit ${k(ad.credit)}` : "-"}`);
      for (const w of r.wells) log(`   ${w.name.slice(-6)} ${w.days.toFixed(1)}d lat ${Math.round(w.lateral)} pay ${Math.round(w.payPct * 100)}% ip ${w.ip} cost ${k(w.cost)} gross ${k(w.gross)} ${w.completed ? "C" : "P"}${w.bankCalled ? " BANK" : ""} cash ${k(w.cashAfter)} credit ${k(w.creditAfter)}`);
      if (r.reason) log(`   reason: ${r.reason}`);
    }
  }
}, 600_000);
