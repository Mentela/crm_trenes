import { defineConfig } from "vitest/config";

// Un solo runner para todo el monorepo. Los tests de integración usan la base de `docker compose`
// (DATABASE_URL); los e2e van por Playwright y no entran acá.
export default defineConfig({
  test: {
    include: ["{apps,plataforma,modulos}/*/src/**/*.test.ts", "herramientas/**/*.test.mjs"],
    exclude: ["**/node_modules/**", "**/e2e/**"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["plataforma/*/src/**", "modulos/*/src/dominio/**"],
      exclude: ["**/*.test.ts"],
      thresholds: { lines: 80, functions: 80, branches: 75 },
    },
  },
});
