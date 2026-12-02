# The economy: audit, root causes and balance

This is the audit behind the stabilization and onboarding update (after the first playtest). The
numbers come from the game's own simulation (`src/sim/`) and from whole-campaign runs with five
player profiles (`npm run audit`, regression-tested in `tests/sim/company.test.ts`).

## What happened in the playtest

The second well's results screen:

| Line | Amount |
|---|---|
| Rig time (12.4 days) | $830,936 |
| Bits, mud, trouble | $256,235 |
| Move-in, casing and cement | $350,000 |
| **Well cost** | **$1,437,171** |
| Cash on the results screen | **−$610,031** |

Working backwards:

- **−$610,031 is −$400,031 less $210,000.** The bank's flat $400,000 line ran out in the middle of the
  lateral and the game forced TD there. Then it posted the $210,000 of casing on top. The lateral was
  2,134 ft and only 28% of it was in the pay. That is why the initial rate was 67 BOPD: the bank cut
  the well short.
- Working back from the drilling cost, the company spudded well 2 with about $830k. The game let a
  well spud with as little as **$500,000**, but a well at the playtester's pace cost about $1.7M dry.
  With a $400k line on top, the bank was always going to call the note mid-well.
- The planner's AFE assumed the autodriller's pace (about 6 days a well). A person new to the console
  takes 10 to 13 days. Rig time ($2,800 an hour, all-in) is about 70% of a well's cost, so the AFE
  understated a real well by 40 to 50%.
- After that, the only way forward was a loop of "let the wells pump for three months": no interest,
  no foreclosure, no end. On the phone, the result card's buttons sat 160 to 280 px below the screen
  inside a scroll box with no cue that it scrolled. That is the screen the playtester was stuck on.
- One more bug turned up in the audit. Rig-up (4 days), seismic (6 days) and completion (10 days)
  moved the clock without paying the other wells' oil sales, so the company lost about three weeks
  of revenue on every well.

**Verdict:** the drilling was slow and the reservoir contact was poor, and that did cost money. But
the bankruptcy was mostly structural: an entry threshold well below a well's cost, a small unsecured
line, a forced TD that cut the lateral short, casing posted past the limit, and no rules for what
comes after. The economics of a single well were sound. A well drilled competently pays back about
twice its cost (PV10). That was not changed.

## Audit, item by item

| System | Before | Now | Why |
|---|---|---|---|
| Starting capital | $2.4M | **$2.6M** | With the discovery's protections, a novice comes out able to fund the next well with room to overrun (see the results below). |
| Credit | Flat $400k, unsecured, no production needed | **Borrowing base:** 50% of the PV10 of producing wells at today's price | This is how reserve-based lending worked. The line grows with good wells and shrinks with decline and price. |
| Interest | None | **11.5% a year** on what is drawn, accrued as time passes | 1988 prime plus about 1.5%. Debt now has a cost. |
| Repayment | None | Oil sales pay down the loan as they come in | |
| Spud test | Cash ≥ $500k | Cash + credit ≥ the **dry-hole AFE** | The bank funds what it can see will be covered. |
| AFE | The autodriller's pace | **The company's own pace** (its last two wells, weighed 2:1 against a steady crew's) | An honest estimate that also teaches. A slow crew sees the cost of being slow before it spuds. |
| Mid-well limit | Cash < −$400k → TD, then casing posted beyond it | The bank calls the note when what is left would not cover the **casing** | After casing the company is at the line, not past it. |
| Completion | Always allowed | The bank lends against the **new well's own reserves** (50% of its PV10) | A good well can be completed on credit. A marginal well, deep in debt, cannot. |
| Past the line | Nothing happened | **Deficiency:** 90 days to cure (pump it down or sell a well), then **foreclosure** | Bankruptcy is a real end. |
| Can never drill again | An endless loop of 3-month waits | **Stranded:** if the wells can't fund another well within ten years even at $16 oil, the company sells out (bankrupt if the sale doesn't cover the loan) | Every state now ends in a decision or a verdict. |
| Selling wells | Not possible | **70 cents on the PV10 dollar** | A real lever with a real price, in the bust. |
| Time passing | Rig-up, seismic and completion skipped oil sales | Every passage of time pays the wells and charges the interest | Bug fix. |
| Rig spread, bits, mud, trouble, casing, completion, P&A | $2,800/hr, $24k, by ppg, $45k to $160k, $210k, $320k, $45k | **Unchanged** | Per-well economics were sound. Drilling time stays the biggest lever: a 12-day well costs about $335k more than a 7-day one. |
| Production | 0.13 BOPD per effective ft, hyperbolic decline (b = 1, D = 0.9/yr) | **Unchanged** | A competent 4,000 ft lateral makes 400 to 470 BOPD; a novice's 150 to 250. |
| Oil price | Seeded walk, $11 to $24, mean $16 | **Unchanged** | |
| Royalty, severance, LOE | 1/8, 4.6%, $3.50/bbl | **Unchanged** | |

## The discovery well (onboarding)

