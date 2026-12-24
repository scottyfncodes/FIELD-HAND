# BLACK GOLD: Field Hand

**An experiment.** A stylised 3D arcade version of BLACK GOLD: a miniature West Texas oilfield in 1988, and one question. *Is operating a miniature oilfield and physically drilling wells more fun than managing one through a conventional interface?*

Cozy atmosphere. Ruthless economics.

## The loop

1. **The discovery well.** Every company opens on the same deal. The lease came with a prospect: one
   staked line that the last operator shot a 2D seismic line along and never drilled. Its pad and
   direction are the seed's. Ector Drilling Co. drills it day work, *not to exceed* $1.15M. The
   acid job guarantees a commercial test, and eight short field notes teach the console as each
   moment comes up. Skip them if you know the work. It is a real well: skill still decides how
   good it is.
2. **Explore** the Caprock Draw Unit, a hand-built low-poly diorama: rolling caliche country, a dry
   draw, mesas, mesquite, a windmill and some cattle.
3. **Survey.** The survey map drapes the company's picture of the pay over the land. Away from the 2D
   line, it is a guess drawn between three old offset wells. Seismic ($85,000) shows the sweet spots
   and a fault.
4. **Plan.** Turn a compass dial to aim the lateral. The kick-off and landing follow. The AFE is
   estimated at *your* crew's pace, against your cash and credit. Laterals stop at the Texas 330 ft
   lease-line setback.
5. **Rig up.** The dozers cut a lease road, three trucks bring the rig and the mast goes up.
6. **Drill.** The diorama is sliced along the well's azimuth, and the cut face is the section.
   - **Make hole.** Weight on bit and rotary speed each have a founder point per rock. Past it, the
     rate of penetration stops paying and vibration chews the bit.
   - **Mind the mud.** Each formation has a pore-to-fracture window. Light mud kicks (or washes out
     the salt); heavy mud is lost. Mud weight changes take time, so set it ahead.
   - **Steer.** The bent motor builds, drops or turns only while *sliding*, toward the toolface;
     rotating holds the angle and cleans the hole.
     - You can see it on the BHA: rotating, the bend sweeps round; sliding, the scribe line holds
       the toolface.
     - Land the curve in the Wolfcamp A, then geosteer on the gamma ray (cool in the pay, hot in
       shale).
   - **The string.** Drill pipe runs from the rig floor to the BHA: bit, bent-housing motor, MWD
     collar, non-magnetic collars, heavyweight pipe. Its tool joints march down as the bit makes
     hole, and it comes out of the hole on a trip.
   - Bit wear, cuttings beds, kicks, washouts, stuck pipe and the rig's spread rate all cost real
     money.
7. **Decide.** At TD you see the initial rate, the costs and what completing would pay back. Then
   you choose: complete ($320,000) or plug ($45,000).
8. **Produce.** A pumpjack, flowline and tank battery appear on the lease. Tankers start calling, the
   clock runs and the oil money comes in.
9. **The bank.** It lends against oil already flowing: a borrowing base of half the producing wells'
   PV10, at 11.5%. It funds a well only when cash and credit cover the dry hole, and calls the note
   mid-well if the money runs past the line. Past the line, the company has 90 days to cure, and
   then the bank forecloses. A company that can never pay for another well is out of the business.
   Every ending has a full summary and a way to start again.

10. **Saved as you go.** The company saves itself all the time, including mid-well. **Resume
    company** on the title screen picks up exactly where you stopped, after a reload or after closing
    the app (`src/save.ts`).

The numbers behind the balance, and the playtest that led to it, are in
[docs/ECONOMY.md](docs/ECONOMY.md). What comes next is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Isolation from BLACK GOLD

This repository is separate from the production game, with its own build, tests and Vercel project. Nothing in the BLACK GOLD repository or its deployment was changed.

What it reuses from BLACK GOLD:

- `src/sim/rng.ts` is BLACK GOLD's seeded RNG (`sim/core/rng.ts`), copied unchanged. Geology is a pure, keyed function of the world seed, and the same seed gives the same lease.
- The truth/knowledge split. The true rock is never drawn ahead of the bit. The player sees a prognosis built from what the company knows (offset wells, seismic and its own logs), in BLACK GOLD's certainty grammar: dashed is inferred, solid is logged.
- Whole-cent books and the one-eighth landowner's royalty.

BLACK GOLD's own geology (1890 Gulf Coast salt domes) and its cable-tool rig model were not reused. Both are tied to that era and to vertical holes. This prototype adds a small Permian model built the same way.

## Development

```sh
npm install
npm run dev        # local dev server
npm run ci         # typecheck, unit tests, build
npm run test:e2e   # Playwright: the whole loop on iPhone 13 and desktop, against the production build
npm run audit      # whole campaigns for five player profiles, well by well, into campaign-audit.txt
```

`?seed=<16 hex digits>` replays a particular lease.

| Path | What lives there |
|---|---|
| `src/sim/` | Geology, drilling physics, economics, the company and its bank, and the autodriller. Pure, with no DOM or three.js. |
| `src/world/` | three.js: terrain, scenery, machines, roads and traffic, the cutaway and the drill string. |
| `src/ui/`, `src/game.ts` | The HUD, the drilling console, the field notes and the game's state machine. |
| `src/audio/` | Synthesised sound: the rig's drone follows the levers. |

### Rendering and performance

- three.js with no framework. The land, the map table and the rock are shaded procedurally from one 256² noise texture (`noise.ts`), so there are no image assets to load; each vegetation type is one instanced draw call.
- The hour follows the work (`sky.ts`): sunset on the title, afternoon on the lease, night while drilling, dawn when the well is down.
- `governor.ts` trades resolution for frame rate on slow devices, and shadows redraw every second frame on phones.
- One shadow-casting sun (or moon), its shadow map fitted to what the camera is looking at, and one lamp that goes to whatever burns brightest. Clouds are only their shadows, drawn in the land's shader; the sky is a shader on a dome.
- Pixel ratio is capped at 1.6 on phones and 2 on desktop. The shadow map is 1536 on phones.
- The cutaway is resolution-independent: each formation is its own stone, drawn in a shader (`rock.ts`) and lit by a lamp at the bit, and the lines are screen-space `Line2`.
- While the camera is deep in the section, the surface can't be seen, so the shadow map stops redrawing.
- The HUD never forces a layout mid-frame:
  - text is written only when it changes;
  - element sizes and the canvas size are cached on resize;
  - gauge bars move by `transform`;
  - the gamma and plan-view canvases redraw only when the bit moves visibly.
- Measured with the iPhone 13 profile (Chromium on a shared CPU, median of 24 frames; compare the scenes, not the clock):

  | Scene | JS per frame | Draw calls (without and with the shadow pass) |
  |---|---|---|
  | Explore | 1.9 ms | 39 / 65 |
  | Drilling | 6.0 ms | 93 / 142 |
