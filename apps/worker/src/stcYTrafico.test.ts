// Los relojes de STC y de tráfico en el worker (T1-85): el worker real, compuesto como en principal.ts, corre las dos
// tareas por su cola de pg-boss con la credencial de producción (crm_worker, ADR 0018) contra una base efímera migrada
// con todo el monorepo. Se siembra y se lee con la dueña de la base (la única que lee `eventos.outbox`); nunca mocks.
// Las tareas leen el reloj del sistema, así que las fechas de los datos son relativas a hoy en Argentina. La concesión
// configurada es de otra empresa y está recién firmada, lejos de todo aviso: acá se prueban los sistemas y las decisiones
// cargadas, con sus propias fechas. Los avisos que salen de los datos de la concesión: avisosDeLaConcesion.test.ts.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const EMPRESA = "concesionaria";
const FECHA_CIVIL = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
/** Hoy en Argentina, leído al empezar cada test del mismo reloj del sistema que usa la tarea. */
let hoy: string;
/** La fecha civil a `dias` de hoy (`AAAA-MM-DD`). */
const dentroDe = (dias: number) =>
  new Date(Date.parse(`${hoy}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

let base: BaseDePrueba;
let worker: Worker | undefined;

/** El sistema conectado de una línea, con una licencia que vence en `diasHastaElVencimiento`. */
async function sembrarLicencia(linea: string, referencia: string, diasHastaElVencimiento: number) {
  const id = nuevoId("sco");
  await sql`
    insert into stc.sistemas_conectados
      (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
       instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
    values (${id}, ${EMPRESA}, ${linea}, 'stc_bcyl', 'STC de BCyL', 'licencia', ${referencia}, ${dentroDe(-300)},
            ${dentroDe(diasHastaElVencimiento)}, ${dentroDe(-300)}, '2087-02-28', 'usuario:prueba')`.execute(base.db);
  return id;
}

/** La decisión del sistema de tráfico de una línea cuyo día 120 cae en `diasHastaElDia120`, con la TdP 30 días después. */
async function sembrarDecision(linea: string, diasHastaElDia120: number) {
  const id = nuevoId("dst");
  // PBCG 3.2.11: el día 120 se cuenta desde la firma del contrato.
  const firma = dentroDe(diasHastaElDia120 - 120);
  await sql`
    insert into trafico.decisiones_de_sistema
      (id, empresa_id, linea, firma_del_contrato, toma_de_posesion, decision, decidida_el, registrado_por)
    values (${id}, ${EMPRESA}, ${linea}, ${firma}, ${dentroDe(diasHastaElDia120 + 30)}, 'mantener_bcyl', ${firma},
            'usuario:prueba')`.execute(base.db);
  return id;
}

async function sembrarComunicacion(decisionId: string) {
  await sql`
    insert into trafico.comunicaciones_de_sistema
      (id, empresa_id, decision_id, decision, comunicada_el, referencia, clave, version_archivo, huella, tipo, tamano,
       registrada_por)
    values (${nuevoId("cst")}, ${EMPRESA}, ${decisionId}, 'mantener_bcyl', ${dentroDe(-10)}, 'NO-1',
            ${`trafico/${decisionId}`}, 'v1', ${"a".repeat(64)}, 'application/pdf', 100, 'usuario:prueba')`.execute(
    base.db,
  );
}

/** Encola la tarea en su cola y espera a que pg-boss la dé por terminada sin error. */
async function correr(nombre: string) {
  const id = await worker?.ejecutarAhora(nombre);
  await expect
    .poll(
      async () =>
        (await sql<{ state: string }>`select state::text from pgboss.job where id = ${id}::uuid`.execute(base.db))
          .rows[0]?.state,
      { timeout: 20_000 },
    )
    .toBe("completed");
}

async function publicados(tipo: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} order by seq`.execute(base.db);
  return rows.map((r) => r.datos);
}

async function auditados(actor: string) {
  const { rows } = await sql<{ accion: string; recurso: string }>`
    select accion, recurso from auditoria.registro where actor = ${actor} order by secuencia`.execute(base.db);
  return rows;
}

beforeAll(async () => {
  hoy = FECHA_CIVIL.format(new Date());
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
  worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    ...componerModulos({
      configuracion: leerConfiguracionDeLosModulos({
        CONCESION_EMPRESA: "otra-concesionaria",
        CONCESION_FIRMA_DEL_CONTRATO: hoy,
        CONCESION_TOMA_DE_POSESION: `${dentroDe(365)}T00:00:00-03:00`,
      }),
    }),
    log: pino({ level: "silent" }),
  });
  await worker.iniciar();
}, 60_000);

