// Migraciones del esquema `peaje` (ADR 0002), para los tests de integración del módulo. La API y el worker las
// descubren solas (`descubrirFuentes`), después de las de `@crm/red`, de la que depende.
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesPeaje: FuenteDeMigraciones = {
  esquema: "peaje",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
