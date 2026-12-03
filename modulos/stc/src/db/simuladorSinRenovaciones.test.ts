// Contrato 7.7.2: el simulador no lleva licencia ni contrato. Los triggers `stc.renovacion_de_sistema_real()` y
// `stc.simulador_sin_renovaciones()` lo cuidan en la base aunque el código no pase por los casos de uso; acá se prueba
// que dos transacciones a la vez (una carga una renovación, otra pasa el sistema a simulador) no los salteen
// (REQ-STC-002, T1-121). Contra PostgreSQL real (ADR 0006), con la conexión de la aplicación (crm_app).
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesStc } from "./migraciones.ts";

let base: BaseDePrueba;

/** Una conexión propia del pool, para abrir dos transacciones a la vez. */
type Cliente = NonNullable<Parameters<Parameters<BaseDePrueba["poolApp"]["connect"]>[0]>[1]>;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesStc]);
});

afterAll(() => base?.cerrar());

let secuencia = 0;

/** Un sistema real nuevo, en una línea y fecha propias para no chocar con el `unique` por línea y fecha. */
async function sistemaReal(): Promise<string> {
  secuencia += 1;
  const id = `sco_00000000-0000-4000-8000-${String(secuencia).padStart(12, "0")}`;
  await base.pool.query(
    `insert into stc.sistemas_conectados
       (id, empresa_id, linea, tipo, nombre, instrumento_tipo, instrumento_referencia, instrumento_vigente_desde,
        instrumento_vence_el, rige_desde, conservar_hasta, registrado_por)
     values ($1, 'concesionaria', 'urquiza', 'stc_bcyl', 'STC de BCyL', 'licencia', 'LIC-1', '2027-01-01',
             '2028-12-31', $2, '2087-02-28', 'usuario:u')`,
    [id, `2027-03-${String(secuencia).padStart(2, "0")}`],
  );
  return id;
}

const insertarRenovacion = (cliente: Cliente, sistema: string) =>
  cliente.query(
    `insert into stc.renovaciones
       (id, empresa_id, linea, sistema_id, tipo, referencia, vigente_desde, vence_el, conservar_hasta, registrado_por)
     values ('ren_' || gen_random_uuid(), 'concesionaria', 'urquiza', $1, 'licencia', 'LIC-2', '2029-01-01',
             '2030-12-31', '2087-02-28', 'usuario:u')`,
    [sistema],
  );

const pasarASimulador = (cliente: Cliente, sistema: string) =>
  cliente.query(
    `update stc.sistemas_conectados
        set tipo = 'simulador', instrumento_tipo = null, instrumento_referencia = null,
            instrumento_vigente_desde = null, instrumento_vence_el = null
      where id = $1`,
    [sistema],
  );

/**
 * Espera a que la sentencia en curso de `pid` quede esperando un bloqueo, o a que termine (sin el bloqueo no espera
 * nada y la carrera se resuelve mal: el test lo detecta al ver el resultado).
 */
async function hastaQueEspereOTermine(pid: number, sentencia: Promise<unknown>): Promise<void> {
  let termino = false;
  void sentencia.then(
    () => {
      termino = true;
    },
    () => {
      termino = true;
    },
  );
  for (let intento = 0; intento < 200 && !termino; intento++) {
    const { rows } = await base.pool.query<{ espera: string | null }>(
      "select wait_event_type as espera from pg_stat_activity where pid = $1",
      [pid],
    );
    if (rows[0]?.espera === "Lock") return;
    await new Promise((listo) => setTimeout(listo, 10));
  }
}

async function dosConexiones() {
  const [a, b] = await Promise.all([base.poolApp.connect(), base.poolApp.connect()]);
  const pid = async (c: Cliente) => (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid;
  return { a, b, pidA: (await pid(a)) as number, pidB: (await pid(b)) as number };
}

async function renovacionesDelSimulador(sistema: string) {
  const { rows } = await base.pool.query<{ n: number }>(
    `select count(*)::int as n from stc.renovaciones r join stc.sistemas_conectados s on s.id = r.sistema_id
      where s.id = $1 and s.tipo = 'simulador'`,
    [sistema],
  );
  return rows[0]?.n;
}

describe("simulador sin renovaciones con dos transacciones a la vez (contrato 7.7.2)", () => {
  it("REQ-STC-002: si una transacción pasa el sistema a simulador y otra carga una renovación a la vez, la renovación se rechaza", async () => {
    const sistema = await sistemaReal();
    const { a, b, pidB } = await dosConexiones();
    try {
      await a.query("begin");
      await pasarASimulador(a, sistema);
      await b.query("begin");
      const carga = insertarRenovacion(b, sistema);
      carga.catch(() => {});
      await hastaQueEspereOTermine(pidB, carga);
      await a.query("commit");
      await expect(carga).rejects.toMatchObject({ code: "23514" });
      await b.query("rollback");
    } finally {
      await a.query("rollback").catch(() => {});
      await b.query("rollback").catch(() => {});
      a.release();
      b.release();
    }
    expect(await renovacionesDelSimulador(sistema)).toBe(0);
  });

  it("REQ-STC-002: si una transacción carga una renovación y otra pasa el sistema a simulador a la vez, el cambio a simulador se rechaza", async () => {
    const sistema = await sistemaReal();
    const { a, b, pidA } = await dosConexiones();
    try {
      await b.query("begin");
      await insertarRenovacion(b, sistema);
      await a.query("begin");
      const cambio = pasarASimulador(a, sistema);
      cambio.catch(() => {});
      await hastaQueEspereOTermine(pidA, cambio);
      await b.query("commit");
      await expect(cambio).rejects.toMatchObject({ code: "23514" });
      await a.query("rollback");
    } finally {
      await a.query("rollback").catch(() => {});
      await b.query("rollback").catch(() => {});
      a.release();
      b.release();
    }
    expect(await renovacionesDelSimulador(sistema)).toBe(0);
  });
});
