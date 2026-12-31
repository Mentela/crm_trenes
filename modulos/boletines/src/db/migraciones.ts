// Migraciones del esquema `boletines` (ADR 0002). La API y el worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesBoletines: FuenteDeMigraciones = {
  esquema: "boletines",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
