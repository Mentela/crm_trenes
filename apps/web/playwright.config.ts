import { defineConfig } from "@playwright/test";

// Puerto propio para los e2e: no choca con `pnpm dev` (5173), con otro worktree que tenga la web levantada
// ni con otros proyectos de la máquina (el 5199 lo usaba uno).
const puerto = Number(process.env.PUERTO_E2E ?? 5741);
const enCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: enCI,
  retries: enCI ? 1 : 0,
  reporter: enCI ? [["line"], ["html", { open: "never" }]] : "line",
  use: {
    baseURL: `http://localhost:${puerto}`,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Los dos anchos que exige ADR 0005: teléfono y escritorio.
  projects: [
    { name: "movil-375", use: { browserName: "chromium", viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: "escritorio-1280", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `pnpm exec vite --port ${puerto} --strictPort`,
    url: `http://localhost:${puerto}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
