// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez (T1-61), y las listas del worker,
// que registra `apps/worker` (T1-126). Las rutas y los suscriptores llegan con T1-148 y T1-149.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeExportacion } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeExportacion, type DependenciasDelModuloDeExportacion } from "./index.ts";

// El montaje no toca la base: solo registraría las rutas.
const dependencias: DependenciasDelModuloDeExportacion = { db: {} as Kysely<TablasDeExportacion> };

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify, sin rutas todavía", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      rutas.push(`${ruta.method} ${ruta.url}`);
    });
    await app.register(crearPluginDeExportacion(dependencias));
    await app.ready();
    expect(rutas).toEqual([]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeExportacion(dependencias)).not.toBe(crearPluginDeExportacion(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
