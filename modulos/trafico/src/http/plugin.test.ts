// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Almacen } from "@crm/archivos";
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeTrafico } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeTrafico, type DependenciasDeTrafico } from "./index.ts";

// El montaje no toca la base ni el almacén: solo registra las rutas.
const dependencias: DependenciasDeTrafico = { db: {} as Kysely<TablasDeTrafico>, almacen: {} as Almacen };

describe("montaje del módulo", () => {
  it("REQ-TRA-002: la fábrica devuelve un plugin de Fastify con las rutas de la decisión, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeTrafico(dependencias));
    await app.ready();
    const permiso = (accion: string) => JSON.stringify({ accion, recurso: "trafico.decision-de-sistema" });
    const base = "/trafico/decisiones-de-sistema";
    expect(rutas).toEqual([
      `GET ${base} ${permiso("leer")}`,
      `POST ${base} ${permiso("escribir")}`,
      `GET ${base}/:id ${permiso("leer")}`,
      `PATCH ${base}/:id ${permiso("escribir")}`,
      `POST ${base}/:id/comunicaciones ${permiso("escribir")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeTrafico(dependencias)).not.toBe(crearPluginDeTrafico(dependencias));
  });

  it("REQ-TRA-002: el worker recibe la tarea del reloj de la comunicación, con nombre del módulo, y ningún suscriptor", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas.map(({ nombre, cron, zonaHoraria }) => ({ nombre, cron, zonaHoraria }))).toEqual([
      { nombre: "trafico.avisos-de-comunicacion", cron: "23 6 * * *", zonaHoraria: "America/Argentina/Buenos_Aires" },
    ]);
  });
});
