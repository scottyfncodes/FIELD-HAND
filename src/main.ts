import "@fontsource/barlow-condensed/latin-500";
import "@fontsource/barlow-condensed/latin-600";
import "@fontsource/barlow-condensed/latin-700";
import "@fontsource/big-shoulders-stencil-display/latin-800";
import "./ui/styles.css";
import { World } from "./world/world";
import { Game } from "./game";

const canvas = document.getElementById("world") as HTMLCanvasElement;
const ui = document.getElementById("ui") as HTMLElement;

function boot(): void {
  let world: World;
  try {
    world = new World(canvas);
  } catch {
    ui.innerHTML = `<div class="nogl"><h1>BLACK GOLD</h1><p>This experiment needs WebGL, and this browser has it switched off.</p></div>`;
    return;
  }
  const q = new URLSearchParams(location.search);
  const seed = q.get("seed") ?? undefined;
  // "Start a new company" lands straight on a fresh lease; the address is tidied so a reload shows the title.
  const skipTitle = q.has("new");
  if (skipTitle) history.replaceState(null, "", location.pathname);
  const game = new Game(world, ui, seed && /^[0-9a-f]{16}$/.test(seed) ? seed : undefined, { skipTitle });
  addEventListener("resize", () => world.resize());
  let last = performance.now();
  let running = true;
  // Automated checks on software GL raise the cap so a slow frame still moves the world on.
  const clock = { maxDt: 0.05 };
  document.addEventListener("visibilitychange", () => {
    running = !document.hidden;
    last = performance.now();
    if (running) requestAnimationFrame(frame);
  });
  function frame(now: number): void {
    if (!running) return;
    const dt = Math.min(clock.maxDt, (now - last) / 1000);
    world.pace(now - last);
    last = now;
    game.update(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  (window as unknown as { __fh: { world: World; game: Game; clock: { maxDt: number } } }).__fh = { world, game, clock };
}

// Draw the brass plaque only once its typefaces have arrived.
const faces = ['800 50px "Big Shoulders Stencil Display"', '600 26px "Barlow Condensed"', '500 16px "Barlow Condensed"', '700 16px "Barlow Condensed"'];
Promise.race([Promise.all(faces.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]).then(boot, boot);
