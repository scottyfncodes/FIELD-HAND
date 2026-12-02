import { expect, test, type Page } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Hook = { game: any; world: any; clock: { maxDt: number } };
declare global {
  // In the page: a shorthand for the test hook (installed by an init script).
  function fh(): Hook;
}

async function boot(page: Page, errors: string[] = []): Promise<string[]> {
  await page.addInitScript(() => { (window as any).fh = () => (window as any).__fh; });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/?seed=a1b2c3d4e5f60718");
  await ready(page);
  return errors;
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as any).__fh, null, { timeout: 30_000 });
  await page.evaluate(() => { (window as any).__fh.clock.maxDt = 0.35; });
}

/** Reload the page, as closing and reopening the app would. */
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await ready(page);
}

async function actionsOnScreen(page: Page): Promise<void> {
  const vp = page.viewportSize()!;
  const btns = page.locator(".sheet.show .actions .btn");
  for (let i = 0; i < (await btns.count()); i++) {
    const b = (await btns.nth(i).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
    expect(b.y).toBeGreaterThanOrEqual(0);
  }
}

const company = (page: Page) => page.evaluate(() => {
  const g = (window as any).__fh.game;
  const c = g.company;
  return { cents: c.book.cents, hours: c.hours, wells: c.wells.length, md: g.drill?.md ?? null, mode: g.mode };
});

test("an interrupted well, its results screen and the discovery's first months all survive a reopen", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone-13", "one long drilling run is enough; the desktop project covers the rest");
  const errors = await boot(page);
  await expect(page.getByRole("button", { name: /Take the lease/ })).toBeVisible();
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await page.getByRole("button", { name: /^Go to Pad/ }).click();
  await page.getByRole("button", { name: /Plan the discovery well/ }).click();
  await page.getByRole("button", { name: /Rig up and spud/ }).click();
  await page.waitForFunction(() => fh().game.mode === "drill" && !fh().game.sectionOpening, null, { timeout: 120_000 });
  await page.evaluate(() => { fh().game.tutor.setEnabled(false); fh().game.tutor.close(); fh().game.autopilot = true; fh().game.speed = 10; });
  await page.waitForFunction(() => fh().game.drill.inc > 30, null, { timeout: 120_000 });
  await page.evaluate(() => { fh().game.speed = 0; fh().game.drill.wob = 0.47; fh().game.drill.mwTarget = 10.7; });
  const before = await page.evaluate(() => {
    const d = fh().game.drill;
    return { md: d.md, inc: d.inc, wob: d.wob, mw: d.mwTarget, cents: fh().game.company.book.cents, path: d.path.length };
  });

  // Mid-curve: close and reopen.
  await reopen(page);
  const resume = page.getByRole("button", { name: /Resume company/ });
  await expect(resume).toBeVisible();
  await expect(resume).toContainText(/drilling No\. 1H at [\d,]+ ft/);
  await resume.click();
  await expect(page.locator(".sheet.show h2")).toHaveText("Back on the rig", { timeout: 60_000 });
  await actionsOnScreen(page);
  const after = await page.evaluate(() => {
    const d = fh().game.drill;
    return { md: d.md, inc: d.inc, wob: d.wob, mw: d.mwTarget, cents: fh().game.company.book.cents, path: d.path.length };
  });
  expect(after).toEqual(before);
  await expect(page.locator(".lever-readout").first()).toHaveText("28 klb");
  // The clock waits for the driller.
  await page.waitForTimeout(800);
  expect((await company(page)).md).toBe(before.md);
  await page.getByRole("button", { name: /Make hole/ }).click();
  await page.evaluate(() => { fh().game.autopilot = true; fh().game.speed = 12; });

  // At TD: the results screen, then close and reopen on it.
  await expect(page.getByRole("button", { name: /Complete and put on pump/ })).toBeVisible({ timeout: 240_000 });
  const ip = await page.locator(".facts dd.big").textContent();
  const atTD = await company(page);
  await reopen(page);
  await expect(page.getByRole("button", { name: /Resume company/ })).toContainText("No. 1H at TD");
  await page.getByRole("button", { name: /Resume company/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("A discovery");
  await expect(page.locator(".facts dd.big")).toHaveText(ip!);
  expect((await company(page)).cents).toBe(atTD.cents);
  await actionsOnScreen(page);

  // Complete; reopen in the middle of the first months, then on the card that ends them.
  await page.evaluate(() => { fh().clock.maxDt = 0.02; });
  await page.getByRole("button", { name: /Complete and put on pump/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("First oil", { timeout: 60_000 });
  await page.waitForFunction(() => fh().game.ffwd && fh().game.ffwd.left < 24 * 58, null, { timeout: 30_000 });
  const midWait = await page.evaluate(() => ({ left: fh().game.ffwd.left, hours: fh().game.company.hours }));
  expect(midWait.left).toBeGreaterThan(0);
  await reopen(page);
  const resumed = await page.evaluate(() => fh().game.company.hours);
  expect(resumed).toBeLessThanOrEqual(midWait.hours + 1e-6);
  await page.getByRole("button", { name: /Resume company/ }).click();
  expect(await page.evaluate(() => fh().game.ffwd?.after.then)).toBe("graduation");
  await expect(page.locator(".sheet.show h2")).toHaveText("The discovery is paying", { timeout: 60_000 });
  const paying = await company(page);
  expect(paying.wells).toBe(1);
  await reopen(page);
  await page.getByRole("button", { name: /Resume company/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("The discovery is paying");
  expect((await company(page)).cents).toBe(paying.cents);
  expect(await page.evaluate(() => !!fh().world.pads.get(fh().game.company.wells[0].pad).jack)).toBe(true);
  await page.getByRole("button", { name: /Back to the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("Back on the lease");
  expect(errors).toEqual([]);
});

test("debt, producing wells and a spell of pumping survive a reopen", async ({ page }) => {
  const errors = await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await page.evaluate(() => {
    const g = fh().game;
    g.company.wells.push(
      { pad: "A", name: "Caprock Draw 14 No. 1H", azi: 90, ip: 240, onlineHour: 0, status: "producing", cost: 1.47e6, grossCost: 1.2e6, md: 13000, days: 9, lateralFt: 3000, payFt: 2400, trouble: 0, bits: 2, discovery: true, calledByBank: false },
      { pad: "B", name: "Caprock Draw 14 No. 2H", azi: 90, ip: 0, onlineHour: 900, status: "plugged", cost: 1.3e6, grossCost: 1.3e6, md: 9100, days: 11, lateralFt: 200, payFt: 0, trouble: 45000, bits: 4, discovery: false, calledByBank: true },
    );
    g.company.book.cents = -250_000 * 100;
    g.company.hours = 2400;
    g.enterExplore();
  });
  await expect(page.locator(".sheet.show h2")).toHaveText("The account is thin");
  const thin = await company(page);
  await reopen(page);
  await expect(page.getByRole("button", { name: /Resume company/ })).toContainText("2 wells");
  await page.getByRole("button", { name: /Resume company/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("The account is thin");
  expect(await company(page)).toMatchObject({ cents: thin.cents, hours: thin.hours, wells: 2 });
  await expect(page.locator(".stat.cash b")).toHaveText("−$250,000");
  expect(await page.evaluate(() => [!!fh().world.pads.get("A").jack, !!fh().world.pads.get("B").plugged, fh().world.battery?.group.scale.x])).toEqual([true, true, 1]);
  // Pump, and close the app halfway through.
  await page.evaluate(() => { fh().clock.maxDt = 0.05; });
  await page.getByRole("button", { name: /Let the wells pump/ }).click();
  await page.waitForFunction(() => fh().game.ffwd && fh().game.ffwd.left < 24 * 70, null, { timeout: 30_000 });
  const mid = await company(page);
  await reopen(page);
  await page.getByRole("button", { name: /Resume company/ }).click();
  const back = await company(page);
  expect(back.hours).toBeGreaterThanOrEqual(mid.hours - 1e-6);
  expect(back.hours).toBeLessThan(thin.hours + 24 * 91);
  await page.waitForFunction(() => fh().game.mode === "explore", null, { timeout: 30_000 });
  const done = await company(page);
  expect(done.hours).toBeCloseTo(thin.hours + 24 * 91, 3);
  expect(done.cents).toBeGreaterThan(thin.cents);
  expect(errors).toEqual([]);
});

test("a finished campaign keeps its results; a new company starts clean", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await page.evaluate(() => {
    const g = fh().game;
    for (const [i, p] of ["A", "B", "C", "D"].entries()) {
      g.company.wells.push({ pad: p, name: `Caprock Draw 14 No. ${i + 1}H`, azi: 90, ip: 300, onlineHour: 0, status: "producing", cost: 1.4e6, grossCost: 1.4e6, md: 13000, days: 8, lateralFt: 4000, payFt: 3600, trouble: 0, bits: 2, discovery: i === 0, calledByBank: false });
    }
    g.company.book.cents = 400_000 * 100;
    g.enterExplore();
  });
  await expect(page.locator(".sheet.show h2")).toHaveText(/drilled up/);
  const title = await page.locator(".sheet.show h2").textContent();
  await reopen(page);
  await expect(page.getByRole("button", { name: /Take a new lease/ })).toBeVisible();
  await page.getByRole("button", { name: /last company's results/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(title!);
  await expect(page.locator(".sheet.show")).toContainText("Wells drilled");
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /Start a new company/ }).click();
  await page.waitForFunction(() => !!(window as any).__fh && (window as any).__fh.game.company.wells.length === 0, null, { timeout: 30_000 });
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  await reopen(page);
  // The new company's save, not the old one's results.
  await expect(page.getByRole("button", { name: /Resume company/ })).toContainText("0 wells");
});

test("a damaged save falls back to its backup, or says plainly it can't be read", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  // The main copy torn mid-write; the backup is fine.
  await page.evaluate(() => { const s = localStorage.getItem("fh-save")!; localStorage.setItem("fh-save", s.slice(0, s.length / 2)); fh().game.saveOff = true; });
  await reopen(page);
  await expect(page.getByRole("button", { name: /Resume company/ })).toBeVisible();
  await expect(page.locator(".title-note")).toContainText("backup");
  // Both copies ruined.
  await page.evaluate(() => { localStorage.setItem("fh-save", "garbage"); localStorage.setItem("fh-save-backup", '{"app":"field-hand","v":1,"sum":"0","data":"{}"}'); });
  await reopen(page);
  await expect(page.locator(".title-note")).toContainText("could not be read");
  await expect(page.getByRole("button", { name: /Take the lease/ })).toBeVisible();
});

test("a save from a newer version is kept as it was", async ({ page }) => {
  await boot(page);
  const raw = JSON.stringify({ app: "field-hand", v: 99, t: 0, sum: "00000000", data: "{}" });
  await page.evaluate((r) => { localStorage.setItem("fh-save", r); }, raw);
  await reopen(page);
  await expect(page.locator(".title-note")).toContainText("newer version");
  // Nothing on the title overwrites it, not even leaving the page.
  await reopen(page);
  expect(await page.evaluate(() => localStorage.getItem("fh-save"))).toBe(raw);
  await page.getByRole("button", { name: /Take a new lease anyway/ }).click();
  await expect(page.locator(".title-note")).toContainText("will be replaced");
  await page.getByRole("button", { name: /Start a new company/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("fh-save")!).v)).toBe(1);
});

test("two tabs: the one that falls behind stops saving and can't wipe the other's company", async ({ page, context }) => {
  await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  // A second tab resumes the same company and moves it on.
  const b = await context.newPage();
  await b.addInitScript(() => { (window as any).fh = () => (window as any).__fh; });
  await b.goto("/?seed=a1b2c3d4e5f60718");
  await ready(b);
  await b.getByRole("button", { name: /Resume company/ }).click();
  await expect(b.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  await b.evaluate(() => { fh().game.company.hours = 500; fh().game.persist(); });
  const bSave = await b.evaluate(() => localStorage.getItem("fh-save"));
  // The first tab, behind, tries to save: it stops and says so.
  await page.evaluate(() => { fh().game.company.hours = 9; fh().game.persist(); });
  await expect(page.locator(".toast")).toContainText("another tab");
  expect(await page.evaluate(() => localStorage.getItem("fh-save"))).toBe(bSave);
  // Nor can it clear the other tab's company by starting a new one: it goes to the title instead.
  await page.evaluate(() => fh().game.restart(false));
  await ready(page);
  await expect(page.getByRole("button", { name: /Resume company/ })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("fh-save"))).toBe(bSave);
});
