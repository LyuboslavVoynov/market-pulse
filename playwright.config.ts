import { defineConfig, devices } from "@playwright/test";

const origin = "http://127.0.0.1:3027";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: origin,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  webServer: {
    command: "npm run start -- --port 3027",
    url: origin,
    reuseExistingServer: false,
    timeout: 90_000,
    env: {

      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
