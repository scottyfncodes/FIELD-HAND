# Field Hand: roadmap

**Directional drilling is the game. The oil company is what the player builds by mastering it.**
Every phase has to make a decision at the console richer, or give one more weight. Field Hand must
not turn into an oil tycoon game with a drilling minigame attached. Anything that pulls the player
away from the rig floor (several rigs at once, idle income, unrelated management screens) is out
until it can serve the drilling.

Authenticity is measured against how MWD hands and directional drillers actually work. Prefer real
practice to abstraction, as long as the interface stays clean: fewer, truer decisions, and no
bookkeeping.

## Where it stands

- **The drilling.** Founder points for weight on bit and rotary; mud windows from pore pressure to
  fracture gradient; a bent motor that steers only while sliding; cuttings beds; geosteering on the
  gamma; the drill string and BHA drawn in the section.
- **Truth and knowledge.** The rock is a pure function of the seed. The prognosis is drawn dashed and
  the logged hole solid. Offsets, seismic, a 2D line and the company's own logs make the prognosis
  better over time.
- **Money with rules.** The discovery well, a borrowing base, interest, AFEs at the company's own pace,
  cure periods and foreclosure, being stranded, selling wells, campaign endings. See
  [ECONOMY.md](ECONOMY.md).
- **Save and resume** (Phase 1, done).

## Phase 1: Save and resume (done)

- The company saves itself on every change of screen, every few seconds while drilling or pumping,
  and whenever the page is hidden or closed. Those are the events iOS Safari and Home Screen apps
  reliably deliver before a page is suspended.
- **Resume company** on the title screen puts everything back where it was:
  - the books, wells, knowledge, the bank's cure clock and the field notes already seen;
  - the works on the lease (roads, rigs, pumpjacks, flowlines, the battery, plugged markers);
  - a well mid-trip or mid-lateral, with the levers, toolface and mud as they were;
  - the results screen at TD, a new well's first months, a spell of pumping, a finished campaign's
    results.
- A resumed well drills on exactly as if it had never stopped; this is unit-tested.
- **Protection.**
  - The save is a versioned envelope with a checksum, and its shape is validated before anything is
    trusted.
  - A backup copy is refreshed at milestones and used if the main save is damaged.
  - A save from a newer version is never loaded and never overwritten without the player confirming.
  - Older saves pass through a migration table (empty while there is one version).
  - A browser that refuses storage (private mode, full) gets a warning instead of a silent loss.

## Phase 2: Directional drilling authenticity (next)

The core gets deeper, not wider. The aim is the experience of a directional driller reading
surveys and deciding the next stand, without turning the console into a spreadsheet.

1. **Stand-based MWD surveys.**
   - A survey at each connection (about every 93 ft of drill pipe), taken with the pumps off, MD
     corrected for the sensor offset behind the bit (about 50 to 60 ft).
   - Inclination and azimuth come from the last survey, not a live readout. Between surveys the
     driller works from a projection to the bit.
   - Survey stations are drawn on the section and the plan view.
