import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:1421", ...devices["Desktop Safari"] },
  webServer: {
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 1421 --strictPort",
    url: "http://127.0.0.1:1421",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
