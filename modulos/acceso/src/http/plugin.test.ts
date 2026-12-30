// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { suscriptores, tareas } from "../worker.ts";
import { crearPluginDeAcceso, type DependenciasDelModuloDeAcceso } from "./index.ts";

// El montaje no toca la base: solo registra las rutas.
const dependencias: DependenciasDelModuloDeAcceso = {
  db: {} as Kysely<TablasDeAcceso>,
  concesion: {
    empresa: "concesionaria",
    tomaDePosesion: new Date("2027-03-01T03:00:00Z"),
    finDeConcesion: "2077-02-28",
  },
};

describe("montaje del módulo", () => {
  it("la fábrica devuelve un plugin de Fastify con las rutas del acceso abierto, cada una con su permiso", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", (ruta) => {
      if (ruta.method !== "HEAD") rutas.push(`${ruta.method} ${ruta.url} ${JSON.stringify(ruta.config?.permiso)}`);
    });
    await app.register(crearPluginDeAcceso(dependencias));
    await app.ready();
    const permiso = (accion: string, recurso: string) => JSON.stringify({ accion, recurso });
    const [ope, sol, cnv] = ["acceso.operador", "acceso.solicitud", "acceso.convenio"];
    expect(rutas).toEqual([
      `GET /acceso/operadores ${permiso("leer", ope)}`,
      `POST /acceso/operadores ${permiso("escribir", ope)}`,
      `GET /acceso/operadores/:id ${permiso("leer", ope)}`,
      `POST /acceso/operadores/:id/confirmacion ${permiso("escribir", ope)}`,
      `POST /acceso/operadores/:id/vinculacion ${permiso("escribir", ope)}`,
      `GET /acceso/solicitudes ${permiso("leer", sol)}`,
      `POST /acceso/solicitudes ${permiso("escribir", sol)}`,
      `GET /acceso/solicitudes/:id ${permiso("leer", sol)}`,
      `POST /acceso/solicitudes/:id/aprobacion ${permiso("escribir", sol)}`,
      `POST /acceso/solicitudes/:id/rechazo ${permiso("escribir", sol)}`,
      `GET /acceso/convenios ${permiso("leer", cnv)}`,
      `POST /acceso/convenios ${permiso("escribir", cnv)}`,
      `GET /acceso/convenios/:id ${permiso("leer", cnv)}`,
      `POST /acceso/convenios/:id/adendas ${permiso("escribir", cnv)}`,
      ...(
        [
          ["/acceso/procedimiento/versiones", "acceso.procedimiento"],
          ["/acceso/convenio-modelo/versiones", "acceso.convenio-modelo"],
        ] as const
      ).flatMap(([ruta, recurso]) => [
        `GET ${ruta} ${permiso("leer", recurso)}`,
        `POST ${ruta} ${permiso("escribir", recurso)}`,
        `GET ${ruta}/:id ${permiso("leer", recurso)}`,
        `POST ${ruta}/:id/presentacion ${permiso("escribir", recurso)}`,
        `POST ${ruta}/:id/aprobacion ${permiso("escribir", recurso)}`,
        `POST ${ruta}/:id/respuesta ${permiso("escribir", recurso)}`,
      ]),
      `GET /acceso/pendientes-de-transicion ${permiso("leer", "acceso.transicion")}`,
      `GET /acceso/criterios-de-asignacion ${permiso("leer", "acceso.criterios-de-asignacion")}`,
      `POST /acceso/criterios-de-asignacion ${permiso("escribir", "acceso.criterios-de-asignacion")}`,
      `GET /acceso/criterios-de-asignacion/:id ${permiso("leer", "acceso.criterios-de-asignacion")}`,
      `POST /acceso/criterios-de-asignacion/:id/publicacion ${permiso("escribir", "acceso.criterios-de-asignacion")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeAcceso(dependencias)).not.toBe(crearPluginDeAcceso(dependencias));
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
