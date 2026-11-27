// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez con sus puertos, y las listas del
// worker que `apps/worker` registra.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeBienes } from "../db/esquema.ts";
import { consultasDeRedEnMemoria } from "../entorno.test-utils.ts";
import { paginas } from "../web/index.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeBienes, type DependenciasDelModuloDeBienes } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDelModuloDeBienes = {
  db: {} as Kysely<TablasDeBienes>,
  consultasDeRed: consultasDeRedEnMemoria().implementacion,
};

describe("montaje del módulo", () => {
  it("REQ-BIE-001: la fábrica recibe { consultasDeRed } y devuelve el plugin con las rutas del maestro y de la importación de los anexos, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeBienes(dependencias));
    await app.ready();
    const permiso = (accion: string) => JSON.stringify({ accion, recurso: "bienes.bien" });
    expect(rutas).toEqual([
      `GET /bienes/inventario ${permiso("leer")}`,
      `POST /bienes/inventario ${permiso("escribir")}`,
      `GET /bienes/inventario/:id ${permiso("leer")}`,
      `GET /bienes/inventario/:id/versiones ${permiso("leer")}`,
      `PATCH /bienes/inventario/:id ${permiso("escribir")}`,
      `POST /bienes/importaciones ${permiso("escribir")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeBienes(dependencias)).not.toBe(crearPluginDeBienes(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, y la web sus páginas, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
    expect(paginas).toEqual([]);
  });
});
