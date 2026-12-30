// Lo que queda guardado cuando una exportación agota los reintentos (T1-512; Ley 25.326, art. 4; contrato 24.3.3;
// técnico 9.2.6). El mensaje de un error de la base puede citar un valor: solo va al log del worker. PostgreSQL y
// pg-boss reales, con el worker como en producción: `crm_worker` atiende la cola y escribe por la capa de aplicación.
import { rm } from "node:fs/promises";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { marcarBase } from "../pruebas.test-utils.ts";
import type { TrabajoADemanda } from "../trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "../worker.ts";
import { crearTrabajoDeExportacionCompleta, type DependenciasDeExportacionCompleta } from "./exportacionCompleta.ts";
import {
  auditoriaDelPedido,
  filaDelPedido,
  type LineaDeLog,
  logDePrueba,
  pedidoAprobado,
} from "./pruebas.test-utils.ts";

// El `rm` de siempre, salvo en el test que lo hace fallar.
vi.mock("node:fs/promises", async (importar) => {
  const real = await importar<typeof import("node:fs/promises")>();
  return { ...real, rm: vi.fn(real.rm) };
});

const TRABAJO = "exportacion.completa";
/** El valor de una fila que PostgreSQL cita en su mensaje; otro en cada test, porque lo auditado no se borra. */
const valorDe = (documento: string) => `Juana Pérez, DNI ${documento}`;

let base: BaseDePrueba;
const workers: Worker[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 60_000);

afterEach(async () => {
  for (const worker of workers.splice(0)) await worker.detener();
  await base.pool.query("drop trigger if exists romper_t1_512 on auditoria.registro");
  await base.pool.query("drop function if exists public.romper_t1_512()");
  await base.pool.query("delete from pgboss.job where name = $1", [TRABAJO]);
});

afterAll(() => base?.cerrar());

/** Al auditar `accion`, PostgreSQL rechaza un texto que no es un entero y lo cita: `invalid input syntax … "<valor>"`. */
async function romperAlAuditar(accion: string, valor: string) {
  await base.pool.query(`create function public.romper_t1_512() returns trigger language plpgsql as $$
    declare n integer; begin n := '${valor}'::text::integer; return new; end $$`);
  await base.pool.query(`create trigger romper_t1_512 before insert on auditoria.registro for each row
    when (new.accion = '${accion}') execute function public.romper_t1_512()`);
}

async function iniciar(cola: DependenciasDeExportacionCompleta["cola"], observar = {}) {
  const { log, lineas } = logDePrueba();
  const noSube = async () => {
    throw new Error("este test no llega a subir");
  };
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: base.urlExportacion,
    almacen: { subir: noSube, borrar: noSube },
    vencimientoDias: 7,
    cola: { esperaSegundos: 0, ...cola },
    observar,
  });
  const worker = crearWorker({
    configuracion: {
      produccion: true,
      databaseUrl: base.urlWorker,
      despachoCadaMs: 100,
      sondeoSegundos: 0.5,
      cronSegundos: 1,
      apagadoMaxMs: 10_000,
      nivelDeLog: "silent",
    },
    trabajos: [trabajo as TrabajoADemanda],
    log,
  });
  workers.push(worker);
  await worker.iniciar();
  return lineas;
}

/** Espera a que pg-boss dé por fallido el trabajo, ya sin reintentos, y devuelve lo que guardó. */
const trabajoFallido = () =>
  vi.waitFor(
    async () => {
      const { rows } = await base.pool.query<{ state: string; output: { name: string; message: string } }>(
        "select state::text, output from pgboss.job where name = $1",
        [TRABAJO],
      );
      expect(rows.map((r) => r.state)).toEqual(["failed"]);
      return rows[0]?.output;
    },
    { timeout: 30_000, interval: 100 },
  );

/** Las tablas de toda la base (con las de pg-boss) que tienen `valor` en alguna fila. */
async function tablasCon(valor: string): Promise<string[]> {
  const { rows } = await base.pool.query<{ tabla: string }>(
    `select format('%I.%I', schemaname, tablename) as tabla from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema') order by 1`,
  );
  const con: string[] = [];
  for (const { tabla } of rows) {
    const { rowCount } = await base.pool.query(
      `select 1 from ${tabla} t where position($1 in to_jsonb(t)::text) > 0 limit 1`,
      [valor],
    );
    if (rowCount) con.push(tabla);
  }
  return con;
}

const erroresEn = (lineas: readonly LineaDeLog[], msg: string) =>
  lineas.filter((l) => l.msg === msg).map((l) => l as LineaDeLog & { falla: Record<string, unknown> });

