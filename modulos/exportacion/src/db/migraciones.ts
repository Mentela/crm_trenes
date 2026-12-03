// Migraciones del esquema `exportacion` (ADR 0002 y 0016), para los tests de integración del módulo. La API y el
// worker las descubren solas (`descubrirFuentes`).
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesExportacion: FuenteDeMigraciones = {
  esquema: "exportacion",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
