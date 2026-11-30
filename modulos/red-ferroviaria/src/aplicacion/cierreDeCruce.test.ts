// Baja del cruce irregular que cierra sucesos, por suscripción al evento (REQ-RED-014; ADR 0009 §3), contra una base
// efímera real (ADR 0006) migrada con todo el monorepo. El suscriptor corre como lo corre el worker: el de `worker.ts`,
// en una transacción sobre un Kysely sin tipos de tablas. Los PaN salen del extracto del anexo 1 de Urquiza.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { crearDb, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import type { Evento } from "@crm/eventos";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { suscriptores } from "../worker.ts";
import { darDeBajaPasoANivel } from "./bajaDePasoANivel.ts";
import { BAJA_POR_CIERRE_DE_CRUCE, mensajesRechazados } from "./cierreDeCruce.ts";
import {
  cambiarCondicionLegalDePasoANivel,
  historiaLegalDelPasoANivel,
  pasosNoAutorizadosExpuestos,
} from "./condicionLegal.ts";
import { importarPasosANivel, pasosANivelALaFecha } from "./pasosANivel.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/pasos-a-nivel");
const ACTOR = { actor: "usuario:legales-1" };
const relojDel = (fecha: string) => relojFijo(`${fecha}T15:00:00Z`);

let base: BaseDePrueba;
let db: Kysely<object>;

