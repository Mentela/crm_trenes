// Los datos de la concesión llegan a los relojes de STC y de tráfico (T1-389): el worker real, compuesto como en
// principal.ts con las variables CONCESION_*, corre las dos tareas por su cola de pg-boss como `crm_worker` (ADR 0018)
// contra una base efímera migrada con todo el monorepo. El reloj es fijo y los datos se cargan antes de arrancar: si el
// cron de las 6:17 o de las 6:23 cae durante el test, corre lo mismo que la corrida a mano y no cambia el resultado.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId, relojFijo } from "@crm/nucleo";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const CONCESION = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
};
/** Viernes hábil: faltan 30 días civiles para el 28 de febrero, el último antes de la TdP del 1 de marzo. */
const A_30_DIAS_DE_LA_TDP = "2027-01-29T09:30:00-03:00";
const DIA_MS = 86_400_000;

let base: BaseDePrueba;
let worker: Worker | undefined;

beforeEach(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 60_000);

afterEach(async () => {
  await worker?.detener();
  worker = undefined;
  await base?.cerrar();
});

async function arrancar(entorno: Record<string, string>, ahora: string) {
  const reloj = relojFijo(ahora);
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
    ...componerModulos({ configuracion: leerConfiguracionDeLosModulos(entorno), reloj }),
    log: pino({ level: "silent" }),
  });
  await worker.iniciar();
  return reloj;
}

