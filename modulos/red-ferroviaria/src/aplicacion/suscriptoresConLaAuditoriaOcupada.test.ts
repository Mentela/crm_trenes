// Los suscriptores del módulo con la auditoría ocupada (T1-645; REQ-RED-014 y REQ-RED-010; ADR 0003), contra una base
// efímera real, con el despachador de eventos y el rol del worker (`crm_worker`, ADR 0018: los permisos de `crm_app` y la
// marca de recepción, que `crm_app` no puede escribir). Otra conexión tiene tomada la cabeza de la cadena.
//
// `auditar()` todavía no tiene tope de espera (T1-640): acá se simula, con un `statement_timeout` corto y el mismo error,
// un `ErrorDeDominio` de estado 503. Como con el tope, la transacción queda abortada en la base.
import path from "node:path";
import { crearDb, crearPool, enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearDespachador, type Despachador, publicar } from "@crm/eventos";
import { ErrorDeDominio, nuevoId, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { suscriptorDePrecaucionesDeBoletines, suscriptores } from "../worker.ts";
import { BAJA_POR_CIERRE_DE_CRUCE, mensajesRechazados } from "./cierreDeCruce.ts";
import { cambiarCondicionLegalDePasoANivel } from "./condicionLegal.ts";
import { importarPasosANivel, pasosANivelALaFecha } from "./pasosANivel.ts";
import { PRECAUCIONES_DE_BOLETINES } from "./precauciones.ts";

const simulado = vi.hoisted(() => ({ conTope: false, falla: undefined as Error | undefined }));

vi.mock("@crm/auditoria", async (importOriginal) => {
  const real = await importOriginal<typeof import("@crm/auditoria")>();
  const auditar: typeof real.auditar = async (db, entrada) => {
    if (simulado.falla) throw simulado.falla;
    if (!simulado.conTope) return real.auditar(db, entrada);
    await sql`set local statement_timeout = 200`.execute(db);
    try {
      return await real.auditar(db, entrada);
    } catch (error) {
      if ((error as { code?: unknown }).code !== "57014") throw error;
      throw new ErrorDeDominio({ codigo: "auditoria-ocupada", titulo: "La auditoría está ocupada", estado: 503 });
    }
  };
  return { ...real, auditar };
});

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:legales-1" };

let base: BaseDePrueba;
let poolWorker: ReturnType<typeof crearPool>;
let db: Kysely<object>;
let despachador: Despachador;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  poolWorker = crearPool({ url: base.urlWorker, max: 2 });
  db = crearDb<object>(poolWorker);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u2", linea: "urquiza", nombre: "U2" });
  });
  const contenido = [
    "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
    ...[5, 6, 7, 8].map((km) => `60;${km};U2;${km},000;Calle ${km} (prueba);Entre Ríos;Vehicular;Público;;;;`),
  ].join("\n");
  await importarPasosANivel(
    base.db,
    { linea: "urquiza", archivo: "urquiza-prueba-p60.csv", contenido, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojFijo("2026-01-01T15:00:00Z"),
  );
  // `procesarInterno` no usa pg-boss: la cola que reintenta se prueba en `@crm/eventos`.
  despachador = crearDespachador({
    db,
    boss: {} as Parameters<typeof crearDespachador>[0]["boss"],
    suscriptores: [...suscriptores, suscriptorDePrecaucionesDeBoletines],
  });
});
afterAll(async () => {
  await poolWorker?.end();
  await base?.cerrar();
});

/** Un cruce irregular (no autorizado desde el 1/2/2026) en ese km. */
async function cruceIrregular(km: number): Promise<string> {
  const [paso] = await pasosANivelALaFecha(base.db, { fecha: "2026-01-01", ramal: "u2", kmDesde: km, kmHasta: km });
  if (!paso) throw new Error(`no hay PaN en el km ${km}`);
  await cambiarCondicionLegalDePasoANivel(
    base.db,
    {
      pasoANivelId: paso.pasoANivelId,
      condicion: "no-autorizado",
      vigenteDesde: "2026-02-01",
      fundamento: "Relevamiento de cruces",
    },
    ACTOR,
    relojFijo("2026-02-01T15:00:00Z"),
  );
  return paso.pasoANivelId;
}