Every company opens on the same deal: the lease came with a prospect, one staked line with a 2D
seismic line shot along it. Which pad and which way it runs is the seed's (8 possible lines), so
campaigns still differ.

| Protection | What it is | Mechanism in the fiction |
|---|---|---|
| Favourable geology | The main sweet spot lies along the line, the bench thickens there, and the fault is kept at least 450 ft off it | Geology is still a pure function of the seed. It is the same rock for the rest of the campaign. |
| Reliable information | The pay top is tied every 400 ft along the line, good to about 5 ft. The survey map shows the rock along the line | The previous operator's 2D line, depth-tied to the offsets |
| Cost cap | The company pays at most **$1.15M** for move-in, drilling and casing | Ector Drilling Co. bid it day work, *not to exceed*. Contractors were starving in '88. |
| Commercial result | The well tests at **at least 150 BOPD** | The acid job breaks into the fractures the 2D line showed. The results card shows what the lateral itself earned, and what it could have made all in the pay. |
| Clear objective | At least 2,500 ft of lateral before TD | The drilling program |
| Training | Eight short field notes, each shown once when it matters (making hole, the mud window, kicks, bit wear, kick-off and sliding, surveys, landing and geosteering, TD). The clock stops while one is open. **Skip training** turns them off (remembered on the device); the menu turns them back on | |

Skill still counts. Skilled hands make 440 to 500 BOPD on the discovery, novices 150 to 300, and the
cost cap only touches slow wells. After the discovery comes in, a card explains the borrowing base,
and every protection ends.

## Simulation results

`npm run audit`: five profiles, deterministic seeds, the full campaign through the same rules the
game uses. The hands see only what the HUD shows and decide at human intervals (`tests/sim/hands.ts`).

| Profile | Discovery IP | After the discovery (cash / credit) | Later wells (days, % in pay, IP, all-in cost) | Outcome | Company value at the end (from $2.6M) |
|---|---|---|---|---|---|
| **Skilled** (12 seeds) | 440–499 | $1.58–1.63M / $1.29–1.68M | 6.3 d, 99%, 426, $1.25M | 12 of 12 drill up the lease in 11 months | $7.2–12.8M (avg $9.9M) |
| **Competent** (12) | 415–500 | $1.48–1.57M / $1.27–1.68M | 7.5 d, 96%, 407, $1.32M | 12 of 12 drill up the lease | $6.6–11.6M (avg $9.3M) |
| **Unlucky** (8 seeds where the price sags to $13–14, washout and kick on every well) | 429–494 | $1.35–1.42M / $1.19–1.69M | 9.2 d, 96%, 400, $1.54M | 8 of 8 drill up | $5.7–7.9M (avg $6.5M) |
| **Novice** (12) | 150–298 | $1.21–1.29M / $0.46–1.00M | 12.7 d, 65%, 156, $1.63M | 11 drill up (in 26 to 72 months), 1 closes | $1.0–3.0M (avg $1.9M): most lose money |
| **Reckless** (12) | 150 (the floor) on most | $1.21–1.26M / $0.43–0.73M | 9–12 d, 0–50%, mostly plugged | All close or are put out of business | $0.3–1.1M |

What this shows:

- **The discovery always works.** Every profile on every seed comes out with a producing well, more
  than $1.2M in cash and a credit line.
- **A novice can carry on.** Cash plus credit after the discovery covers the next well's dry hole at
  a novice's pace, with 30% or more to spare.
- **Skill pays, and keeps paying.** Skilled > competent >> novice > reckless, on average and on
  almost every seed.
- **Bad luck hurts without ending the campaign.** Unlucky companies end worth about 30% less than
  competent ones.
- **Reckless play loses the money.** A reckless owner who refuses to quit is put out of business.
- **Nothing stalls.** Every campaign ends in a verdict or in the owner's choice.

### On bankruptcy

The bank lends at most 50% of PV10, and a buyer pays 70%. So a company inside its line can always sell
out with something left. In simulation, a ruined company usually ends **stranded**: it can never fund
another well, it sells out, and it keeps a fraction of its capital. **Bankruptcy** proper (the
foreclosure or sell-out screen) needs the loan pushed past the line. That happens when:

- the bank cuts off an overrun mid-well and the well is plugged;
- a bank-financed marginal well is followed by a price slide;
- the 90-day cure fails.

The unit tests drive that path deterministically, and the end-to-end test plays it through to the
Bankrupt screen and a clean restart. This follows the history: the operators of the bust who
borrowed hardest against falling prices were the ones the banks took.

## Where the rules live

- `src/sim/company.ts`: the company, the bank, AFEs, standing, the campaign summary.
- `src/sim/economy.ts`: costs, prices, decline, PV10, the books (in whole cents).
- `src/sim/geology.ts`: the prospect, the 2D line, and the sweet spot and fault placement.
- `tests/sim/company.test.ts`: the rules and the five-profile campaign checks.
- `tests/sim/hands.ts`, `tests/sim/campaign.ts`: the player profiles and the campaign runner.
