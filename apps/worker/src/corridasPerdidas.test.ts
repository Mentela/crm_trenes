// La corrida de una tarea de una vez por día que se perdió con el worker apagado (T1-688; REQ-PLA-004): worker real, pg-boss
// real y base efímera. «Apagado a esa hora» es de verdad: un worker deja el cron guardado y se detiene, el cron queda como
// escrito hace dos días y otro worker arranca después de la hora. Los de STC y tráfico corren con un reloj fijo, compuestos
// como en principal.ts y con la credencial de producción (crm_worker, ADR 0018).
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId, relojDelSistema, relojFijo } from "@crm/nucleo";
import type { PgBoss } from "pg-boss";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearRecuperacion } from "./recuperacion.ts";
import type { TareaProgramada } from "./tareas.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const STC = "stc.avisos-de-licencia";
const TRAFICO = "trafico.avisos-de-comunicacion";
const RECUPERADA = "se recuperó una corrida perdida";
const MINUTO_MS = 60_000;

let base: BaseDePrueba;
let workers: Worker[] = [];
let ocupantes: { release(destruir: boolean): void }[] = [];
let lineas: { msg: string; tarea?: string; teniaQueSalir?: string }[] = [];

beforeEach(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
  lineas = [];
}, 60_000);

afterEach(async () => {
  for (const ocupante of ocupantes) ocupante.release(true);
  ocupantes = [];
  await apagar();
  await base?.cerrar();
}, 60_000);

type Opciones = Omit<Parameters<typeof crearWorker>[0], "configuracion" | "log">;

function nuevoWorker(opciones: Opciones): Worker {
  const worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "info",
    },
    log: pino({}, { write: (linea: string) => lineas.push(JSON.parse(linea)) }),
    ...opciones,
  });
  workers.push(worker);
  return worker;
}

async function apagar() {
  for (const worker of workers) await worker.detener();
  workers = [];
}

/** Deja los cron guardados, como si el worker hubiera arrancado hace mucho, y lo apaga. */
async function haberArrancadoAntes(opciones: Opciones) {
  await nuevoWorker(opciones).iniciar();
  await apagar();
  await base.pool.query("update pgboss.schedule set created_on = '2026-01-01T00:00:00Z'");
  lineas = [];
}

type Trabajo = { id: string; estado: string };

const trabajosDe = async (cola: string) =>
  (
    await base.pool.query<Trabajo>(
      "select id, state::text as estado from pgboss.job where name = $1 order by created_on, id",
      [cola],
    )
  ).rows;

/** Espera a que todos los trabajos de la cola estén en `estado`, y que haya `cuantos`. */
const quedar = (cola: string, estado: string, cuantos = 1) =>
  vi.waitFor(
    async () => {
      const trabajos = await trabajosDe(cola);
      expect(trabajos.map((t) => t.estado)).toEqual(Array(cuantos).fill(estado));
      return trabajos;
    },
    { timeout: 20_000, interval: 50 },
  );

/** Varias vueltas del cron (una por segundo) y del sondeo: lo que se fuera a repetir ya se habría repetido. */
const unasVueltas = () => new Promise((listo) => setTimeout(listo, 2500));
const recuperadas = (tarea: string) => lineas.filter((l) => l.msg === RECUPERADA && l.tarea === tarea);