describe("un error de la base que cita un valor, con los reintentos agotados", () => {
  it("REQ-PLA-003 y REQ-PLA-011: el valor no queda en el pedido, la auditoría, los eventos ni la cola, y en el log está la falla sin el valor", async () => {
    const valor = valorDe("20111222");
    await romperAlAuditar("exportar", valor);
    const lineas = await iniciar({ reintentos: 1 });
    const pedidoId = await pedidoAprobado(base, { publicarEvento: true });

    const salida = await trabajoFallido();

    const motivo =
      "reintentos agotados: DatabaseError 22P02. En el log del worker quedó dónde falló, sin el mensaje del error";
    expect(await filaDelPedido(base, pedidoId)).toMatchObject({ estado: "fallido", motivo_de_falla: motivo });
    const falla = (await auditoriaDelPedido(base, pedidoId)).filter((a) => a.accion === "fallar");
    expect(falla.map((a) => a.despues.motivoDeFalla)).toEqual([motivo]);
    expect(salida).toMatchObject({
      name: "TrabajoFallido",
      message:
        "falló exportacion.completa: DatabaseError 22P02. En el log del worker quedó dónde falló, sin el mensaje del error",
    });
    for (const parte of [valor, "20111222", "invalid input syntax"]) expect(await tablasCon(parte)).toEqual([]);
    // El pedido sí está: la búsqueda recorre las tablas que importan.
    expect(await tablasCon(pedidoId)).toEqual(
      expect.arrayContaining(["auditoria.registro", "eventos.outbox", "exportacion.pedidos"]),
    );

    // Los dos intentos dejan su falla en el log, sin el valor.
    const errores = erroresEn(lineas, "falló un intento del trabajo");
    expect(errores.map((l) => [l.trabajo, l.intento, l.ultimoIntento])).toEqual([
      [TRABAJO, 1, false],
      [TRABAJO, 2, true],
    ]);
    for (const { falla } of errores) expect(falla).toMatchObject({ clase: "DatabaseError", codigo: "22P02" });
    for (const parte of [valor, "20111222", "invalid input"]) expect(JSON.stringify(lineas)).not.toContain(parte);
  }, 60_000);

  it("REQ-PLA-003 y REQ-PLA-011: si no deja ni cargar el pedido, el valor tampoco queda en la cola", async () => {
    const valor = valorDe("20333444");
    await romperAlAuditar("cargar-para-exportar", valor);
    const lineas = await iniciar({ reintentos: 0 });
    const pedidoId = await pedidoAprobado(base, { publicarEvento: true });

    await trabajoFallido();

    expect(await filaDelPedido(base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "reintentos agotados: no se pudo cargar el pedido",
    });
    expect(await tablasCon(valor)).toEqual([]);
    expect(erroresEn(lineas, "falló un intento del trabajo").map((l) => l.falla)).toMatchObject([
      { clase: "DatabaseError", codigo: "22P02" },
    ]);
    expect(JSON.stringify(lineas)).not.toContain(valor);
  }, 60_000);

  it("REQ-PLA-011: si además no se puede borrar la carpeta temporal, los dos errores quedan en el log", async () => {
    const valor = valorDe("20777888");
    let carpeta = "";
    const lineas = await iniciar(
      { reintentos: 0 },
      {
        async alCrearCarpeta(creada: string) {
          carpeta = creada;
          vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("EBUSY: ocupada"), { code: "EBUSY" }));
        },
        async alAbrirFoto() {
          throw new RangeError(`causa con ${valor}`);
        },
      },
    );
    const pedidoId = await pedidoAprobado(base, { publicarEvento: true });

    const salida = await trabajoFallido();
    expect(vi.mocked(rm)).toHaveBeenCalledWith(carpeta, expect.anything());
    await rm(carpeta, { recursive: true, force: true });

    expect(salida?.message).toContain("falló exportacion.completa: RangeError.");
    expect(await filaDelPedido(base, pedidoId)).toMatchObject({
      motivo_de_falla:
        "reintentos agotados: RangeError. En el log del worker quedó dónde falló, sin el mensaje del error",
    });
    expect(erroresEn(lineas, "falló un intento del trabajo").map((l) => l.falla)).toMatchObject([
      { clase: "RangeError" },
    ]);
    expect(erroresEn(lineas, "no se pudo borrar la carpeta temporal").map((l) => l.falla)).toMatchObject([
      { clase: "Error", codigo: "EBUSY" },
    ]);
    expect(JSON.stringify(lineas)).not.toContain(valor);
  }, 60_000);

  it("REQ-PLA-011: si el trabajo vence, el error que lo cortó queda en el log y no en la base", async () => {
    const valor = valorDe("20555666");
    const lineas = await iniciar(
      { reintentos: 0, vencimientoSegundos: 1 },
      {
        async alAbrirFoto() {
          await new Promise((listo) => setTimeout(listo, 2500));
          throw new RangeError(`corte con ${valor}`);
        },
      },
    );
    const pedidoId = await pedidoAprobado(base, { publicarEvento: true });

    await vi.waitFor(
      async () =>
        expect(await filaDelPedido(base, pedidoId)).toMatchObject({
          estado: "fallido",
          motivo_de_falla: "venció el trabajo",
        }),
      { timeout: 30_000, interval: 100 },
    );

    expect(await tablasCon(valor)).toEqual([]);
    expect(erroresEn(lineas, "la exportación completa venció").map((l) => l.falla)).toMatchObject([
      { clase: "RangeError" },
    ]);
    expect(JSON.stringify(lineas)).not.toContain(valor);
  }, 60_000);
});
