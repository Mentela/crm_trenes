// Migraciones del esquema `red_ferroviaria` (ADR 0002 y 0009 §1). La API y el worker las descubren solas
// (`descubrirFuentes` deriva el esquema de la carpeta `red-ferroviaria`), después de las de `@crm/red`, de las que
// depende el paquete. Los tests del módulo migran todo el monorepo con `base.migrar(raiz)`.
import path from "node:path";
import type { FuenteDeMigraciones } from "@crm/db";

export const fuenteDeMigracionesRedFerroviaria: FuenteDeMigraciones = {
  esquema: "red_ferroviaria",
  carpeta: path.resolve(import.meta.dirname, "../../db/migraciones"),
};
