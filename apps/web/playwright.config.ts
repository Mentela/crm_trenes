import { defineConfig } from "@playwright/test";

// Puerto propio para los e2e: no choca con `pnpm dev` (5173), con otro worktree que tenga la web levantada
// ni con otros proyectos de la máquina (el 5199 lo usaba uno).
const puerto = Number(process.env.PUERTO_E2E ?? 5741);
const enCI = Boolean(process.env.CI);
// La PWA (T1-68) se prueba sobre el build: el service worker solo existe ahí. Va en el puerto siguiente.
const puertoPwa = puerto + 1;
const PWA = /pwa\.spec\.ts$/;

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
    {
      name: "movil-375",
      testIgnore: PWA,
      use: { browserName: "chromium", viewport: { width: 375, height: 812 }, hasTouch: true },
    },
    {
      name: "escritorio-1280",
      testIgnore: PWA,
      use: { browserName: "chromium", viewport: { width: 1280, height: 800 } },
    },
    {
      name: "pwa-movil-375",
      testMatch: PWA,
      use: {
        browserName: "chromium",
        baseURL: `http://localhost:${puertoPwa}`,
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
    {
      name: "pwa-escritorio-1280",
      testMatch: PWA,
      use: {
        browserName: "chromium",
        baseURL: `http://localhost:${puertoPwa}`,
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: [
    {
      command: `pnpm exec vite --port ${puerto} --strictPort`,
      url: `http://localhost:${puerto}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Build en su propia carpeta (no pisa un dist/ de otro uso) y vista previa con el mismo proxy de /api.
      command: `pnpm exec vite build --outDir dist/e2e --emptyOutDir && pnpm exec vite preview --outDir dist/e2e --port ${puertoPwa} --strictPort`,
      url: `http://localhost:${puertoPwa}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
