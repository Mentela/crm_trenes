// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeStc } from "../db/esquema.ts";
import { crearTareasDeStc, suscriptores, tareas } from "../worker.ts";
import { crearPluginDeStc, type DependenciasDeStc } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDeStc = {
  db: {} as Kysely<TablasDeStc>,
  concesion: { finDeConcesion: "2077-02-28" },
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del sistema conectado, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeStc(dependencias));
    await app.ready();
    const permiso = (accion: string) => JSON.stringify({ accion, recurso: "stc.sistema-conectado" });
    expect(rutas).toEqual([
      `GET /stc/sistemas-conectados ${permiso("leer")}`,
      `POST /stc/sistemas-conectados ${permiso("escribir")}`,
      `GET /stc/sistemas-conectados/avisos ${permiso("leer")}`,
      `GET /stc/sistemas-conectados/:id ${permiso("leer")}`,
      `PATCH /stc/sistemas-conectados/:id ${permiso("escribir")}`,
      `POST /stc/sistemas-conectados/:id/renovaciones ${permiso("escribir")}`,
      `PATCH /stc/sistemas-conectados/:id/renovaciones/:renovacionId ${permiso("escribir")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeStc(dependencias)).not.toBe(crearPluginDeStc(dependencias));
  });

  it("REQ-STC-002: el worker recibe la tarea de avisos de la licencia, con nombre del módulo, y ningún suscriptor", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas.map((t) => [t.nombre, t.cron, t.zonaHoraria])).toEqual([
      ["stc.avisos-de-licencia", "17 6 * * *", "America/Argentina/Buenos_Aires"],
    ]);
  });

  it("REQ-STC-002: con los datos de la concesión arma la misma tarea, con el mismo nombre y horario; una TdP mal escrita falla al armarla", () => {
    const concesion = {
      empresa: "concesionaria",
      lineas: ["belgrano"],
      firmaDelContrato: "2026-11-01",
      tomaDePosesion: "2027-03-01",
    };
    const horario = (lista: typeof tareas) => lista.map((t) => [t.nombre, t.cron, t.zonaHoraria]);
    expect(horario(crearTareasDeStc(concesion))).toEqual(horario(tareas));
    expect(() => crearTareasDeStc({ ...concesion, tomaDePosesion: "2027-03-01T00:00:00-03:00" })).toThrow();
  });
});
