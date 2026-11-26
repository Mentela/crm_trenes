import { fileURLToPath } from "node:url";
import type { FuenteDeMigraciones } from "@crm/db";

/** Migraciones del esquema `red`, para los tests de otros paquetes que guardan ubicaciones por ramal y km. */
export const fuenteDeMigracionesRed: FuenteDeMigraciones = {
  esquema: "red",
  carpeta: fileURLToPath(new URL("../db/migraciones/", import.meta.url)),
};
