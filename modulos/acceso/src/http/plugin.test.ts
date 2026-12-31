// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { crearSuscriptoresDeAcceso, crearTareasDeAcceso, suscriptores, tareas } from "../worker.ts";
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
    const [evi, uni] = ["acceso.evidencia", "acceso.unidad"];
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
      `GET /acceso/operadores/:id/aptitud ${permiso("leer", ope)}`,
      `GET /acceso/operadores/:id/formacion ${permiso("leer", ope)}`,
      `POST /acceso/operadores/:id/evidencias ${permiso("escribir", evi)}`,
      `POST /acceso/material-rodante/:id/evidencias ${permiso("escribir", evi)}`,
      `GET /acceso/evidencias ${permiso("leer", evi)}`,
      `GET /acceso/evidencias/:id ${permiso("leer", evi)}`,
      `GET /acceso/evidencias/:id/archivo ${permiso("leer", evi)}`,
      `POST /acceso/evidencias/:id/archivo/lecturas ${JSON.stringify({ rol: "datos_reservados", accion: "leer", recurso: evi })}`,
      `POST /acceso/evidencias/:id/resolucion ${permiso("escribir", evi)}`,
      `POST /acceso/evidencias/:id/revocacion ${permiso("escribir", evi)}`,
      `GET /acceso/acreditaciones ${permiso("leer", "acceso.acreditacion")}`,
      `POST /acceso/acreditaciones ${permiso("escribir", "acceso.acreditacion")}`,
      `POST /acceso/acreditaciones/:id/retiro ${permiso("escribir", "acceso.acreditacion")}`,
      `GET /acceso/material-rodante ${permiso("leer", uni)}`,
      `POST /acceso/material-rodante ${permiso("escribir", uni)}`,
      `GET /acceso/material-rodante/:id ${permiso("leer", uni)}`,
      `POST /acceso/material-rodante/:id/correccion ${permiso("escribir", uni)}`,
      `POST /acceso/material-rodante/:id/mediciones ${permiso("escribir", uni)}`,
      `GET /acceso/diametros-minimos ${permiso("leer", "acceso.diametro-minimo")}`,
      `POST /acceso/diametros-minimos ${permiso("escribir", "acceso.diametro-minimo")}`,
    ]);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeAcceso(dependencias)).not.toBe(crearPluginDeAcceso(dependencias));
  });

  it("REQ-ACC-020 y REQ-ACC-021: con el tope del almacén, solo las rutas que reciben una evidencia admiten un cuerpo más grande", async () => {
    const conCuerpoGrande = async (deps: DependenciasDelModuloDeAcceso) => {
      const app = Fastify();
      const rutas: string[] = [];
      app.addHook("onRoute", (ruta) => {
        if ((ruta.bodyLimit ?? 0) > 1024 * 1024) rutas.push(`${ruta.url} ${ruta.bodyLimit}`);
      });
      await app.register(crearPluginDeAcceso(deps));
      await app.close();
      return rutas;
    };
    const limite = 4_000_000 + 64 * 1024;
    expect(await conCuerpoGrande({ ...dependencias, tamanoMaximoDeArchivo: 3_000_000 })).toEqual([
      `/acceso/operadores/:id/evidencias ${limite}`,
      `/acceso/material-rodante/:id/evidencias ${limite}`,
    ]);
    expect(await conCuerpoGrande(dependencias)).toEqual([]);
  });

  it("REQ-ACC-020 y REQ-ACC-021: con la concesión, la app arma la tarea de los vencimientos y el suscriptor de STC", () => {
    const { concesion } = dependencias;
    expect(crearTareasDeAcceso({ concesion })).toMatchObject([
      {
        nombre: "acceso.fiscalizacion-de-operadores",
        cron: "5 * * * *",
        zonaHoraria: "America/Argentina/Buenos_Aires",
      },
    ]);
    expect(crearSuscriptoresDeAcceso({ concesion })).toMatchObject([
      { nombre: "acceso.compatibilidad-desde-stc", tipos: ["stc.terminal.compatibilidad"] },
    ]);
  });

  it("el worker recibe las listas de suscriptores y tareas del módulo, vacías por ahora", () => {
    expect(suscriptores).toEqual([]);
    expect(tareas).toEqual([]);
  });
});
