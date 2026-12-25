// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y lo que registra el worker.
import type { Kysely } from "@crm/db";
import { calendarioAdministrativo } from "@crm/plazos";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeStc } from "../db/esquema.ts";
import { crearTareasDeStc, suscriptores, type TareaDeStc } from "../worker.ts";
import { crearPluginDeStc, type DependenciasDeStc } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDeStc = {
  db: {} as Kysely<TablasDeStc>,
  concesion: { finDeConcesion: "2077-02-28" },
};

const concesion = {
  empresa: "concesionaria",
  lineas: ["belgrano"],
  firmaDelContrato: "2026-11-01",
  tomaDePosesion: "2027-03-01",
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
    expect(crearTareasDeStc(concesion).map((t) => [t.nombre, t.cron, t.zonaHoraria])).toEqual([
      ["stc.avisos-de-licencia", "17 6 * * *", "America/Argentina/Buenos_Aires"],
    ]);
  });

  it("REQ-STC-002: otra concesión, otro reloj y otro calendario arman la misma tarea, con el mismo nombre y horario; una TdP mal escrita falla al armarla", () => {
    const horario = (lista: readonly TareaDeStc[]) => lista.map((t) => [t.nombre, t.cron, t.zonaHoraria]);
    const otra = {
      empresa: "otra-concesionaria",
      lineas: ["san-martin", "urquiza"],
      tomaDePosesion: "2028-06-15",
      reloj: { ahora: () => new Date("2028-06-01T12:00:00-03:00") },
      calendario: calendarioAdministrativo(),
    };
    expect(horario(crearTareasDeStc(otra))).toEqual(horario(crearTareasDeStc(concesion)));
    expect(() => crearTareasDeStc({ ...concesion, tomaDePosesion: "2027-03-01T00:00:00-03:00" })).toThrow();
  });
});
