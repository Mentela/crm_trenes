// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez (T1-61), y las listas del worker,
// que registra `apps/worker` (T1-126). Las rutas del pedido llegan con T1-148; la descarga y la tarea de vencimiento,
// con T1-149.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeExportacion } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeExportacion, type DependenciasDelModuloDeExportacion } from "./index.ts";

// El montaje no toca la base ni el almacén: solo registra las rutas.
const dependencias: DependenciasDelModuloDeExportacion = {
  db: {} as Kysely<TablasDeExportacion>,
  almacen: {
    existe: async () => false,
    urlFirmada: async () => "",
  },
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del pedido y la descarga, todas bajo /exportacion", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      rutas.push(`${ruta.method} ${ruta.url}`);
    });
    await app.register(crearPluginDeExportacion(dependencias));
    await app.ready();
    expect(rutas.filter((r) => !r.startsWith("HEAD ")).sort()).toEqual([
      "GET /exportacion/pedidos",
      "GET /exportacion/pedidos/:id",
      "GET /exportacion/pedidos/:id/descarga",
      "POST /exportacion/pedidos",
      "POST /exportacion/pedidos/:id/aprobar",
      "POST /exportacion/pedidos/:id/rechazar",
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeExportacion(dependencias)).not.toBe(crearPluginDeExportacion(dependencias));
  });

  it("el worker recibe las listas de suscriptores (vacía por ahora) y tareas del módulo (el vencimiento, T1-149)", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas.map((t) => t.nombre)).toEqual(["exportacion.vencer-pedidos"]);
  });
});