/** Encola las dos tareas en su cola y espera a que pg-boss las dé por terminadas sin error. */
async function correrLasDos() {
  for (const nombre of ["stc.avisos-de-licencia", "trafico.avisos-de-comunicacion"]) {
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
}

async function sembrarSistema(linea: string, venceEl: string | null) {
  const id = nuevoId("sco");
  const real = venceEl !== null;
  await sql`
    insert into stc.sistemas_conectados
      (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
       instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
    values (${id}, 'concesionaria', ${linea}, ${real ? "stc_bcyl" : "simulador"}, 'STC', ${real ? "licencia" : null},
            ${real ? `LIC-${linea}` : null}, ${real ? "2026-01-01" : null}, ${venceEl}, '2026-01-01', '2087-02-28',
            'usuario:prueba')`.execute(base.db);
  return id;
}

/** La decisión del sistema de tráfico de una línea, ya comunicada a la AC. */
async function sembrarTraficoComunicado(linea: string) {
  const id = nuevoId("dst");
  await sql`
    insert into trafico.decisiones_de_sistema
      (id, empresa_id, linea, firma_del_contrato, toma_de_posesion, decision, decidida_el, registrado_por)
    values (${id}, 'concesionaria', ${linea}, '2026-11-01', '2027-03-01', 'mantener_bcyl', '2026-12-01',
            'usuario:prueba')`.execute(base.db);
  await sql`
    insert into trafico.comunicaciones_de_sistema
      (id, empresa_id, decision_id, decision, comunicada_el, referencia, clave, version_archivo, huella, tipo, tamano,
       registrada_por)
    values (${nuevoId("cst")}, 'concesionaria', ${id}, 'mantener_bcyl', '2026-12-10', 'NO-1', ${`trafico/${id}`}, 'v1',
            ${"a".repeat(64)}, 'application/pdf', 100, 'usuario:prueba')`.execute(base.db);
}

/** Lo que dejaron las dos tareas: los eventos de sus avisos y sus asientos de auditoría, en orden. */
async function emitidos() {
  const { rows: eventos } = await sql<{ tipo: string; datos: Record<string, unknown> }>`
    select tipo, datos from eventos.outbox where tipo like 'stc.%' or tipo like 'trafico.%' order by seq`.execute(
    base.db,
  );
  const { rows: auditados } = await sql<{ recurso: string }>`
    select recurso from auditoria.registro
     where actor in ('sistema:stc.avisos-de-licencia', 'sistema:trafico.avisos-de-comunicacion')
     order by secuencia`.execute(base.db);
  return { eventos, auditados: auditados.map((a) => a.recurso) };
}

async function filasDeAvisos() {
  const { rows } = await sql<{ id: string }>`
    select id from stc.avisos_de_licencia
    union all select id from stc.avisos_de_linea
    union all select id from trafico.avisos_de_comunicacion`.execute(base.db);
  return rows.map((r) => r.id).sort();
}

describe("los datos de la concesión en los relojes de STC y de tráfico (T1-389)", () => {
  it("REQ-STC-002 y REQ-TRA-002: la licencia vencida, la línea con el simulador a 30 días de la TdP y la línea sin decisión de tráfico dejan cada una su aviso, una sola vez en el día", async () => {
    // Contrato 7.7.2: licencias vigentes; 5.2.1 inc. 7 y 5.2.2 inc. 2: el sistema de tráfico, decidido y comunicado.
    const vencida = await sembrarSistema("belgrano", "2027-01-20");
    const simulador = await sembrarSistema("san-martin", null);
    await sembrarSistema("urquiza", "2028-12-31");
    await sembrarTraficoComunicado("belgrano");
    await sembrarTraficoComunicado("san-martin");
    await arrancar(CONCESION, A_30_DIAS_DE_LA_TDP);

    await correrLasDos();

    const primera = await emitidos();
    const comunes = { avisoId: expect.any(String), empresaId: "concesionaria" };
    expect(primera.eventos).toEqual([
      {
        tipo: "stc.licencia-vencida",
        datos: {
          ...comunes,
          linea: "belgrano",
          sistemaId: vencida,
          tipoDeInstrumento: "licencia",
          referencia: "LIC-belgrano",
          venceEl: "2027-01-20",
          restanteDias: -9,
        },
      },
      {
        tipo: "stc.linea-sin-sistema",
        datos: {
          ...comunes,
          linea: "san-martin",
          motivo: "simulador",
          sistemaId: simulador,
          tomaDePosesion: "2027-03-01",
          venceEl: "2027-02-28",
          umbralDias: 30,
          restanteDias: 30,
        },
      },
      {
        tipo: "trafico.comunicacion-del-sistema-pendiente",
        datos: {
          ...comunes,
          linea: "urquiza",
          decisionId: null,
          falta: "decision",
          hito: "toma-de-posesion",
          venceEl: "2027-02-28",
          umbralDias: 30,
          restanteDias: 30,
        },
      },
    ]);
    const ids = primera.eventos.map((e) => String(e.datos.avisoId));
    expect(await filasDeAvisos()).toEqual([...ids].sort());
    expect(primera.auditados).toEqual([
      `stc.aviso-de-linea/${ids[0]}`,
      `stc.aviso-de-linea/${ids[1]}`,
      `trafico.aviso-de-comunicacion/${ids[2]}`,
    ]);

    await correrLasDos();
    expect(await emitidos()).toEqual(primera);
    expect(await filasDeAvisos()).toEqual([...ids].sort());
  }, 90_000);

  it("REQ-STC-002 y REQ-TRA-002: el día de la TdP es el de la Argentina, aunque el instante caiga en otro día en UTC", async () => {
    // Las 22:30 del 1 de marzo en la Argentina: en UTC ya es el 2 y los avisos saldrían un día tarde.
    const reloj = await arrancar(
      { ...CONCESION, CONCESION_TOMA_DE_POSESION: "2027-03-02T01:30:00Z" },
      "2027-01-28T09:30:00-03:00",
    );
    await correrLasDos();
    expect((await emitidos()).eventos).toEqual([]);

    reloj.avanzar(DIA_MS);
    await correrLasDos();
    const { eventos } = await emitidos();
    const lineas = ["belgrano", "san-martin", "urquiza"];
    expect(eventos.map(({ tipo, datos }) => [tipo, datos.linea, datos.venceEl, datos.umbralDias])).toEqual([
      ...lineas.map((linea) => ["stc.linea-sin-sistema", linea, "2027-02-28", 30]),
      ...lineas.map((linea) => ["trafico.comunicacion-del-sistema-pendiente", linea, "2027-02-28", 30]),
    ]);
    const deStc = eventos.filter((e) => e.tipo === "stc.linea-sin-sistema");
    expect(deStc.map((e) => e.datos.tomaDePosesion)).toEqual(["2027-03-01", "2027-03-01", "2027-03-01"]);
  }, 90_000);
});
