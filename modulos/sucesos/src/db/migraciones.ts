// Migraciones del esquema `sucesos` (ADR 0002), para los tests de integración del módulo:
// `await migrar(base.pool, [fuenteDeMigracionesSucesos])`. La API y el worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesSucesos: FuenteDeMigraciones = {
  esquema: "sucesos",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
