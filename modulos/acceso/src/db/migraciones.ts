// Migraciones del esquema `acceso` (ADR 0002), para los tests de integración del módulo:
// `await migrar(base.pool, [fuenteDeMigracionesAcceso])`. La API y el worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesAcceso: FuenteDeMigraciones = {
  esquema: "acceso",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
