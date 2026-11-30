// Migraciones del esquema `trafico` (ADR 0002), para los tests de integración del módulo:
// `await migrar(base.pool, [fuenteDeMigracionesTrafico])`. La API y el worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesTrafico: FuenteDeMigraciones = {
  esquema: "trafico",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
