// Red ferroviaria montada en la API real (T1-99): registro.ts le pasa la base y la toma de posesión, y composicion.ts
// arma `ConsultasDeRed` con la toma de posesión y la empresa de la configuración de la concesión. La app se arma como
// en el arranque (`crearApp` + `componerModulos`) contra una base efímera migrada con todo el monorepo; nunca mocks.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos, fechaCivilDeLaTomaDePosesion } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

/**
 * Una concesión distinta de la de desarrollo: la empresa no es la que el módulo usa por omisión, y la toma de posesión
 * es a las 22 h del 31 de diciembre en Argentina, que en UTC ya es 1 de enero. Si la API tomara la fecha UTC, la
 * clase exigida regiría un día tarde (técnico 26.2.6: dos años desde la TdP).
 */
const ENTORNO = {
  CONCESION_EMPRESA: "trenes-del-litoral",
  CONCESION_TOMA_DE_POSESION: "2024-12-31T22:00:00-03:00",
};

let base: BaseDePrueba;
let app: FastifyInstance;
let autorizacion: { authorization: string };

/** Un tramo del anexo I y un segmento de clase de vía con exigida distinta de la recibida, cargados como los guarda el módulo. */
async function cargarRed() {
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
  });
  await sql`
    insert into red_ferroviaria.tramos
      (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
    values ('urquiza', 'u-troncal', 200, 290, 'anexo-i', 'urquiza', 22, 1, '2024-01-01')`.execute(base.db);
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, autor, retroactivo)
    values ('segmento-de-capa/nuevo', 'alta', '2024-01-01', 'Técnico anexo III', '2024-01-01', 'usuario:prueba', false)
    returning id::text as id`.execute(base.db);
  await sql`
    insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde)
    values ('urquiza', 'u-troncal', 'clase', 200, 290, ${JSON.stringify({ recibida: "II", actual: "II", exigida: "III" })}::jsonb,
            ${rows[0]?.id}::bigint, '2024-01-01')`.execute(base.db);
}

beforeAll(async () => {
  base = await baseMigrada();
  await cargarRed();
  const { verificar, emisor } = await identidadDePrueba();
  autorizacion = { authorization: `Bearer ${await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario)}` };
  app = crearApp({
    db: base.db,
    verificar,
    modulos: componerModulos({ pool: base.pool, configuracion: leerConfiguracionDeLosModulos(ENTORNO) }),
  });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

async function ok(url: string) {
  const respuesta = await app.inject({ method: "GET", url, headers: autorizacion });
  expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(200);
  return respuesta.json();
}

const ficha = (fecha: string) => ok(`/red/ficha?fecha=${fecha}&ramal=u-troncal&km=250`);

describe("red ferroviaria en la API (T1-99)", () => {
  it("registro.ts monta las rutas de la red con la base: ramales, tramos y ficha responden con el token", async () => {
    const sinToken = await app.inject({ method: "GET", url: "/red/ramales" });
    expect(sinToken.statusCode).toBe(401);
    expect((await ok("/red/ramales")).lineas).toEqual([
      expect.objectContaining({ codigo: "urquiza", ramales: [expect.objectContaining({ id: "u-troncal" })] }),
    ]);
    expect((await ok("/red/tramos?fecha=2026-03-01")).tramos).toEqual([
      expect.objectContaining({ ramal: "u-troncal", kmDesde: 200, kmHasta: 290 }),
    ]);
    expect(await ficha("2026-03-01")).toMatchObject({ ramal: "u-troncal", km: 250, dentro: true });
  });

  it("la ficha calcula la clase meta con la toma de posesión de la concesión: pasado el plazo, la exigida", async () => {
    // Técnico 26.2.6: dos años desde la TdP (31/12/2024 en Argentina) rige la recibida; después, la exigida.
    const antes = await ficha("2026-12-30");
    expect(antes.clase[0].meta).toEqual({ meta: "II", criterio: "recibida-hasta-el-plazo", obra: null });
    const despues = await ficha("2026-12-31");
    expect(despues.clase[0].meta).toEqual({ meta: "III", criterio: "exigida", obra: null });
  });

  it("el responsable por defecto de cada km es la empresa concesionaria de la configuración", async () => {
    const { responsables } = await ficha("2026-03-01");
    expect(responsables.mantenimiento).toMatchObject({ porDefecto: true, empresa: ENTORNO.CONCESION_EMPRESA });
    expect(responsables.circulacion).toMatchObject({ porDefecto: true, empresa: ENTORNO.CONCESION_EMPRESA });
  });
});

describe("fechaCivilDeLaTomaDePosesion", () => {
  it("toma la fecha civil en Argentina, no la de UTC", () => {
    expect(fechaCivilDeLaTomaDePosesion(new Date("2024-12-31T22:00:00-03:00"))).toBe("2024-12-31");
    expect(fechaCivilDeLaTomaDePosesion(new Date("2027-03-01T00:00:00-03:00"))).toBe("2027-03-01");
    expect(fechaCivilDeLaTomaDePosesion(new Date("2027-03-01T02:30:00Z"))).toBe("2027-02-28");
  });
});

describe("la API y el worker comparten la empresa concesionaria (T1-99)", () => {
  // Un test no puede importar otra app (ADR 0001, `pnpm limites`): se compara lo que cada composición lee del entorno
  // y le pasa a `crearConsultasDeRed`, en el código de las dos.
  const raiz = path.resolve(import.meta.dirname, "../..");
  const leer = (archivo: string) => readFile(path.join(raiz, archivo), "utf8");
  const empresaQuePasa = (codigo: string) => /empresaConcesionaria:\s*([\w.]+)/.exec(codigo)?.[1];
  const porOmision = (codigo: string) => /CONCESION_EMPRESA:\s*"([^"]+)"/.exec(codigo)?.[1];

  it("las dos composiciones arman ConsultasDeRed con `configuracion.concesion.empresa`", async () => {
    const api = await leer("api/src/composicion.ts");
    const worker = await leer("worker/src/composicion.ts");
    expect(empresaQuePasa(api)).toBe("configuracion.concesion.empresa");
    expect(empresaQuePasa(worker)).toBe(empresaQuePasa(api));
  });

  it("las dos leen la empresa de CONCESION_EMPRESA con el mismo valor de desarrollo", async () => {
    const api = await leer("api/src/configuracionDeLosModulos.ts");
    const worker = await leer("worker/src/configuracionDeLosModulos.ts");
    expect(porOmision(api)).toBeDefined();
    expect(porOmision(worker)).toBe(porOmision(api));
    expect(leerConfiguracionDeLosModulos(ENTORNO).concesion.empresa).toBe(ENTORNO.CONCESION_EMPRESA);
  });
});
