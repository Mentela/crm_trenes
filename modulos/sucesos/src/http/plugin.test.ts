import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeSucesos } from "./index.ts";

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify que se registra sin rutas todavía", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      rutas.push(`${ruta.method} ${ruta.url}`);
    });
    await app.register(crearPluginDeSucesos({}));
    await app.ready();
    expect(rutas).toEqual([]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeSucesos()).not.toBe(crearPluginDeSucesos());
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
