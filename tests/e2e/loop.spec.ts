import { expect, test, type Locator, type Page } from "@playwright/test";

interface WellRecord {
  pad: string; name: string; azi: number; ip: number; onlineHour: number; status: string; cost: number; grossCost: number;
  md: number; days: number; lateralFt: number; payFt: number; trouble: number; bits: number; discovery: boolean; calledByBank: boolean;
}

declare global {
  interface Window {
    __fh: {
      game: {
        autopilot: boolean;
        speed: number;
        drill: { md: number; landed: boolean } | null;
        company: { hours: number; wells: WellRecord[]; book: { cents: number } };
        enterExplore(): void;
      };
      clock: { maxDt: number };
    };
  }
}

async function boot(page: Page, url = "/?seed=a1b2c3d4e5f60718"): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__fh, null, { timeout: 30_000 });
  await page.evaluate(() => { window.__fh.clock.maxDt = 0.35; });
  return errors;
}

/** Every action on the open card must be on screen: nothing to scroll to, nothing cut off. */
async function actionsOnScreen(page: Page): Promise<void> {
  const vp = page.viewportSize()!;
  const btns = page.locator(".sheet.show .actions .btn");
  const n = await btns.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const b = (await btns.nth(i).boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
}

async function toDrilling(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /^Go to Pad/ }).click();
  await page.getByRole("button", { name: /Plan the discovery well/ }).click();
  await expect(page.locator(".planner")).toBeVisible();
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /Rig up and spud/ }).click();
  // The first field note waits for the section to open; the clock is stopped while it shows.
  await expect(page.locator(".tip")).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".tip")).toContainText("Make hole");
}

const press = (l: Locator) => l.click();

test("the whole loop: the discovery well, from lease to first oil and back", async ({ page }) => {
  const errors = await boot(page);
  await toDrilling(page);
  await press(page.locator(".tip .btn.primary"));
  await expect(page.locator(".drillhud .dtop")).toContainText("Caprock Draw");
  await page.evaluate(() => { window.__fh.game.autopilot = true; window.__fh.game.speed = 10; });
  const complete = page.getByRole("button", { name: /Complete and put on pump/ });
  await expect(complete).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".sheet.show h2")).toHaveText("A discovery");
  await expect(page.locator(".sheet.show table.costs")).toBeAttached();
  await actionsOnScreen(page);
  await complete.click();
  await expect(page.locator(".sheet.show h2")).toHaveText("The discovery is paying", { timeout: 120_000 });
  await actionsOnScreen(page);
  await expect(page.locator(".stat").nth(2)).not.toContainText(/^0 BOPD/);
  await expect(page.locator(".stat.credit b")).not.toHaveText("None");
  await page.getByRole("button", { name: /Back to the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Back on the lease/);
  expect(errors).toEqual([]);
});

test("drilling controls answer touch and keys; the menu pauses the rig", async ({ page }) => {
  await boot(page);
  await toDrilling(page);
  await press(page.locator(".tip .btn.ghost")); // skip training
  await expect(page.locator(".tip")).toBeHidden();
  // Freeze the well so the rock can't answer back (a washout resets the mud) mid-assertion.
  await page.evaluate(() => { window.__fh.game.speed = 0; });
  const wob = page.locator(".lever").first();
  const track = wob.locator(".lever-track");
  const box = (await track.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.1);
  await expect(wob.locator(".lever-readout")).toHaveText(/5\d klb/);
  // Rotate / slide is its own big switch; the hub reads the toolface in a driller's words.
  const slide = page.locator(".sw-slide");
  await slide.click();
  await expect(slide).toHaveAttribute("aria-pressed", "true");
  await expect(slide).toHaveText("Sliding");
  await expect(page.locator(".lever").nth(1)).toHaveClass(/disabled/);
  const hub = page.locator(".drillhud .dial-hub");
  await page.getByRole("button", { name: "Toolface 90R", exact: true }).click();
  await expect(hub).toHaveText("90R");
  await page.getByRole("button", { name: /Toolface 15 degrees left/ }).click();
  await expect(hub).toHaveText("75R");
  await page.getByRole("button", { name: "Toolface LS", exact: true }).click();
  await expect(hub).toHaveText("LS");
  // Every console control is at least a thumb wide and tall.
  for (const sel of [".sw-slide", ".sw-rotate", ".mudbtn", ".tfnudge", ".tfpreset", ".btns .btn", ".hudmenu"]) {
    for (const b of await page.locator(sel).all()) {
      const r = (await b.boundingBox())!;
      expect(r.height, sel).toBeGreaterThanOrEqual(44);
      expect(r.width, sel).toBeGreaterThanOrEqual(44);
    }
  }
  await page.locator(".sw-rotate").click();
  await expect(page.locator(".sw-rotate")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("=");
  await expect(page.locator(".mudhead b")).toContainText("→ 9.1");
  await page.locator(".drillhud").getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("Menu");
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /Back to the rig/ }).click();
  await expect(page.locator(".sheet.show")).toHaveCount(0);
});

test("the books and the menu open over the lease and close back to it", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await page.locator(".stat.cash").click();
  await expect(page.locator(".sheet.show h2")).toHaveText("The books");
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /^Back$/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  await page.getByRole("button", { name: /^Menu$/ }).click();
  await page.getByRole("button", { name: /Start a new company/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Leave this company/);
  await page.getByRole("button", { name: /Keep playing/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("Menu");
});

test("a loan past the line: ninety days to cure, then the bank forecloses; a new company starts clean", async ({ page }) => {
  const errors = await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  // A small producing well and a loan far past what it supports.
  await page.evaluate(() => {
    const g = window.__fh.game;
    g.company.wells.push({
      pad: "A", name: "Caprock Draw 14 No. 1H", azi: 90, ip: 30, onlineHour: 0, status: "producing", cost: 1.5e6, grossCost: 1.5e6,
      md: 12000, days: 13, lateralFt: 2000, payFt: 600, trouble: 205_000, bits: 6, discovery: true, calledByBank: false,
    });
    g.company.book.cents = -1_500_000 * 100;
    g.enterExplore();
  });
  await expect(page.locator(".sheet.show h2")).toHaveText("The bank wants its money");
  await actionsOnScreen(page);
  await page.evaluate(() => { window.__fh.clock.maxDt = 1; });
  await page.getByRole("button", { name: /Pump it down/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText("Bankrupt", { timeout: 60_000 });
  await expect(page.locator(".sheet.show")).toContainText("foreclosed");
  await expect(page.locator(".sheet.show")).toContainText("Wells drilled");
  await actionsOnScreen(page);
  await page.getByRole("button", { name: /Start a new company/ }).click();
  await page.waitForFunction(() => !!window.__fh && window.__fh.game.company.wells.length === 0, null, { timeout: 30_000 });
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/, { timeout: 30_000 });
  expect(page.url()).not.toContain("seed=");
  expect(errors).toEqual([]);
});
