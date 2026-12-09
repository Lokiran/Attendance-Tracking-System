import { defineConfig } from "@playwright/test";

const port = Number(process.env.ATS_BROWSER_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, channel: process.env.ATS_BROWSER_CHANNEL || undefined, trace: "retain-on-failure" },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
  },
});