describe("la corrida que se perdió con el worker apagado (T1-688)", () => {
  type Corrida = { trabajoId: string; atrasoMs: number };

  /** Una tarea diaria a la que le tocaba correr hace `haceMinutos`, y las veces que corrió. */
  function tareaDiaria(haceMinutos: number) {
    const hora = new Date(Math.floor((Date.now() - haceMinutos * MINUTO_MS) / MINUTO_MS) * MINUTO_MS);
    const corridas: Corrida[] = [];
    const tarea: TareaProgramada = {
      nombre: "plazos.aviso-diario",
      cron: `${hora.getUTCMinutes()} ${hora.getUTCHours()} * * *`,
      zonaHoraria: "UTC",
      recuperaLaPerdida: true,
      async manejar({ trabajoId, atrasoMs }) {
        corridas.push({ trabajoId, atrasoMs });
      },
    };
    return { hora, corridas, tarea };
  }

  it("REQ-PLA-004: si arranca después de la hora y la corrida no salió, corre al arrancar, sabe a qué hora tenía que salir y queda en el log", async () => {
    const { hora, corridas, tarea } = tareaDiaria(10);
    await haberArrancadoAntes({ tareas: [tarea] });
    expect(corridas).toEqual([]);

    await nuevoWorker({ tareas: [tarea] }).iniciar();
    await quedar(tarea.nombre, "completed");

    expect(corridas).toHaveLength(1);
    const atraso = Date.now() - hora.getTime();
    expect(corridas[0]?.atrasoMs).toBeGreaterThan(9 * MINUTO_MS);
    expect(corridas[0]?.atrasoMs).toBeLessThanOrEqual(atraso);
    await vi.waitFor(() => expect(recuperadas(tarea.nombre)).toHaveLength(1));
    expect(recuperadas(tarea.nombre)[0]?.teniaQueSalir).toBe(hora.toISOString());
  }, 60_000);

  it("REQ-PLA-004: dos workers que arrancan a la vez, y uno que arranca después, la corren una sola vez", async () => {
    const { corridas, tarea } = tareaDiaria(10);
    await haberArrancadoAntes({ tareas: [tarea] });

    await Promise.all([nuevoWorker({ tareas: [tarea] }).iniciar(), nuevoWorker({ tareas: [tarea] }).iniciar()]);
    await quedar(tarea.nombre, "completed");
    await nuevoWorker({ tareas: [tarea] }).iniciar();
    await unasVueltas();

    expect(corridas).toHaveLength(1);
    expect(await trabajosDe(tarea.nombre)).toHaveLength(1);
    expect(recuperadas(tarea.nombre)).toHaveLength(1);
  }, 60_000);

  it("REQ-PLA-004: si los dos miran antes de que ninguno la encole, la base deja entrar una sola", async () => {
    const { corridas, tarea } = tareaDiaria(10);
    let boss: PgBoss | undefined;
    await nuevoWorker({ tareas: [tarea], alIniciarPgBoss: (b) => (boss = b) }).iniciar();
    const cola = boss as PgBoss;
    let mirando = 0;
    const dos = [1, 2].map(() =>
      crearRecuperacion({
        tareas: [tarea],
        cronsPrevios: new Map([[tarea.nombre, new Date("2026-01-01T00:00:00Z")]]),
        boss: {
          previewSchedule: cola.previewSchedule.bind(cola),
          send: cola.send.bind(cola),
          async findJobs<T>(nombre: string) {
            const vistos = await cola.findJobs<T>(nombre);
            mirando++;
            await vi.waitFor(() => expect(mirando).toBe(2));
            return vistos;
          },
        },
        log: pino({}, { write: (linea: string) => lineas.push(JSON.parse(linea)) }),
        reloj: relojDelSistema,
        temporizador: () => () => {},
      }),
    );
    for (const recuperacion of dos) recuperacion.iniciar();
    await quedar(tarea.nombre, "completed");
    await unasVueltas();
    expect(await trabajosDe(tarea.nombre)).toHaveLength(1);
    expect(corridas).toHaveLength(1);
    expect(lineas.filter((l) => l.msg.includes("se encola la corrida perdida"))).toHaveLength(1);
  }, 60_000);

  it("REQ-PLA-004: la que ya corrió o ya está en la cola no se vuelve a encolar, y la de ayer no cuenta como la de hoy", async () => {
    const { corridas, tarea } = tareaDiaria(10);
    const antes = nuevoWorker({ tareas: [tarea] });
    await antes.iniciar();
    await antes.ejecutarAhora(tarea.nombre);
    await quedar(tarea.nombre, "completed");
    await apagar();
    await base.pool.query("update pgboss.schedule set created_on = '2026-01-01T00:00:00Z'");

    // La de hoy, terminada y después esperando su reintento.
    for (const estado of ["completed", "retry"]) {
      await base.pool.query(
        "update pgboss.job set state = $1, start_after = now() + interval '1 hour' where name = $2",
        [estado, tarea.nombre],
      );
      await nuevoWorker({ tareas: [tarea] }).iniciar();
      await unasVueltas();
      expect((await trabajosDe(tarea.nombre)).map((t) => t.estado)).toEqual([estado]);
      await apagar();
    }
    expect(corridas).toHaveLength(1);

    // La misma, encolada ayer: la de hoy falta.
    await base.pool.query("update pgboss.job set created_on = created_on - interval '1 day' where name = $1", [
      tarea.nombre,
    ]);
    await nuevoWorker({ tareas: [tarea] }).iniciar();
    await vi.waitFor(() => expect(corridas).toHaveLength(2), { timeout: 20_000 });
  }, 60_000);

  it("la primera vez que se registra una tarea no hay nada perdido, y la que no es de una vez por día no se recupera", async () => {
    const { corridas, tarea } = tareaDiaria(10);
    await nuevoWorker({ tareas: [tarea] }).iniciar();
    await unasVueltas();
    await apagar();
    const { recuperaLaPerdida: _, ...comun } = tarea;
    await haberArrancadoAntes({ tareas: [comun] });
    await nuevoWorker({ tareas: [comun] }).iniciar();
    await unasVueltas();
    expect(corridas).toEqual([]);
    expect(await trabajosDe(tarea.nombre)).toEqual([]);
  }, 60_000);

  it("la recuperada que encuentra la corrida del cron ya encolada termina sin repetirla", async () => {
    // Arrancar justo después de la hora: el cron todavía puede encolar la suya, así que la recuperada espera y mira de nuevo.
    const { hora, corridas, tarea } = tareaDiaria(10);
    let boss: PgBoss | undefined;
    const worker = nuevoWorker({ tareas: [tarea], alIniciarPgBoss: (b) => (boss = b) });
    await worker.iniciar();
    const delCron = await worker.ejecutarAhora(tarea.nombre);
    await quedar(tarea.nombre, "completed");
    await boss?.send(tarea.nombre, { teniaQueSalir: hora.toISOString() });
    await quedar(tarea.nombre, "completed", 2);
    expect(corridas.map((c) => c.trabajoId)).toEqual([delCron]);
    expect(recuperadas(tarea.nombre)).toEqual([]);
  }, 60_000);

  it("con el reloj de la base adelantado, el atraso es cero y no negativo", async () => {
    const { corridas, tarea } = tareaDiaria(10);
    const worker = nuevoWorker({ tareas: [tarea] });
    await worker.iniciar();
    // Se encola con la hora de una base adelantada una hora, y ya le toca.
    await base.pool.query(
      `insert into pgboss.job (name, created_on, start_after, policy)
       values ($1, now() + interval '1 hour', now(), 'singleton')`,
      [tarea.nombre],
    );
    await quedar(tarea.nombre, "completed");
    expect(corridas.map((c) => c.atrasoMs)).toEqual([0]);
  }, 60_000);
});