const idEn = async (ramal: string, km: number, fecha = "2026-01-01") => {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha, ramal, kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en ${ramal} km ${km}`);
  return paso.pasoANivelId;
};

const noAutorizado = (pasoANivelId: string) =>
  cambiarCondicionLegalDePasoANivel(
    base.db,
    { pasoANivelId, condicion: "no-autorizado", vigenteDesde: "2026-02-01", fundamento: "Relevamiento de cruces" },
    ACTOR,
    relojDel("2026-02-01"),
  );

const expuestos = async (fecha: string) =>
  (await pasosNoAutorizadosExpuestos(base.db, { fecha, linea: "urquiza" })).map((p) => p.pasoANivelId);

/** Los datos de `sucesos.cruce-irregular-cerrado` versión 1 como los publica sucesos (su SPEC.md). */
const datosDelCierre = (cambios: Record<string, unknown> = {}) => ({
  sucesoId: nuevoId("suc"),
  numero: "SUC-2026-000123",
  empresaId: "emp_concesionaria",
  linea: "urquiza",
  ramal: "uc",
  km: 270,
  cruceId: null,
  cerradoEn: "2026-03-01T10:00:00-03:00",
  actaDeCierre: "doc_77",
  ...cambios,
});

const evento = (datos: Record<string, unknown>, opciones: { tipo?: string; version?: number } = {}): Evento => ({
  id: nuevoId("evt"),
  tipo: opciones.tipo ?? "sucesos.cruce-irregular-cerrado",
  version: opciones.version ?? 1,
  ocurrido: new Date("2026-03-01T13:05:00Z"),
  datos,
  reservados: [],
});

const suscriptor = () => {
  const encontrado = suscriptores.find((s) => s.nombre === BAJA_POR_CIERRE_DE_CRUCE);
  if (!encontrado) throw new Error(`falta el suscriptor ${BAJA_POR_CIERRE_DE_CRUCE}`);
  return encontrado;
};

/** Corre el handler como el worker: una transacción por evento. */
async function recibir(...eventos: Evento[]) {
  const s = suscriptor();
  for (const e of eventos) await db.transaction().execute((trx) => s.manejar(e, trx));
}

const bajasDe = async (paso: string) => {
  const { rows } = await sql<{ eventos: number; auditorias: number }>`
    select (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.paso-a-nivel-dado-de-baja'
              and datos->>'pasoANivelId' = ${paso}) as eventos,
           (select count(*)::int from auditoria.registro
             where recurso = ${`red-ferroviaria.paso-a-nivel/${paso}`}
               and accion = 'dar-de-baja-paso-a-nivel'
               and actor = ${`sistema:${BAJA_POR_CIERRE_DE_CRUCE}`}) as auditorias`.execute(base.db);
  return rows[0];
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  db = crearDb<object>(base.pool);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    for (const id of ["uc", "u2"]) await darDeAltaRamal(trx, { id, linea: "urquiza", nombre: id });
  });
  const contenido = await readFile(path.join(FIXTURES, "urquiza-anexo1-p40-53.csv"), "utf8");
  await importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo: "urquiza-anexo1-p40-53.csv", contenido, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojDel("2026-01-01"),
  );
});

afterAll(() => base?.cerrar());

describe("suscriptor de sucesos.cruce-irregular-cerrado", () => {
  it("REQ-RED-014: el worker lo registra desde src/worker.ts, suscrito por el nombre del evento", () => {
    expect(suscriptor().tipos).toEqual(["sucesos.cruce-irregular-cerrado"]);
    expect(BAJA_POR_CIERRE_DE_CRUCE).toBe("red-ferroviaria.baja-por-cierre-de-cruce");
  });

  it("REQ-RED-014: el cierre de un cruce irregular lo da de baja con la fecha y la referencia del suceso, conserva su historia y lo saca del listado de exposición", async () => {
    const paso = await idEn("uc", 262.1);
    await noAutorizado(paso);
    expect(await expuestos("2026-02-28")).toContain(paso);

    const datos = datosDelCierre({ cruceId: paso, campoQueSucesosAgregoDespues: "se ignora" });
    await recibir(evento(datos));

    expect(await expuestos("2026-03-01")).not.toContain(paso);
    expect(await expuestos("2026-02-28")).toContain(paso);
    expect(
      (await pasosANivelALaFecha(base.db, { fecha: "2026-03-01", ramal: "uc" })).map((p) => p.pasoANivelId),
    ).not.toContain(paso);
    expect(await historiaLegalDelPasoANivel(base.db, { pasoANivelId: paso })).toMatchObject({
      vigenteHasta: "2026-03-01",
      condiciones: [{ condicion: "no-autorizado", vigenteDesde: "2026-02-01", vigenteHasta: "2026-03-01" }],
      baja: {
        vigenteDesde: "2026-03-01",
        acto: "Cierre del cruce irregular del suceso SUC-2026-000123 (acta doc_77)",
        actoFecha: "2026-03-01",
        fundamento: expect.stringContaining(datos.sucesoId),
        autor: "sistema:red-ferroviaria.baja-por-cierre-de-cruce",
        retroactivo: true,
      },
    });
    const { rows } = await sql<{ suceso_id: string; paso_a_nivel_id: string; acta_de_cierre: string }>`
      select suceso_id, paso_a_nivel_id::text as paso_a_nivel_id, acta_de_cierre
        from red_ferroviaria.bajas_por_cierre_de_cruce where suceso_id = ${datos.sucesoId}`.execute(base.db);
    expect(rows).toEqual([{ suceso_id: datos.sucesoId, paso_a_nivel_id: paso, acta_de_cierre: "doc_77" }]);
    expect(await bajasDe(paso)).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-014: es idempotente: el mismo evento otra vez, u otro del mismo suceso, no hace nada ni va a errores", async () => {
    const paso = await idEn("uc", 236.45);
    await noAutorizado(paso);
    const datos = datosDelCierre({ cruceId: paso });
    const primero = evento(datos);
    await recibir(primero, primero, evento(datos));

    expect(await bajasDe(paso)).toEqual({ eventos: 1, auditorias: 1 });
    expect(await mensajesRechazados(base.db, { eventoId: primero.id })).toEqual([]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.bajas_por_cierre_de_cruce
       where suceso_id = ${datos.sucesoId}`.execute(base.db);
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-RED-014: un mensaje que no valida va al registro de errores sin tirar el worker ni tocar la red", async () => {
    const invalido = evento(datosDelCierre({ ramal: 3, cerradoEn: "ayer", sucesoId: "" }));
    await expect(recibir(invalido)).resolves.toBeUndefined();
    expect(await mensajesRechazados(base.db, { eventoId: invalido.id })).toEqual([
      {
        id: expect.stringMatching(/^\d+$/),
        suscriptor: "red-ferroviaria.baja-por-cierre-de-cruce",
        eventoId: invalido.id,
        tipo: "sucesos.cruce-irregular-cerrado",
        version: 1,
        motivo: "no-valida",
        errores: [
          { campo: "sucesoId", mensaje: expect.any(String) },
          { campo: "ramal", mensaje: expect.any(String) },
          { campo: "cerradoEn", mensaje: expect.any(String) },
        ],
        registradoEn: expect.any(String),
      },
    ]);
    // El registro no guarda los datos del evento: los referencia por su id en el outbox.
    const { rows } = await sql<{ columnas: string[] }>`
      select array_agg(column_name::text order by column_name) as columnas from information_schema.columns
       where table_schema = 'red_ferroviaria' and table_name = 'mensajes_rechazados'`.execute(base.db);
    expect(rows[0]?.columnas).not.toContain("datos");
  });

  it("REQ-RED-014: lo que el suscriptor no puede aplicar también va al registro de errores, con su motivo", async () => {
    const otroRamal = await idEn("uc", 241.2);
    const yaDadoDeBaja = await idEn("uc", 270);
    await darDeBajaPasoANivel(
      base.db,
      { pasoANivelId: yaDadoDeBaja, acto: "Acta 1/2026", actoFecha: "2026-02-15" },
      ACTOR,
      relojDel("2026-02-15"),
    );
    const casos = [
      { e: evento(datosDelCierre(), { version: 2 }), motivo: "version-desconocida" },
      { e: evento(datosDelCierre({ cruceId: null })), motivo: "sin-cruce" },
      { e: evento(datosDelCierre({ cruceId: "999999" })), motivo: "cruce-inexistente" },
      { e: evento(datosDelCierre({ cruceId: "no-es-un-id" })), motivo: "cruce-inexistente" },
      { e: evento(datosDelCierre({ cruceId: otroRamal, ramal: "u2" })), motivo: "cruce-de-otro-ramal" },
      { e: evento(datosDelCierre({ cruceId: yaDadoDeBaja })), motivo: "baja-rechazada" },
    ];
    for (const { e, motivo } of casos) {
      await expect(recibir(e)).resolves.toBeUndefined();
      expect(await mensajesRechazados(base.db, { eventoId: e.id })).toMatchObject([{ motivo }]);
    }
    expect(await bajasDe(otroRamal)).toEqual({ eventos: 0, auditorias: 0 });
    // El mismo evento rechazado otra vez queda registrado una sola vez.
    const repetido = casos[1]?.e as Evento;
    await recibir(repetido);
    expect(await mensajesRechazados(base.db, { eventoId: repetido.id })).toHaveLength(1);
  });

  it("REQ-RED-014: un evento de otro tipo no hace nada", async () => {
    const otro = evento(datosDelCierre(), { tipo: "sucesos.suceso-registrado" });
    await recibir(otro);
    expect(await mensajesRechazados(base.db, { eventoId: otro.id })).toEqual([]);
  });
});