const publicado = async (tipo: string, datos: Record<string, unknown>) =>
  (await enTransaccion(db, (trx) => publicar(trx, { tipo, version: 1, datos }))).id;

/** El evento `sucesos.cruce-irregular-cerrado` como lo publica sucesos (su SPEC.md). */
const cierrePublicado = (km: number, cruceId: string | null) =>
  publicado("sucesos.cruce-irregular-cerrado", {
    sucesoId: nuevoId("suc"),
    numero: `SUC-2026-00000${km}`,
    empresaId: "emp_concesionaria",
    linea: "urquiza",
    ramal: "u2",
    km,
    cruceId,
    cerradoEn: "2026-03-01T10:00:00-03:00",
    actaDeCierre: "doc_77",
  });

/** Entrega el evento una vez, como el trabajo del worker: `false` si ya se había recibido. */
const entregar = (eventoId: string, suscriptor = BAJA_POR_CIERRE_DE_CRUCE) =>
  despachador.procesarInterno({ suscriptor, eventoId });

/** Corre `trabajo` mientras otra conexión tiene la cabeza de la auditoría, con el tope de espera simulado. */
async function conLaAuditoriaOcupada(trabajo: () => Promise<void>) {
  const otra = await base.pool.connect();
  try {
    await otra.query("begin");
    await otra.query("select * from auditoria.tomar_cabeza()");
    simulado.conTope = true;
    await trabajo();
  } finally {
    simulado.conTope = false;
    await otra.query("rollback");
    otra.release();
  }
}

/** Todo lo que un cierre deja escrito. */
async function loQueQuedo(eventoId: string, paso: string) {
  const { rows } = await sql<Record<string, number>>`
    select (select count(*)::int from eventos.recepciones where evento_id = ${eventoId}) as recepciones,
           (select count(*)::int from red_ferroviaria.bajas_por_cierre_de_cruce where evento_id = ${eventoId}) as bajas,
           (select count(*)::int from red_ferroviaria.pasos_a_nivel
             where id = ${paso}::bigint and vigente_hasta is not null) as "pasosDadosDeBaja",
           (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.paso-a-nivel-dado-de-baja'
              and datos->>'pasoANivelId' = ${paso}) as eventos,
           (select count(*)::int from auditoria.registro where recurso = ${`red-ferroviaria.paso-a-nivel/${paso}`}
              and accion = 'dar-de-baja-paso-a-nivel') as auditorias`.execute(base.db);
  return { ...rows[0], rechazos: (await mensajesRechazados(base.db, { eventoId })).map((r) => r.motivo) };
}
const NADA = { recepciones: 0, bajas: 0, pasosDadosDeBaja: 0, eventos: 0, auditorias: 0, rechazos: [] };
const UNA_BAJA = { recepciones: 1, bajas: 1, pasosDadosDeBaja: 1, eventos: 1, auditorias: 1, rechazos: [] };