describe("los avisos de STC y de tráfico que tenían que salir otro día (T1-688)", () => {
  let reloj: ReturnType<typeof relojFijo>;

  /** El worker compuesto, con su reloj puesto en `ahora`. La TdP es el 1 de marzo de 2027. */
  function compuesto(ahora: string): Opciones {
    reloj = relojFijo(ahora);
    const configuracion = leerConfiguracionDeLosModulos({
      CONCESION_EMPRESA: "concesionaria",
      CONCESION_FIRMA_DEL_CONTRATO: "2026-12-15",
      CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
    });
    return { ...componerModulos({ configuracion, reloj }), reloj };
  }

  async function sembrarLicencia(linea: string, venceEl: string) {
    const id = nuevoId("sco");
    await sql`
      insert into stc.sistemas_conectados
        (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
         instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
      values (${id}, 'concesionaria', ${linea}, 'stc_bcyl', 'STC', 'licencia', ${`LIC-${linea}`}, '2026-01-01',
              ${venceEl}, '2026-01-01', '2087-02-28', 'usuario:prueba')`.execute(base.db);
    return id;
  }

  const renovar = (sistema: string, vigenteDesde: string) =>
    sql`
      insert into stc.renovaciones
        (id, empresa_id, linea, sistema_id, tipo, referencia, vigente_desde, vence_el, conservar_hasta, registrado_por)
      values (${nuevoId("ren")}, 'concesionaria', 'belgrano', ${sistema}, 'licencia', 'LIC-nueva', ${vigenteDesde},
              '2028-01-28', '2087-02-28', 'usuario:prueba')`.execute(base.db);

  type Emitido = { linea: string; restanteDias: number };

  async function emitidos(tipo: string) {
    const { rows } = await sql<{ datos: Emitido }>`
      select datos from eventos.outbox where tipo = ${tipo} order by seq`.execute(base.db);
    return rows.map(({ datos }) => [datos.linea, datos.restanteDias]).sort();
  }

  const vencidas = () => emitidos("stc.licencia-vencida");
  const pendientes = () => emitidos("trafico.comunicacion-del-sistema-pendiente");
  const enCadaLinea = (dias: number) => ["belgrano", "san-martin", "urquiza"].map((linea) => [linea, dias]);

  /** Apagado desde antes de las 6 del día perdido, y prendido en `ahora`: espera a que terminen las dos. */
  async function prender(ahora: string) {
    await nuevoWorker(compuesto(ahora)).iniciar();
    for (const cola of [STC, TRAFICO]) await quedar(cola, "completed");
  }

  /** El trabajo de `dia`, que se queda sin poder auditar y corre recién en `despues`. */
  async function correrOtroDia(
    tarea: string,
    dia: string,
    despues: string,
    entretanto?: () => Promise<unknown>,
    fin = "completed",
  ) {
    const worker = nuevoWorker(compuesto(dia));
    await worker.iniciar();
    const otra = await base.pool.connect();
    ocupantes.push(otra);
    await otra.query("begin");
    await otra.query("select secuencia from auditoria.tomar_cabeza()");
    const id = await worker.ejecutarAhora(tarea);
    await quedar(tarea, "retry");
    const ms = Date.parse(despues) - Date.parse(dia);
    reloj.avanzar(ms);
    await base.pool.query("update pgboss.job set created_on = created_on - $1 * interval '1 ms' where id = $2", [
      ms,
      id,
    ]);
    await otra.query("rollback");
    await entretanto?.();
    await base.pool.query("update pgboss.job set start_after = now() where id = $1", [id]);
    await vi.waitFor(
      async () => {
        const { rows } = await base.pool.query("select state::text, retry_count from pgboss.job where id = $1", [id]);
        expect(rows).toEqual([{ state: fin, retry_count: 1 }]);
      },
      { timeout: 20_000, interval: 50 },
    );
  }

  it("REQ-STC-002 y REQ-TRA-002: apagado el viernes a las 6 y prendido a las 10, los avisos salen con la fecha del viernes, una sola vez", async () => {
    // Contrato 7.7.2: licencias vigentes; 5.2.1 inc. 7 y 5.2.2 inc. 2: el sistema de tráfico, decidido y comunicado.
    await sembrarLicencia("belgrano", "2027-01-20");
    await haberArrancadoAntes(compuesto("2027-01-28T12:00:00-03:00"));
    await prender("2027-01-29T10:00:00-03:00");
    await apagar();
    await prender("2027-01-29T11:00:00-03:00");
    await unasVueltas();

    expect(await vencidas()).toEqual([["belgrano", -9]]);
    expect(await pendientes()).toEqual(enCadaLinea(30));
    for (const [tarea, hora] of [
      [STC, "2027-01-29T09:17:00.000Z"],
      [TRAFICO, "2027-01-29T09:23:00.000Z"],
    ] as const) {
      expect(recuperadas(tarea).map((l) => l.teniaQueSalir)).toEqual([hora]);
    }
  }, 90_000);

  it("REQ-STC-002: prendido pasada la medianoche del viernes, sale lo vencido con la fecha del viernes; los umbrales, con los días que faltan de verdad", async () => {
    // El sábado no es hábil: con su fecha, la licencia vencida no avisaría.
    await sembrarLicencia("belgrano", "2027-01-20");
    await haberArrancadoAntes(compuesto("2027-01-28T12:00:00-03:00"));
    await prender("2027-01-30T00:30:00-03:00");

    const { rows } = await sql<{ dia: string }>`
      select dia::text from stc.avisos_de_linea where motivo = 'instrumento-vencido'`.execute(base.db);
    expect(rows).toEqual([{ dia: "2027-01-29" }]);
    expect(await pendientes()).toEqual(enCadaLinea(29));
  }, 90_000);

  it("REQ-STC-002: apagado varios días, se recupera solo la última corrida, que avisa lo que sigue vencido", async () => {
    await sembrarLicencia("belgrano", "2027-01-20");
    await haberArrancadoAntes(compuesto("2027-01-27T12:00:00-03:00"));
    await prender("2027-02-01T10:00:00-03:00");
    await unasVueltas();
    expect(await vencidas()).toEqual([["belgrano", -12]]);
    expect(await pendientes()).toEqual(enCadaLinea(27));
  }, 90_000);

  it("REQ-STC-002: el trabajo del domingo que corre el lunes avisa también la licencia que venció el lunes", async () => {
    await sembrarLicencia("belgrano", "2027-01-31");
    await correrOtroDia(STC, "2027-01-31T06:17:00-03:00", "2027-02-01T10:00:00-03:00");
    expect(await vencidas()).toEqual([["belgrano", -1]]);
  }, 60_000);

  it("REQ-STC-002: el trabajo del viernes que corre el lunes avisa el viernes y el lunes", async () => {
    await sembrarLicencia("belgrano", "2027-01-20");
    await correrOtroDia(STC, "2027-01-29T06:17:00-03:00", "2027-02-01T10:00:00-03:00");
    expect(await vencidas()).toEqual([
      ["belgrano", -12],
      ["belgrano", -9],
    ]);
  }, 60_000);

  it("REQ-STC-002: si ese lunes una línea falla siempre, las demás avisan igual los dos días y el trabajo se reintenta", async () => {
    await sembrarLicencia("belgrano", "2027-01-20");
    await sembrarLicencia("san-martin", "2027-01-20");
    await correrOtroDia(
      STC,
      "2027-01-29T06:17:00-03:00",
      "2027-02-01T10:00:00-03:00",
      () => base.pool.query("alter table stc.avisos_de_linea add constraint prueba check (linea <> 'belgrano')"),
      "retry",
    );
    expect(await vencidas()).toEqual([
      ["san-martin", -12],
      ["san-martin", -9],
    ]);
  }, 60_000);

  it("REQ-STC-002: el aviso de un umbral que sale otro día dice los días que faltan de verdad", async () => {
    // Umbral propio de 90 y 30 días. El domingo faltaban 30.
    await sembrarLicencia("belgrano", "2027-03-02");
    await correrOtroDia(STC, "2027-01-31T06:17:00-03:00", "2027-02-01T10:00:00-03:00");
    expect(await emitidos("stc.licencia-por-vencer")).toEqual([["belgrano", 29]]);
  }, 60_000);

  it("REQ-TRA-002: el aviso de un umbral que sale otro día dice los días que faltan de verdad, y la línea ya comunicada no avisa", async () => {
    // Umbral propio de 30 y 7 días antes de la TdP. El domingo faltaban 28.
    await correrOtroDia(TRAFICO, "2027-01-31T06:23:00-03:00", "2027-02-01T10:00:00-03:00", async () => {
      const decision = nuevoId("dst");
      await sql`
        insert into trafico.decisiones_de_sistema
          (id, empresa_id, linea, firma_del_contrato, toma_de_posesion, decision, decidida_el, registrado_por)
        values (${decision}, 'concesionaria', 'belgrano', '2026-12-15', '2027-03-01', 'mantener_bcyl', '2027-01-31',
                'usuario:prueba')`.execute(base.db);
      await sql`
        insert into trafico.comunicaciones_de_sistema
          (id, empresa_id, decision_id, decision, comunicada_el, referencia, clave, version_archivo, huella, tipo, tamano,
           registrada_por)
        values (${nuevoId("cst")}, 'concesionaria', ${decision}, 'mantener_bcyl', '2027-01-31', 'NO-1', 'trafico/x', 'v1',
                ${"a".repeat(64)}, 'application/pdf', 100, 'usuario:prueba')`.execute(base.db);
    });
    expect(await pendientes()).toEqual([
      ["san-martin", 27],
      ["urquiza", 27],
    ]);
  }, 60_000);

  it("REQ-STC-002: una licencia renovada desde su vencimiento no se avisa como vencida, aunque se haya cargado después", async () => {
    // Venció el jueves; el lunes se carga la renovación, que rige desde el viernes.
    const sistema = await sembrarLicencia("belgrano", "2027-01-28");
    await correrOtroDia(STC, "2027-01-29T06:17:00-03:00", "2027-02-01T10:00:00-03:00", () =>
      renovar(sistema, "2027-01-29"),
    );
    expect(await vencidas()).toEqual([]);
  }, 60_000);
});
