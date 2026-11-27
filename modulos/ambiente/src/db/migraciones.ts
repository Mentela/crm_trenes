// Migraciones del esquema `ambiente` (ADR 0002), para los tests de integración del módulo:
// `await migrar(base.pool, [fuenteDeMigracionesRed, fuenteDeMigracionesAmbiente])`. La API y el worker las descubren
// solas (`descubrirFuentes`), después de las de `@crm/red`, de la que depende.
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesAmbiente: FuenteDeMigraciones = {
  esquema: "ambiente",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
