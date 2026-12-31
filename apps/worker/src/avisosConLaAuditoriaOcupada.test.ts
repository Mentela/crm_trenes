// Los avisos diarios de STC y de tráfico cuando la auditoría está ocupada a su hora (T1-667): el worker real, compuesto como
// en principal.ts y con la credencial de producción (crm_worker, ADR 0018), contra una base efímera con pg-boss. La cabeza
// de la auditoría la toma de verdad otra conexión, así que cada intento espera lo que espera en producción y falla con
// `auditoria-ocupada`. Lo único que no se espera es el turno del reintento: se comprueba la hora que le puso pg-boss y
// después se adelanta en su tabla (`adelantar`). Cuando el test hace pasar el tiempo, corre lo mismo el reloj del worker y
// la hora en que se encoló el trabajo.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId, relojFijo } from "@crm/nucleo";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { marcarBase } from "./pruebas.test-utils.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "./worker.ts";

const STC = "stc.avisos-de-licencia";
const TRAFICO = "trafico.avisos-de-comunicacion";
const CONCESION = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_FIRMA_DEL_CONTRATO: "2026-11-01",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
};
/** Viernes hábil a 30 días del último día antes de la TdP. El 30 es sábado: lo vencido no se avisa. */
const VIERNES = "2027-01-29T06:17:00-03:00";
const MINUTO_MS = 60_000;
/** El primer intento y sus seis reintentos. */
const INTENTOS = 7;

let base: BaseDePrueba;
let workers: Worker[] = [];
const conectar = () => base.pool.connect();
type Conexion = Awaited<ReturnType<typeof conectar>>;
let ocupantes: Conexion[] = [];
let reloj: ReturnType<typeof relojFijo>;
let lineas: { msg: string; tarea?: string; falla?: { codigo?: string } }[] = [];

beforeEach(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
  lineas = [];
}, 60_000);

afterEach(async () => {
  for (const ocupante of ocupantes) ocupante.release(true);
  ocupantes = [];
  for (const worker of workers) await worker.detener();
  workers = [];
  await base?.cerrar();
}, 60_000);

async function arrancar(ahora: string, cuantos = 1): Promise<Worker> {
  reloj = relojFijo(ahora);
  for (let i = 0; i < cuantos; i++) {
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
      ...componerModulos({ configuracion: leerConfiguracionDeLosModulos(CONCESION), reloj }),
      log: pino({}, { write: (linea: string) => lineas.push(JSON.parse(linea)) }),
    });
    workers.push(worker);
    await worker.iniciar();
  }
  return workers[0] as Worker;
}

/** Otra conexión con una transacción abierta; al terminar el test se corta. */
async function otraConexion(): Promise<Conexion> {
  const cliente = await conectar();
  ocupantes.push(cliente);
  await cliente.query("begin");
  return cliente;
}

/** Toma la cabeza de la auditoría como cualquier escritura larga, hasta que se llame a lo que devuelve. */
async function ocuparLaAuditoria(): Promise<() => Promise<unknown>> {
  const otra = await otraConexion();
  await otra.query("select secuencia from auditoria.tomar_cabeza()");
  return () => otra.query("rollback");
}

type Trabajo = { estado: string; reintento: number; tope: number; esperaS: number };

async function trabajo(id: string): Promise<Trabajo> {
  const { rows } = await base.pool.query<Trabajo>(
    `select state::text as estado, retry_count as reintento, retry_limit as tope,
            extract(epoch from start_after - clock_timestamp())::float8 as "esperaS"
       from pgboss.job where id = $1`,
    [id],
  );
  return rows[0] as Trabajo;
}

/** Espera a que el trabajo termine el intento número `reintento` (0, el primero) y quede en `estado`. */
const quedar = (id: string, estado: string, reintento: number) =>
  vi.waitFor(
    async () => {
      const actual = await trabajo(id);
      expect({ estado: actual.estado, reintento: actual.reintento }).toEqual({ estado, reintento });
      return actual;
    },
    { timeout: 20_000, interval: 50 },
  );

/** Como si ya hubiera llegado la hora del reintento que puso pg-boss. */
const adelantar = (id: string) =>
  base.pool.query("update pgboss.job set start_after = now() where id = $1 and state = 'retry'", [id]);

/** Pasa el tiempo, a la vez, para el reloj del worker y para los trabajos que ya estaban encolados. */
async function pasar(ms: number) {
  reloj.avanzar(ms);
  await base.pool.query("update pgboss.job set created_on = created_on - $1 * interval '1 ms' where name = any($2)", [
    ms,
    [STC, TRAFICO],
  ]);
}

const encolar = (worker: Worker, nombre: string) => worker.ejecutarAhora(nombre);

/** Una línea con su licencia vencida: avisa cada día hábil (contrato 7.7.2). */
const sembrarLicenciaVencida = (linea: string) =>
  sql`
    insert into stc.sistemas_conectados
      (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
       instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
    values (${nuevoId("sco")}, 'concesionaria', ${linea}, 'stc_bcyl', 'STC', 'licencia', ${`LIC-${linea}`}, '2026-01-01',
            '2027-01-20', '2026-01-01', '2087-02-28', 'usuario:prueba')`.execute(base.db);

