import { defineConfig, devices } from "@playwright/test";

// Runs against the production build. Software GL in CI is slow, so the specs drive the
// simulation through the page's test hook rather than waiting out real time.
// The phone project emulates an iPhone 13 (viewport, touch, DPR, user agent) in Chromium: WebKit
// is not installed in this environment, so this is not a Safari test.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:4173", trace: "off" },
  webServer: { command: "npx vite build && npx vite preview --port 4173 --host 127.0.0.1", url: "http://127.0.0.1:4173", reuseExistingServer: true, timeout: 120_000 },
  projects: [
    { name: "iphone-13", use: { ...devices["iPhone 13"], browserName: "chromium", launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader"] } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 }, launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader"] } } },
  ],
});