afterAll(async () => {
  await worker?.detener();
  await base?.cerrar();
});

beforeEach(() => {
  hoy = FECHA_CIVIL.format(new Date());
});

describe("relojes de STC y de tráfico en el worker (T1-85)", () => {
  it("REQ-STC-002: una licencia a 30 días de vencer genera su aviso una sola vez; una a 100 días, ninguno", async () => {
    // REQ-STC-002, umbral propio de 90 y 30 días; contrato 7.7.2: licencias vigentes.
    const belgrano = await sembrarLicencia("belgrano", "LIC-30", 30);
    await sembrarLicencia("san-martin", "LIC-100", 100);

    await correr("stc.avisos-de-licencia");
    await correr("stc.avisos-de-licencia");

    const { rows: avisos } = await sql<{ id: string }>`
      select id, sistema_id, linea, instrumento_referencia, vence_el::text as vence_el, umbral_dias
        from stc.avisos_de_licencia`.execute(base.db);
    expect(avisos).toEqual([
      {
        id: expect.stringMatching(/^avl_/),
        sistema_id: belgrano,
        linea: "belgrano",
        instrumento_referencia: "LIC-30",
        vence_el: dentroDe(30),
        umbral_dias: 30,
      },
    ]);
    const avisoId = avisos[0]?.id;
    expect(await publicados("stc.licencia-por-vencer")).toEqual([
      expect.objectContaining({ avisoId, empresaId: EMPRESA, linea: "belgrano", referencia: "LIC-30", umbralDias: 30 }),
    ]);
    expect(await auditados("sistema:stc.avisos-de-licencia")).toEqual([
      { accion: "crear", recurso: `stc.aviso-de-licencia/${avisoId}` },
    ]);
  }, 60_000);

  it("REQ-TRA-002: una línea sin comunicación del sistema de tráfico avisa antes del día 120, una sola vez; una comunicada o a 40 días, no", async () => {
    // REQ-TRA-002, umbral propio de 30 y 7 días; contrato 5.2.2 inc. 2: comunicarlo; PBCG 3.2.11: hasta 120 días.
    const sinComunicar = await sembrarDecision("belgrano", 30);
    await sembrarDecision("san-martin", 40);
    await sembrarComunicacion(await sembrarDecision("urquiza", 30));

    await correr("trafico.avisos-de-comunicacion");
    await correr("trafico.avisos-de-comunicacion");

    const { rows: avisos } = await sql<{ id: string }>`
      select id, decision_id, linea, hito, umbral_dias, vence_el::text as vence_el
        from trafico.avisos_de_comunicacion`.execute(base.db);
    expect(avisos).toEqual([
      {
        id: expect.stringMatching(/^avt_/),
        decision_id: sinComunicar,
        linea: "belgrano",
        hito: "dia-120",
        umbral_dias: 30,
        vence_el: dentroDe(30),
      },
    ]);
    const avisoId = avisos[0]?.id;
    expect(await publicados("trafico.comunicacion-del-sistema-pendiente")).toEqual([
      expect.objectContaining({ avisoId, empresaId: EMPRESA, linea: "belgrano", hito: "dia-120", umbralDias: 30 }),
    ]);
    expect(await auditados("sistema:trafico.avisos-de-comunicacion")).toEqual([
      { accion: "crear", recurso: `trafico.aviso-de-comunicacion/${avisoId}` },
    ]);
  }, 60_000);
});
