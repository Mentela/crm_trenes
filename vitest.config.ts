import { defineConfig } from "vitest/config";

// Un solo runner para todo el monorepo. Corre todo *.test.{ts,tsx} de apps, plataforma y módulos (lo mismo
// que cuenta `pnpm trazabilidad`). Los tests de integración usan la base de `docker compose` (DATABASE_URL);
// los e2e (e2e/**/*.spec.ts) van por Playwright.
export default defineConfig({
  test: {
    include: ["{apps,plataforma,modulos}/**/*.test.{ts,tsx}", "herramientas/**/*.test.mjs"],
    exclude: ["**/node_modules/**", "**/e2e/**", "**/dist/**"],
    environment: "node",
    // Sin DATABASE_URL en el entorno, la base de `pnpm infra` (CI y los agentes pasan la suya).
    env: { DATABASE_URL: process.env.DATABASE_URL ?? "postgres://crm:crm@localhost:5432/crm" },
    coverage: {
      provider: "v8",
      include: ["plataforma/*/src/**", "modulos/*/src/dominio/**"],
      exclude: ["**/*.test.ts", "**/index.ts"],
      // Por archivo: un módulo bien cubierto no tapa a otro sin tests (ADR 0006).
      thresholds: { perFile: true, lines: 80, functions: 80, statements: 80, branches: 75 },
    },
  },
});
