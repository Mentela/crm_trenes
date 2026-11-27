// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDePeaje } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDePeaje, type DependenciasDelModuloDePeaje } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDelModuloDePeaje = { db: {} as Kysely<TablasDePeaje> };

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del peaje máximo, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDePeaje(dependencias));
    await app.ready();
    const permiso = (accion: string) => JSON.stringify({ accion, recurso: "peaje.peaje-maximo" });
    expect(rutas).toEqual([
      `GET /peaje/peaje-maximo ${permiso("leer")}`,
      `POST /peaje/peaje-maximo ${permiso("escribir")}`,
      `GET /peaje/peaje-maximo/vigente ${permiso("leer")}`,
      `GET /peaje/peaje-maximo/:id ${permiso("leer")}`,
      `GET /peaje/unidad-de-penalizacion ${permiso("leer")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDePeaje(dependencias)).not.toBe(crearPluginDePeaje(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
