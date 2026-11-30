// Migraciones del esquema `stc` (ADR 0002), para los tests de integración del módulo:
// `await base.migrar([fuenteDeMigracionesStc])`. La API y el worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesStc: FuenteDeMigraciones = {
  esquema: "stc",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
