# Field Hand: expansion roadmap

Written after the first playtest and the stabilization and onboarding update. The rule for all of
it: the player stays at the console. Every addition should make a drilling decision richer, or put
more weight on one. Field Hand should never turn into a spreadsheet that drills by itself.

## What already works

- **The drilling.** Weight on bit and rotary each have a founder point per rock. Mud windows run from
  pore pressure to fracture gradient. A bent motor steers only while sliding. Cuttings beds build up
  at high angle. The playtest called it authentic, challenging and fun. Protect it.
- **Truth and knowledge.** The rock is a pure function of the seed. The prognosis is drawn dashed and
  the logged hole solid. Offsets, seismic, a 2D line and the company's own logs make the prognosis
  better over time.
- **Consequences in money.** Rig time, trips, kicks, washouts and stuck pipe all cost real dollars.
  Feet in the pay become barrels; barrels become a borrowing base.
- **A complete loop** (new in this update): the discovery well, the bank, deficiency and foreclosure,
  being stranded or selling out, the endings and their summaries, and a clean restart.

## What is missing

1. **Room to grow.** A lease has four pads and the discovery takes one, so a campaign is three wells
   of your own. This is the biggest gap ("I wanted more. A lot more.").
2. **Persistence.** A reload loses the company.
3. **Surveys as data.** Inclination and azimuth read continuously. Real MWD work is survey stations,
   projecting to the bit, and survey quality.
4. **Equipment decisions.** Every well runs the same BHA, motor bend and bit.
5. **Hole quality.** Doglegs cost nothing. The 4,000 ft lateral limit is a flat number, not torque
   and drag.
6. **Operational events with choices.** Trouble comes only from mud and cuttings mistakes. There are no
   motor or MWD failures, and no fishing-or-sidetrack decisions.
7. **Production life.** Wells decline forever. There is no fixed lifting cost, economic limit,
   workover or shut-in.
8. **Deal-making.** The bank is the only financier. There are no partners, farm-outs or carried
   interests for a thin company.

## Priorities

Ranked by how much each improves the game, given what it depends on.

| # | Feature | Why it matters | Depends on | Size |
|---|---|---|---|---|
| 1 | **Save and resume** | Longer campaigns are pointless if a reload ends them. `Company` is already plain data. | Nothing | S |
| 2 | **More wells per lease:** a second lateral per pad (the opposite azimuth, or the Wolfcamp B bench below), and a lease primary term (3 to 5 years, continuous-drilling clause) | Doubles the drilling per campaign. The term adds the pacing and urgency of the real thing, and answers the stranded company. | 1 | M |
| 3 | **The next lease:** bid on an adjacent unit with different geology (a new seed, other benches, other faults) and carry the company forward | Campaign variety and long-term goals without grinding. The terrain is already seed-independent. | 1, 2 | M |
| 4 | **MWD surveys:** a station every stand, inclination and azimuth from the last survey, projection to the bit, an occasional bad survey (magnetic interference near casing, fixed by enough non-mag collars) | Deepens the core skill: reading surveys. The BHA graphics already show the MWD collar and its survey flash. | Nothing | M |
| 5 | **BHA and bit choices per well:** motor bend (1.5° builds gently and rotates smoothly; 2.12° builds fast and rotates rough), tricone vs PDC (ROP vs abrasion), the number of non-mag collars | Real trade-offs, priced per well. Ties into 4 and 6. | 4 (partly) | M |
| 6 | **Dogleg severity and torque and drag:** computed from the path. Tortuosity cuts slide efficiency and lateral reach, which replaces the flat 4,000 ft limit | Rewards smooth drilling, not just landing in the pay. Emergent with 5. | 5 | M |
| 7 | **Downhole events with decisions:** a motor stalls or fails (trip, or rotate on?); the MWD fails (drill blind, or trip?); a lost-circulation zone; stuck pipe (jar, fish, or sidetrack?) | Difficult choices with money on them. The "unlucky" profile gets real material. | 5 | M |
| 8 | **Production life:** fixed lifting cost per well-month and an economic limit; rod-pump failures and workovers; shut in through a price trough; real price events (the 1990 Gulf War spike) | Makes old wells a decision. Gives the oil price stakes. | 1 | S–M |
| 9 | **Partners:** farm out a pad for a carried interest, sell part of a well, take a partner's money in exchange for a back-in after payout | A thin company gets ways to grow other than waiting, each with its own price. | 2, 3 | M |
| 10 | **Technology over time:** steerable systems, better MWD gamma, PDC bits, longer laterals, arriving with the calendar (1988 to the mid-1990s) and with money | Progression tied to history, not to arbitrary gates. | 3, 5 | L |

## Next milestone: "The Second Lease" (1 + 2 + 4)

1. **Save and resume.** Serialize `Company`, the drilling state and the pads, and rebuild the world
   from them.
2. **A second lateral per pad, and a lease term.** Start with the opposite azimuth. The Wolfcamp B
   bench later.
3. **MWD survey stations.** Show the last survey and a projection to the bit in the HUD, and draw
   survey ticks on the section.

These three together roughly double a campaign's length, and the core gets deeper rather than wider.

## Deferred, on purpose

- **Running several rigs at once, crews, idle income.** These pull the player away from the console.
- **Free 3D wellbores out of the section plane.** The section is the game's visual signature. The
  plan-view inset covers drift.
- **Multiplayer and leaderboards.** Only once campaigns are long and seeded runs are shareable. A
  seeded "lease of the week" would be the natural first step.
- **Fracking-era completions.** Out of period, until the technology timeline (item 10) gets there.

## Known limitations of the current build

- Safari/WebKit is not available in the build environment. The iPhone checks ran in Chromium
  emulating iPhone viewports, touch and device pixel ratio. The fix does not depend on Safari's
  scrolling: the decision buttons are pinned outside the scrolling area. It still needs one pass on a
  real iPhone, in Safari and from the Home Screen.
- The BHA is drawn to the screen, not to scale, so that it can be read. The wellbore, the pay and the
  joint spacing are to scale.
- The simulated "competent" hand drills nearly as cleanly as the skilled one. Real people new to the
  console are slower; the novice profile is the better guide to a first campaign.
