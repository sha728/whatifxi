import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: the real web app against the real API and a loaded Postgres.
// They start their own servers on 8010 (API) and 3010 (a production build of the
// web app in .next-e2e), so they don't touch a dev server on 8000/3001.
//   npm run e2e            build, start both, run every test
//   npm run e2e -- --ui    the same, in Playwright's UI
const API_PORT = 8010;
const WEB_PORT = 3010;
export const API_URL = `http://127.0.0.1:${API_PORT}/api/v1`;

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /smoke\.spec\.ts/ },
  ],
  webServer: [
    {
      command: `uv run --directory ../api uvicorn gully_api.main:app --port ${API_PORT}`,
      url: `${API_URL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx next build && npx next start -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      env: { NEXT_DIST_DIR: ".next-e2e", NEXT_PUBLIC_API_URL: API_URL, NEXT_TELEMETRY_DISABLED: "1" },
      reuseExistingServer: !process.env.CI,
      timeout: 600_000,
    },
  ],
});
