// Migraciones del esquema `red`, para que los tests de otros paquetes que ubican cosas por ramal y km lo migren en su
// base efímera: `await migrar(base.pool, [fuenteDeMigracionesRed, ...propias])`.
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesRed: FuenteDeMigraciones = {
  esquema: "red",
  carpeta: path.resolve(import.meta.dirname, "../db/migraciones"),
};