type Emitido = { avisoId: string; linea: string; restanteDias: number };

async function emitidos(tipo: string): Promise<Emitido[]> {
  const { rows } = await sql<{ datos: Emitido }>`
    select datos from eventos.outbox where tipo = ${tipo} order by seq`.execute(base.db);
  return rows.map((r) => r.datos);
}

const vencidas = async () =>
  (await emitidos("stc.licencia-vencida")).map(({ linea, restanteDias }) => [linea, restanteDias]);
const pendientes = async () =>
  (await emitidos("trafico.comunicacion-del-sistema-pendiente")).map(({ linea, restanteDias }) => [
    linea,
    restanteDias,
  ]);
const fallidos = (tarea: string) => lineas.filter((l) => l.msg === `falló un intento de la tarea ${tarea}`);

describe("los avisos diarios con la auditoría ocupada (T1-667)", () => {
  it("REQ-STC-002: reintenta con una espera que crece y suma al menos una hora; cuando la auditoría se libera, el aviso sale una vez", async () => {
    // Contrato 7.7.2: licencias vigentes. Con los reintentos de pg-boss por omisión, los tres se agotaban seguidos.
    await sembrarLicenciaVencida("belgrano");
    const worker = await arrancar(VIERNES);
    const liberar = await ocuparLaAuditoria();
    const id = await encolar(worker, STC);

    const esperas: number[] = [];
    for (let reintento = 0; reintento < INTENTOS - 1; reintento++) {
      esperas.push((await quedar(id, "retry", reintento)).esperaS);
      if (reintento === INTENTOS - 2) await liberar();
      await adelantar(id);
    }
    await quedar(id, "completed", INTENTOS - 1);

    // Lo que puso pg-boss, sin adelantar: cada espera cae en su franja (un minuto, dos, cuatro… hasta media hora).
    for (const [i, espera] of esperas.entries()) {
      const minima = Math.min(1800, 60 * 2 ** i);
      expect(espera, `la espera ${i + 1}`).toBeGreaterThan(minima - 5);
      expect(espera, `la espera ${i + 1}`).toBeLessThanOrEqual(Math.min(1800, minima * 2));
    }
    expect(esperas.reduce((suma, espera) => suma + espera, 0)).toBeGreaterThanOrEqual(3600);
    expect(await vencidas()).toEqual([["belgrano", -9]]);
    // Un intento que falla queda en el log, como antes.
    expect(fallidos(STC).map((l) => l.falla?.codigo)).toEqual(Array(INTENTOS - 1).fill("auditoria-ocupada"));
  }, 90_000);

  it("REQ-TRA-002: si la auditoría no se libera nunca, los intentos se agotan, cada uno queda en el log y la corrida siguiente avisa", async () => {
    // Contrato 5.2.1 inc. 7 y 5.2.2 inc. 2: el sistema de tráfico, decidido y comunicado.
    const worker = await arrancar(VIERNES);
    const liberar = await ocuparLaAuditoria();
    const id = await encolar(worker, TRAFICO);
    for (let reintento = 0; reintento < INTENTOS - 1; reintento++) {
      await quedar(id, "retry", reintento);
      await adelantar(id);
    }
    await quedar(id, "failed", INTENTOS - 1);
    expect(fallidos(TRAFICO).map((l) => l.falla?.codigo)).toEqual(Array(INTENTOS).fill("auditoria-ocupada"));
    expect(await pendientes()).toEqual([]);

    await liberar();
    await quedar(await encolar(worker, TRAFICO), "completed", 0);
    expect(await pendientes()).toEqual([
      ["belgrano", 30],
      ["san-martin", 30],
      ["urquiza", 30],
    ]);
  }, 90_000);

  it("REQ-STC-002 y REQ-TRA-002: el reintento que cae después de la medianoche avisa con la fecha del día en que tenía que salir", async () => {
    // El viernes a las 23:50, con el reintento a las 0:20 del sábado, que no es hábil: con la fecha del sábado, la licencia
    // vencida no avisaría y los días que faltan serían otros.
    await sembrarLicenciaVencida("belgrano");
    const worker = await arrancar("2027-01-29T23:50:00-03:00");
    const liberar = await ocuparLaAuditoria();
    const ids = [await encolar(worker, STC), await encolar(worker, TRAFICO)];
    for (const id of ids) await quedar(id, "retry", 0);

    await pasar(30 * MINUTO_MS);
    await liberar();
    for (const id of ids) {
      await adelantar(id);
      await quedar(id, "completed", 1);
    }

    expect(await vencidas()).toEqual([["belgrano", -9]]);
    const { rows } = await sql<{ dia: string }>`
      select dia::text from stc.avisos_de_linea where motivo = 'instrumento-vencido'`.execute(base.db);
    expect(rows).toEqual([{ dia: "2027-01-29" }]);
    expect(await pendientes()).toEqual([
      ["belgrano", 30],
      ["san-martin", 30],
      ["urquiza", 30],
    ]);
  }, 60_000);

  it("REQ-STC-002: un intento que se corta a la mitad deja los avisos que ya salieron, y el reintento agrega solo los que faltan", async () => {
    await sembrarLicenciaVencida("belgrano");
    await sembrarLicenciaVencida("san-martin");
    const worker = await arrancar(VIERNES);
    // Otra corrida a medias tiene el aviso de San Martín: la tarea avisa Belgrano y se queda esperándola. Recién ahí se
    // ocupa la auditoría, y al deshacerse la otra corrida el aviso de San Martín no se puede auditar.
    const otra = await otraConexion();
    await otra.query(
      `insert into stc.avisos_de_linea (id, empresa_id, linea, motivo, sistema_id, instrumento_referencia, vence_el, dia,
                                        conservar_hasta)
       select $1, empresa_id, linea, 'instrumento-vencido', id, instrumento_referencia, instrumento_vence_el, '2027-01-29',
              conservar_hasta
         from stc.sistemas_conectados where linea = 'san-martin'`,
      [nuevoId("avs")],
    );
    const id = await encolar(worker, STC);
    await vi.waitFor(async () => expect(await vencidas()).toEqual([["belgrano", -9]]), { timeout: 20_000 });
    const [primero] = await emitidos("stc.licencia-vencida");
    const liberar = await ocuparLaAuditoria();
    await otra.query("rollback");
    await quedar(id, "retry", 0);
    expect(await vencidas()).toEqual([["belgrano", -9]]);

    await liberar();
    await adelantar(id);
    await quedar(id, "completed", 1);
    expect(await vencidas()).toEqual([
      ["belgrano", -9],
      ["san-martin", -9],
    ]);
    expect((await emitidos("stc.licencia-vencida"))[0]).toEqual(primero);
  }, 60_000);

  it("REQ-STC-002: un trabajo que espera su reintento no tapa la corrida del día siguiente, ni al revés; cada uno avisa su día y nunca corren a la vez", async () => {
    await sembrarLicenciaVencida("belgrano");
    // Jueves, con dos workers: la cola `singleton` es la que impide que corran dos a la vez.
    const worker = await arrancar("2027-01-28T06:17:00-03:00", 2);
    const liberar = await ocuparLaAuditoria();
    const delJueves = await encolar(worker, STC);
    await quedar(delJueves, "retry", 0);
    await liberar();

    // Al día siguiente el reintento sigue esperando (el worker estuvo apagado) y la corrida del viernes entra igual.
    await pasar(24 * 60 * MINUTO_MS);
    const otra = await otraConexion();
    await otra.query(
      `insert into stc.avisos_de_linea (id, empresa_id, linea, motivo, sistema_id, instrumento_referencia, vence_el, dia,
                                        conservar_hasta)
       select $1, empresa_id, linea, 'instrumento-vencido', id, instrumento_referencia, instrumento_vence_el, '2027-01-29',
              conservar_hasta
         from stc.sistemas_conectados`,
      [nuevoId("avs")],
    );
    const delViernes = await encolar(worker, STC);
    await vi.waitFor(async () => expect((await trabajo(delViernes)).estado).toBe("active"), { timeout: 20_000 });

    // Con la del viernes en curso le llega la hora al reintento del jueves: el otro worker lo deja en la cola.
    await adelantar(delJueves);
    await new Promise((listo) => setTimeout(listo, 2500));
    expect((await trabajo(delJueves)).estado).toBe("retry");
    expect((await trabajo(delViernes)).estado).toBe("active");

    await otra.query("rollback");
    await quedar(delViernes, "completed", 0);
    await quedar(delJueves, "completed", 1);
    expect(await vencidas()).toEqual([
      ["belgrano", -9],
      ["belgrano", -8],
    ]);
  }, 90_000);

  it("REQ-STC-002 y REQ-TRA-002: el cron de cada tarea de una vez por día guarda la misma espera que un envío a mano", async () => {
    await arrancar(VIERNES);
    const { rows } = await base.pool.query<{ name: string; cron: string }>(
      `select name, cron from pgboss.schedule
        where (options->>'retryLimit')::int = 6 and (options->>'retryDelay')::int = 60
          and (options->>'retryBackoff')::boolean and (options->>'retryDelayMax')::int = 1800
        order by name`,
    );
    expect(rows).toEqual([
      { name: "exportacion.vencer-pedidos", cron: "17 3 * * *" },
      { name: STC, cron: "17 6 * * *" },
      { name: "sucesos.relojes-del-plan-de-respuesta", cron: "13 6 * * *" },
      { name: "sucesos.remision-del-registro-semestral", cron: "37 6 * * *" },
      { name: TRAFICO, cron: "23 6 * * *" },
    ]);
  }, 60_000);
});
