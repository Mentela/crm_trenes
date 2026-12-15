// Alcance por ramal de los subcontratistas en la API real (ADR 0009 §4, T1-84): composicion.ts arma la implementación
// de red ferroviaria (`crearAsignacionesDeRed`) y la app se la inyecta al plugin de identidad. La app se arma como en el
// arranque (`crearApp` + `componerModulos` + `componerAsignacionesDeRed`) contra una base efímera migrada, atendiendo
// con la credencial de la aplicación (crm_app, ADR 0011); nunca mocks de la base.
import { crearPool, sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerAsignacionesDeRed, componerModulos } from "./composicion.ts";
import { type ConfiguracionDeLosModulos, leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

/**
 * Subcontratista de ramal (contrato 21.1 y 21.2) cuyo token le da dos ramales de la línea Belgrano; la red solo le
 * asigna el mantenimiento del C-3. Los ramales van con el código de la red (`c3`), no con el del realm de ejemplo.
 */
const VIA_NORTE: Usuario = {
  ...USUARIOS_DE_EJEMPLO.subcontratista,
  alcance: { empresas: ["via-norte", "concesionaria"], lineas: ["belgrano"], ramales: ["c3", "c14"] },
};

/** El responsable de la red rige desde este día (fecha civil argentina). */
const ASIGNADO_DESDE = "2027-06-01";

let base: BaseDePrueba;
let configuracion: ConfiguracionDeLosModulos;
let emitir: (usuario: Usuario) => Promise<string>;
let verificar: Awaited<ReturnType<typeof identidadDePrueba>>["verificar"];
const abiertas: FastifyInstance[] = [];

/** Dos ramales del anexo I de Belgrano y el mantenimiento del C-3 asignado a via-norte, como los guarda el módulo. */
async function cargarRed() {
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    await darDeAltaRamal(trx, { id: "c14", linea: "belgrano", nombre: "Ramal C-14" });
  });
  for (const [ramal, fila] of [
    ["c3", 1],
    ["c14", 2],
  ] as const) {
    await sql`
      insert into red_ferroviaria.tramos
        (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
      values ('belgrano', ${ramal}, 0, 100, 'anexo-i', 'belgrano', 30, ${fila}, '2024-01-01')`.execute(base.db);
  }
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, autor, retroactivo)
    values ('responsable/nuevo', 'alta', ${ASIGNADO_DESDE}, 'Contrato de subcontratación 7/2027', '2027-05-20',
            'usuario:prueba', false)
    returning id::text as id`.execute(base.db);
  await sql`
    insert into red_ferroviaria.responsables
      (linea, ramal, km_desde, km_hasta, funcion, empresa, tipo, autorizacion_acto, autorizacion_fecha, cambio_id,
       vigente_desde)
    values ('belgrano', 'c3', 0, 100, 'mantenimiento', 'via-norte', 'subcontratista', 'Resolución MT 31/2027',
            '2027-05-15', ${rows[0]?.id}::bigint, ${ASIGNADO_DESDE})`.execute(base.db);
}

/** La app como en el arranque, con las asignaciones de red armadas por composicion.ts sobre `pool`. */
async function appCon(asignaciones: Parameters<typeof crearApp>[0]["asignacionesDeRed"]) {
  const app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion }),
    asignacionesDeRed: asignaciones,
  });
  abiertas.push(app);
  await app.ready();
  return app;
}

async function pedir(app: FastifyInstance, usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: object) {
  return app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await emitir(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

/** Los ramales de los bienes que el usuario ve en el inventario. */
async function ramalesDelInventario(app: FastifyInstance, usuario: Usuario) {
  const respuesta = await pedir(app, usuario, "GET", "/bienes/inventario");
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return (respuesta.json().bienes as { ramal: string | null }[]).map((b) => b.ramal).sort();
}

beforeAll(async () => {
  base = await baseMigrada();
  await cargarRed();
  configuracion = leerConfiguracionDeLosModulos({});
  const identidad = await identidadDePrueba();
  verificar = identidad.verificar;
  emitir = (usuario) => identidad.emisor.tokenDe(usuario);
  // El concesionario da de alta un bien en cada ramal (por ramal y km, dentro del anexo I).
  const app = await appCon(undefined);
  for (const ramal of ["c3", "c14"]) {
    const alta = await pedir(app, USUARIOS_DE_EJEMPLO.concesionario, "POST", "/bienes/inventario", {
      clase: "transferido",
      linea: "belgrano",
      tipo: "otro",
      descripcion: `Galpón del ramal ${ramal}`,
      ramal,
      km: 5,
    });
    expect(alta.statusCode, alta.body).toBe(201);
  }
}, 60_000);

afterAll(async () => {
  for (const app of abiertas) await app.close();
  await base?.cerrar();
});

describe("alcance por ramal de los subcontratistas en la API (ADR 0009 §4)", () => {
  it("REQ-RED-006: sin las asignaciones de red, el subcontratista ve todos los ramales de su token", async () => {
    const app = await appCon(undefined);
    expect(await ramalesDelInventario(app, VIA_NORTE)).toEqual(["c14", "c3"]);
  });

  it("REQ-RED-006: con las asignaciones de red inyectadas, un subcontratista de ramal ve solo los ramales que le asigna la red", async () => {
    const app = await appCon(
      componerAsignacionesDeRed({ pool: base.poolApp, configuracion, reloj: relojFijo("2027-06-10T15:00:00Z") }),
    );
    expect(await ramalesDelInventario(app, VIA_NORTE)).toEqual(["c3"]);
    // La red solo achica el alcance de los subcontratistas: el concesionario sigue viendo los dos ramales.
    expect(await ramalesDelInventario(app, USUARIOS_DE_EJEMPLO.concesionario)).toEqual(["c14", "c3"]);
  });

  it("REQ-RED-006: la fecha de vigencia de la consulta es el día de la Argentina, no el de UTC", async () => {
    // 2027-06-01T01:00Z es todavía el 31 de mayo a las 22 h en la Argentina: la asignación aún no rige.
    const antes = await appCon(
      componerAsignacionesDeRed({ pool: base.poolApp, configuracion, reloj: relojFijo("2027-06-01T01:00:00Z") }),
    );
    expect(await ramalesDelInventario(antes, VIA_NORTE)).toEqual([]);
    // A las 0 h del 1 de junio en la Argentina (3 h UTC) ya rige.
    const desde = await appCon(
      componerAsignacionesDeRed({ pool: base.poolApp, configuracion, reloj: relojFijo("2027-06-01T03:00:00Z") }),
    );
    expect(await ramalesDelInventario(desde, VIA_NORTE)).toEqual(["c3"]);
  });

  it("REQ-RED-006: si la consulta a la red falla, el subcontratista no ve nada (se niega, nunca se abre)", async () => {
    // Un pool que ya no conecta: la consulta de la implementación real falla.
    const caido = crearPool({ url: base.urlApp, max: 1 });
    await caido.end();
    const app = await appCon(
      componerAsignacionesDeRed({ pool: caido, configuracion, reloj: relojFijo("2027-06-10T15:00:00Z") }),
    );
    expect(await ramalesDelInventario(app, VIA_NORTE)).toEqual([]);
    expect(await ramalesDelInventario(app, USUARIOS_DE_EJEMPLO.concesionario)).toEqual(["c14", "c3"]);
  });

  it("REQ-RED-006: la empresa concesionaria la toma de la configuración de la concesión", async () => {
    // Un subcontratista de la propia concesionaria (sin asignaciones): la red le asigna los ramales por defecto.
    const propio: Usuario = {
      ...VIA_NORTE,
      empresa: "concesionaria",
      alcance: { empresas: ["concesionaria"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    };
    const app = await appCon(
      componerAsignacionesDeRed({ pool: base.poolApp, configuracion, reloj: relojFijo("2027-06-10T15:00:00Z") }),
    );
    // C-14 queda entero del concesionario; en C-3 mantiene via-norte pero la circulación sigue siendo suya.
    expect(await ramalesDelInventario(app, propio)).toEqual(["c14", "c3"]);
    const otraEmpresa = await appCon(
      componerAsignacionesDeRed({
        pool: base.poolApp,
        configuracion: leerConfiguracionDeLosModulos({ CONCESION_EMPRESA: "otra-concesionaria" }),
        reloj: relojFijo("2027-06-10T15:00:00Z"),
      }),
    );
    expect(await ramalesDelInventario(otraEmpresa, propio)).toEqual([]);
  });
});
