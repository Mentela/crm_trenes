// Montaje del módulo: la fábrica del plugin, que `apps/api` registra una sola vez, y las listas del worker.
import type { Almacen } from "@crm/archivos";
import type { Kysely } from "@crm/db";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { TablasDeTrafico } from "../db/esquema.ts";
import { crearTareasDeTrafico, suscriptores, type TareaDeTrafico } from "../worker.ts";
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
      `GET /trafico/avisos-de-comunicacion ${permiso("leer")}`,
    ]);
    await app.close();
  });

  it("REQ-TRA-001: las rutas de la toma de posesión se montan solo con la lectura del acta, cada colección con su recurso y su GET por id", async () => {
    const app = Fastify();
    const rutas: string[] = [];
    app.addHook("onRoute", ({ method, url, config }) => {
      const permiso = config?.permiso as { accion: string; recurso: string } | undefined;
      if (method !== "HEAD") rutas.push(`${method} ${url} ${permiso?.accion} ${permiso?.recurso}`);
    });
    const tomaDePosesion = {
      actaDeLaRed: async () => null,
      concesion: { empresa: "concesionaria", tomaDePosesion: new Date("2027-03-01T00:00:00-03:00") },
    };
    await app.register(crearPluginDeTrafico({ ...dependencias, tomaDePosesion }));
    await app.ready();
    expect(rutas.filter((r) => r.includes("toma"))).toEqual([
      "GET /trafico/tomas-de-posesion leer trafico.toma-de-posesion",
      "GET /trafico/tomas-de-posesion/:id leer trafico.toma-de-posesion",
      "GET /trafico/pedidos-de-toma-de-posesion leer trafico.pedido-de-toma-de-posesion",
      "POST /trafico/pedidos-de-toma-de-posesion escribir trafico.pedido-de-toma-de-posesion",
      "GET /trafico/pedidos-de-toma-de-posesion/:id leer trafico.pedido-de-toma-de-posesion",
      "POST /trafico/pedidos-de-toma-de-posesion/:id/confirmacion escribir trafico.pedido-de-toma-de-posesion",
      "POST /trafico/pedidos-de-toma-de-posesion/:id/descarte escribir trafico.pedido-de-toma-de-posesion",
    ]);
    // T2-05: las circulaciones van con el mismo puerto, en su colección y con su recurso.
    expect(rutas.filter((r) => r.includes("circulacion"))).toEqual([
      "GET /trafico/circulaciones leer trafico.circulacion",
      "POST /trafico/circulaciones escribir trafico.circulacion",
      "GET /trafico/circulaciones/:id leer trafico.circulacion",
      "POST /trafico/circulaciones/:id/informes-del-operador escribir trafico.circulacion",
      "POST /trafico/circulaciones/:id/transiciones escribir trafico.circulacion",
      // T2-88: el listado de fuentes con desfase sale de los pasos de las circulaciones, con su mismo permiso.
      "GET /trafico/circulaciones/desfases leer trafico.circulacion",
    ]);
    // T2-101: la corrección de la hora de un paso, en su propia colección.
    expect(rutas.filter((r) => r.includes("correccion"))).toEqual([
      "GET /trafico/pedidos-de-correccion-de-hora leer trafico.pedido-de-correccion-de-hora",
      "POST /trafico/pedidos-de-correccion-de-hora escribir trafico.pedido-de-correccion-de-hora",
      "GET /trafico/pedidos-de-correccion-de-hora/:id leer trafico.pedido-de-correccion-de-hora",
      "POST /trafico/pedidos-de-correccion-de-hora/:id/confirmacion escribir trafico.pedido-de-correccion-de-hora",
      "POST /trafico/pedidos-de-correccion-de-hora/:id/descarte escribir trafico.pedido-de-correccion-de-hora",
    ]);
    // T2-09: los surcos, en una sola colección con su recurso.
    expect(rutas.filter((r) => r.includes("surco"))).toEqual([
      "GET /trafico/surcos leer trafico.surco",
      "POST /trafico/surcos escribir trafico.surco",
      "GET /trafico/surcos/diagrama leer trafico.surco",
      "GET /trafico/surcos/:id leer trafico.surco",
      "POST /trafico/surcos/:id/versiones escribir trafico.surco",
      "POST /trafico/surcos/:id/aprobacion escribir trafico.surco",
      // T2-118
      "POST /trafico/surcos/:id/descarte escribir trafico.surco",
    ]);
    expect(rutas).toHaveLength(31);
    await app.close();
  });

  it("cada llamada a la fábrica da un plugin nuevo, para montarlo con sus dependencias", () => {
    expect(crearPluginDeTrafico(dependencias)).not.toBe(crearPluginDeTrafico(dependencias));
  });

  const concesion = {
    firmaDelContrato: "2026-11-02",
    tomaDePosesion: "2027-03-01",
    empresa: "concesionaria",
    lineas: ["belgrano", "san-martin", "urquiza"],
  };

  it("REQ-TRA-002: el worker recibe la tarea del reloj de la comunicación, con nombre del módulo, y ningún suscriptor", () => {
    expect(suscriptores).toEqual([]);
    const tareas = crearTareasDeTrafico(concesion);
    expect(tareas.map(({ nombre, cron, zonaHoraria }) => ({ nombre, cron, zonaHoraria }))).toEqual([
      { nombre: "trafico.avisos-de-comunicacion", cron: "23 6 * * *", zonaHoraria: "America/Argentina/Buenos_Aires" },
    ]);
  });

  it("REQ-TRA-002: las tareas armadas con la concesión tienen el nombre y el horario de las de siempre", () => {
    const formaDe = ({ nombre, cron, zonaHoraria }: TareaDeTrafico) => ({ nombre, cron, zonaHoraria });
    expect(crearTareasDeTrafico(concesion).map(formaDe)).toEqual([
      { nombre: "trafico.avisos-de-comunicacion", cron: "23 6 * * *", zonaHoraria: "America/Argentina/Buenos_Aires" },
    ]);
  });

  it.each([
    ["una firma que no existe", { firmaDelContrato: "2026-02-30" }, "firmaDelContrato"],
    ["una TdP con hora", { tomaDePosesion: "2027-03-01T00:00:00-03:00" }, "tomaDePosesion"],
    ["una TdP que no es posterior a la firma", { tomaDePosesion: "2026-11-02" }, "tomaDePosesion"],
    ["sin empresa", { empresa: " " }, "empresa"],
    ["sin líneas", { lineas: [] }, "lineas"],
    ["una línea que no es de la concesión", { lineas: ["belgrano", "roca"] }, "roca"],
  ])("REQ-TRA-002: con %s, las tareas fallan al armarse y no en cada corrida", (_, cambios, nombrado) => {
    expect(() => crearTareasDeTrafico({ ...concesion, ...cambios })).toThrow(nombrado);
  });
});