2. **Actual versus projected trajectory.**
   - Minimum-curvature survey calculations from the stations.
   - The projection to the bit, and the slide needed to get back to the plan ("X ft of slide at
     toolface Y").
   - The plan drawn as a target line with the actual path against it, the way a DD's plot looks.
3. **Toolface control and slide efficiency.**
   - Reactive torque rolls the toolface left as weight is applied. The driller sets the toolface
     with a correction for it.
   - Slides take time to orient. Slide ROP and the effective build rate depend on hole cleaning,
     tortuosity and weight transfer.
   - Gravity toolface in the curve, magnetic toolface near vertical (below about 5° of inclination).
4. **Motor bend and bit selection**, chosen per well on the planner:
   - **Bend:** 1.5° builds gently and rotates smoothly; 2.12° builds fast, rotates rough, wears the
     motor and limits rotary speed.
   - **Bit:** tricone or PDC, trading ROP against abrasion, toolface steadiness and bit life.
   - **Non-mag collars:** how many sets magnetic interference on surveys.
5. **Dogleg severity with consequences.**
   - Computed from the surveys.
   - High DLS raises torque and drag (slower slides, a shorter reachable lateral), wears the casing
     and pipe, and risks a key seat.
   - The flat 4,000 ft lateral limit gives way to a torque-and-drag limit that depends on how
     smooth the hole is.
6. **Decisions while building, landing and drilling the lateral.**
   - Land high and drop in, or land on the bench.
   - Chase a dipping bed, or hold and accept time out of the pay.
   - Trip to change the bend for the lateral, or live with the curve motor.

Depends on Phase 1. Equipment selection (4) and dogleg severity (5) build on the surveys (1, 2).

## Phase 3: Lease development

- **Multiple laterals per pad:** opposite azimuths, and the Wolfcamp B bench below the A.
- **Well spacing:** offset wells drain the same rock; parent-child interference cuts a new well's
  rate when it is drilled too close.
- **Lease terms:** a primary term (3 to 5 years) and a continuous-drilling clause. Undrilled acreage
  is lost at expiry. This also paces the campaign and resolves a stranded company.
- **Development sequencing:** which pad and bench to drill first, given what each well teaches the
  prognosis.
- **Acquiring acreage:** bid on adjacent units at a price that reflects what the logs and seismic
  show.

Depends on Phase 1 (long campaigns) and Phase 2 (spacing and benches need survey-grade
trajectories).

## Phase 4: Downhole complications

Each complication is a troubleshooting decision with symptoms to read, not a random fine.

- **Motor stall:** the differential pressure spikes and the toolface swings. Pick up and restart, or
  back off the weight.
- **Lost circulation:** pit loss against the frac gradient. Cut the mud, pump LCM, or set a cement
  plug.
- **Poor hole cleaning:** rising torque and drag, overpull on connections. Circulate, ream, or pump a
  sweep (an extension of today's cuttings model).
- **MWD failure:** pulses lost. Drill blind with the risk that brings, or trip; troubleshoot first by
  changing the flow rate.
- **Stuck pipe:** differential or mechanical, told apart by the symptoms. Jar, spot fluid, back off
  and fish, or sidetrack.

Depends on Phase 2: the motor, the MWD and the BHA have to exist as equipment.

## Phase 5: Oil company development

- **Additional leases** with different geology: other benches, faults and pressure regimes.
- **Producing asset management:** fixed lifting cost per well-month, the economic limit, shut-ins
  through a price trough.
- **Workovers:** rod-pump failures, a re-stimulation.
- **Partnerships:** farm-outs, carried interests, selling part of a well, a back-in after payout.
- **Technological progression** through the years: steerable systems, better MWD gamma, PDC bits,
  longer laterals, arriving with the calendar and with money, never as arbitrary gates.

Depends on Phases 1, 3 and 4.

## Deferred, on purpose

- Several rigs drilling at once.
- Idle-income mechanics, crews, offices and other management screens unrelated to drilling.
- Free 3D wellbores out of the section plane. The section is the game's visual signature; the
  plan-view inset covers drift.
- Multiplayer and leaderboards. A seeded "lease of the week" would be the natural first step, once
  campaigns are long.

## Known limitations

- Real iPhone testing has not happened yet. All mobile checks so far ran in Chromium emulating
  iPhone viewports, touch and device pixel ratio. WebKit is not available in the build environment.
- Saves live in the browser's local storage, so they belong to one browser on one device.
  - iOS keeps a Home Screen app's storage separate from Safari's: a company started in one is not
    visible in the other.
  - Safari may delete a website's storage after seven days without a visit. Home Screen apps are
    exempt, so playing from the Home Screen is the safer way to keep a company.
- If the same company is open in two tabs, the tab that did not write last stops saving and says so,
  rather than overwriting the other.
