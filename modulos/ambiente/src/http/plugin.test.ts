// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Almacen } from "@crm/archivos";
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeAmbiente, type DependenciasDeAmbiente } from "./index.ts";

// El montaje no toca la base ni el almacén: solo registra las rutas.
const dependencias: DependenciasDeAmbiente = {
  db: {} as Kysely<TablasDeAmbiente>,
  almacen: {} as Almacen,
  concesion: { tomaDePosesion: new Date("2027-03-01T03:00:00Z"), finDeConcesion: "2077-02-28" },
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas de la línea de base, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeAmbiente(dependencias));
    await app.ready();
    const permiso = (accion: string, recurso: string) => JSON.stringify({ accion, recurso });
    const puntos = "ambiente.punto-linea-base";
    const pasivos = "ambiente.pasivo-linea-base";
    const versiones = "ambiente.version-linea-base";
    expect(rutas).toEqual([
      `GET /ambiente/linea-de-base/puntos ${permiso("leer", puntos)}`,
      `POST /ambiente/linea-de-base/puntos ${permiso("escribir", puntos)}`,
      `GET /ambiente/linea-de-base/puntos/:id ${permiso("leer", puntos)}`,
      `PATCH /ambiente/linea-de-base/puntos/:id ${permiso("escribir", puntos)}`,
      `GET /ambiente/linea-de-base/pasivos ${permiso("leer", pasivos)}`,
      `POST /ambiente/linea-de-base/pasivos ${permiso("escribir", pasivos)}`,
      `GET /ambiente/linea-de-base/pasivos/:id ${permiso("leer", pasivos)}`,
      `PATCH /ambiente/linea-de-base/pasivos/:id ${permiso("escribir", pasivos)}`,
      `GET /ambiente/linea-de-base/pasivos/exportacion ${permiso("leer", pasivos)}`,
      `GET /ambiente/linea-de-base/versiones ${permiso("leer", versiones)}`,
      `POST /ambiente/linea-de-base/versiones ${permiso("escribir", versiones)}`,
      `GET /ambiente/linea-de-base/versiones/:id ${permiso("leer", versiones)}`,
      `POST /ambiente/linea-de-base/versiones/:id/acto-de-la-ac ${permiso("escribir", versiones)}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeAmbiente(dependencias)).not.toBe(crearPluginDeAmbiente(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
