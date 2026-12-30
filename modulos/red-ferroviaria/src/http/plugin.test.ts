import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeRedFerroviaria } from "./index.ts";

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify que se registra sin rutas (empiezan en T1-15)", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      rutas.push(`${ruta.method} ${ruta.url}`);
    });
    await app.register(crearPluginDeRedFerroviaria({}));
    await app.ready();
    expect(rutas).toEqual([]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeRedFerroviaria()).not.toBe(crearPluginDeRedFerroviaria());
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo: la baja por cierre de cruce (T1-41), las precauciones (T2-01) y ninguna tarea", () => {
    expect(suscriptores.map((s) => s.nombre)).toEqual([
      "red-ferroviaria.baja-por-cierre-de-cruce",
      "red-ferroviaria.precauciones-de-boletines",
    ]);
    expect(tareas).toEqual([]);
  });
});
