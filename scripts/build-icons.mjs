// The app's icons, rasterised from their SVG masters in public/icons with the Chromium Playwright
// already installs: the iOS home-screen icon, and the manifest's icons for installs.
// Run after changing a master: npm run icons
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const OUT = [
  { from: "public/icons/icon.svg", to: "public/apple-touch-icon.png", size: 180 },
  { from: "public/icons/icon.svg", to: "public/icons/icon-192.png", size: 192 },
  { from: "public/icons/icon.svg", to: "public/icons/icon-512.png", size: 512 },
  { from: "public/icons/icon-maskable.svg", to: "public/icons/icon-maskable-512.png", size: 512 },
];

const browser = await chromium.launch();
try {
  for (const { from, to, size } of OUT) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const src = `data:image/svg+xml;base64,${readFileSync(from).toString("base64")}`;
    await page.setContent(`<style>html,body{margin:0}img{display:block}</style><img src="${src}" width="${size}" height="${size}">`);
    await page.locator("img").evaluate((img) => img.decode());
    await page.screenshot({ path: to, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(`${to.padEnd(36)} ${size}×${size}`);
  }
} finally {
  await browser.close();
}
