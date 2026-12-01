# BLACK GOLD: Field Hand

**An experiment.** A stylised 3D arcade version of BLACK GOLD: a miniature West Texas oilfield in 1988, and one question. *Is operating a miniature oilfield and physically drilling wells more fun than managing one through a conventional interface?*

Cozy atmosphere. Ruthless economics.

## The loop (5 to 10 minutes)

1. **Explore** the Caprock Draw Unit, a hand-built low-poly diorama: rolling caliche country, a dry draw, mesas, mesquite, a windmill and some cattle. Four pad sites are staked.
2. **Survey.** The survey map drapes the company's picture of the pay over the land. Without seismic it is a guess drawn between three old offset wells. Seismic ($85,000) shows the sweet spots and a fault.
3. **Plan.** Turn a compass dial to aim the lateral. The AFE, kick-off depth and landing depth follow. Laterals stop at the Texas 330 ft lease-line setback.
4. **Rig up.** The dozers cut a lease road, three trucks bring the rig and the mast goes up.
5. **Drill.** The diorama is sliced along the well's azimuth, and the cut face is the section:
   - **Make hole.** Weight on bit and rotary speed each have a founder point per rock. Past it, the rate of penetration stops paying and vibration chews the bit.
   - **Mind the mud.** Each formation has a pore-to-fracture window. Light mud kicks (or washes out the salt); heavy mud is lost. Mud weight changes take time, so set it ahead.
   - **Steer.** The bent motor builds, drops or turns only while *sliding*, toward the toolface; rotating holds the angle and cleans the hole. Land the curve in the Wolfcamp A, then geosteer on the gamma ray (cool in the pay, hot in shale). The prognosis ahead is drawn dashed. What the wellbore has logged is drawn solid, and a fault can move the bed.
   - Bit wear, cuttings beds, kicks, washouts, stuck pipe and the rig's spread rate all cost real money.
6. **Decide.** At TD you see the initial rate, the costs and the economics, then choose: complete ($320,000) or plug ($45,000).
7. **Produce.** A pumpjack, flowline and tank battery appear on the lease. Tankers start calling, the clock runs and the oil money comes in. Then drill the next well, while the money lasts.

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
```

`?seed=<16 hex digits>` replays a particular lease.

| Path | What lives there |
|---|---|
| `src/sim/` | Geology, drilling physics, economics and the autodriller. Pure, with no DOM or three.js. |
| `src/world/` | three.js: terrain, scenery, machines, roads and traffic, and the cutaway. |
| `src/ui/`, `src/game.ts` | The HUD, the drilling console and the game's state machine. |
| `src/audio/` | Synthesised sound: the rig's drone follows the levers. |

### Rendering and performance

- three.js with no framework. Terrain is flat-shaded and vertex-coloured, and each vegetation type is one instanced draw call.
- One shadow-casting sun. Clouds are invisible and cast only shadows. The sky is a CSS gradient behind a transparent canvas.
- Pixel ratio is capped at 1.6 on phones and 2 on desktop. The shadow map is 1536 on phones.
- The cutaway is resolution-independent: lithology patterns are drawn in a shader and the lines are screen-space `Line2`.
- While the camera is deep in the section, the surface can't be seen, so the shadow map stops redrawing. The lateral then renders about 41 draw calls and 103k triangles, against 69 and 164k with shadows.
- The HUD never forces a layout mid-frame:
  - text is written only when it changes;
  - element sizes and the canvas size are cached on resize;
  - gauge bars move by `transform`;
  - the gamma and plan-view canvases redraw only when the bit moves visibly.
- Measured with the iPhone 13 profile (Chromium, CPU-side counters):

  | Scene | JS per frame | Style recalcs per frame |
  |---|---|---|
  | Explore | 0.75 ms | 1.0 |
  | Drilling | 2.2–2.5 ms | — |