describe("la baja por cierre de cruce con la auditoría ocupada", () => {
  it.each([
    { como: "con cruceId", km: 5, conCruceId: true },
    { como: "sin cruceId, por el ramal y km", km: 6, conCruceId: false },
  ])(
    "REQ-RED-014: $como, falla sin dejar nada y, entregado otra vez, da la baja una sola vez",
    async ({ km, conCruceId }) => {
      const paso = await cruceIrregular(km);
      const eventoId = await cierrePublicado(km, conCruceId ? paso : null);

      await conLaAuditoriaOcupada(async () => {
        // Los reintentos que encuentran la auditoría ocupada fallan igual: ninguno la da por perdida.
        for (const _ of [1, 2]) {
          await expect(entregar(eventoId)).rejects.toMatchObject({ codigo: "auditoria-ocupada", estado: 503 });
          expect(await loQueQuedo(eventoId, paso)).toEqual(NADA);
        }
      });

      expect(await entregar(eventoId)).toBe(true);
      expect(await loQueQuedo(eventoId, paso)).toEqual(UNA_BAJA);
      expect(await entregar(eventoId)).toBe(false);
      expect(await loQueQuedo(eventoId, paso)).toEqual(UNA_BAJA);
    },
  );

  it("REQ-RED-014: un error de dominio de estado 500 se reintenta; uno de 499 es un rechazo y no se reintenta", async () => {
    const paso = await cruceIrregular(7);
    const conEstado = (estado: number) => new ErrorDeDominio({ codigo: "de-prueba", titulo: "De prueba", estado });
    const eventoId = await cierrePublicado(7, paso);
    try {
      simulado.falla = conEstado(500);
      await expect(entregar(eventoId)).rejects.toBe(simulado.falla);
      expect(await loQueQuedo(eventoId, paso)).toEqual(NADA);

      simulado.falla = conEstado(499);
      expect(await entregar(eventoId)).toBe(true);
    } finally {
      simulado.falla = undefined;
    }
    const RECHAZADO = { ...NADA, recepciones: 1, rechazos: ["baja-rechazada"] };
    expect(await loQueQuedo(eventoId, paso)).toEqual(RECHAZADO);
    expect(await entregar(eventoId)).toBe(false);
    expect(await loQueQuedo(eventoId, paso)).toEqual(RECHAZADO);
  });

  it("REQ-RED-014: un cruce que no existe se rechaza una vez, también con la auditoría ocupada", async () => {
    const eventoId = await cierrePublicado(8, "999999");
    await conLaAuditoriaOcupada(async () => {
      expect(await entregar(eventoId)).toBe(true);
    });
    expect(await loQueQuedo(eventoId, "999999")).toEqual({
      ...NADA,
      recepciones: 1,
      rechazos: ["cruce-inexistente"],
    });
    expect(await entregar(eventoId)).toBe(false);
  });
});

describe("las precauciones de boletines con la auditoría ocupada", () => {
  const RENGLON = { renglonId: "ren_1", rigeDesde: "2026-06-01T11:00:00.000Z" };
  it.each([
    {
      tipo: "boletines.restriccion.incluida",
      tabla: "precauciones",
      datos: {
        ...RENGLON,
        ...{ boletin: "BV 123/2026", linea: "urquiza", ramal: "u2", kmDesde: 5, kmHasta: 6, tipo: "A", velocidad: 12 },
      },
    },
    { tipo: "boletines.restriccion.excluida", tabla: "exclusiones_de_precauciones", datos: RENGLON },
  ])(
    "REQ-RED-010: $tipo falla sin dejar nada y, entregado otra vez, se guarda una sola vez",
    async ({ tipo, tabla, datos }) => {
      const eventoId = await publicado(tipo, datos);
      const guardadas = async () => {
        const { rows } = await sql<{ n: number }>`
        select count(*)::int as n from ${sql.table(`red_ferroviaria.${tabla}`)} where evento_id = ${eventoId}`.execute(
          base.db,
        );
        return { n: rows[0]?.n, rechazos: (await mensajesRechazados(base.db, { eventoId })).length };
      };
      await conLaAuditoriaOcupada(async () => {
        await expect(entregar(eventoId, PRECAUCIONES_DE_BOLETINES)).rejects.toMatchObject({ estado: 503 });
      });
      expect(await guardadas()).toEqual({ n: 0, rechazos: 0 });
      expect(await entregar(eventoId, PRECAUCIONES_DE_BOLETINES)).toBe(true);
      expect(await entregar(eventoId, PRECAUCIONES_DE_BOLETINES)).toBe(false);
      expect(await guardadas()).toEqual({ n: 1, rechazos: 0 });
    },
  );
});
