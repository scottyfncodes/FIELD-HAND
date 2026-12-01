import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __fh: { game: { autopilot: boolean; speed: number; drill: { md: number; landed: boolean } | null }; clock: { maxDt: number } };
  }
}

async function boot(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/?seed=a1b2c3d4e5f60718");
  await page.waitForFunction(() => !!window.__fh, null, { timeout: 30_000 });
  await page.evaluate(() => { window.__fh.clock.maxDt = 0.35; });
  return errors;
}

test("the whole loop: lease, plan, drill, complete, produce, back to the lease", async ({ page }) => {
  const errors = await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Caprock Draw Unit/);
  await page.locator(".padlabel").first().click({ force: true });
  await page.getByRole("button", { name: /Plan a well here/ }).click();
  await expect(page.locator(".planner")).toBeVisible();
  await page.getByRole("button", { name: /Rig up and spud/ }).click();
  await expect(page.locator(".intro")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: /Make hole/ }).click();
  await expect(page.locator(".drillhud .dtop")).toContainText("Caprock Draw");
  await page.evaluate(() => { window.__fh.game.autopilot = true; window.__fh.game.speed = 10; });
  const result = page.locator(".sheet.show .btn.primary");
  await expect(result).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".sheet.show table.costs")).toBeVisible();
  await result.click();
  await expect(page.getByRole("button", { name: /Back to the lease/ })).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".stat").nth(1)).not.toContainText(/^0 BOPD/);
  await page.getByRole("button", { name: /Back to the lease/ }).click();
  await expect(page.locator(".sheet.show h2")).toHaveText(/Back on the lease/);
  expect(errors).toEqual([]);
});

test("drilling controls answer touch and keys", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: /Take the lease/ }).click();
  await page.locator(".padlabel").nth(3).click({ force: true });
  await page.getByRole("button", { name: /Plan a well here/ }).click();
  await page.getByRole("button", { name: /Rig up and spud/ }).click();
  await page.getByRole("button", { name: /Make hole/ }).click({ timeout: 120_000 });
  // Freeze the well so the rock can't answer back (a washout resets the mud) mid-assertion.
  await page.evaluate(() => { window.__fh.game.speed = 0; });
  const wob = page.locator(".lever").first();
  const track = wob.locator(".lever-track");
  const box = (await track.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.1);
  await expect(wob.locator(".lever-readout")).toHaveText(/5\d klb/);
  const hub = page.locator(".dial-hub");
  await hub.click();
  await expect(hub).toHaveText("SLIDING");
  await page.keyboard.press("=");
  await expect(page.locator(".mudhead b")).toContainText("→ 9.1");
});
