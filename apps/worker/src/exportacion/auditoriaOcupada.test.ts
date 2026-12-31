// La exportación completa con la auditoría ocupada (T1-649; REQ-PLA-011 y REQ-PLA-003; técnico 9.2.6), contra PostgreSQL y
// S3 reales. La cabeza de la auditoría la toma de verdad otra conexión, así que cada escritura espera lo que espera en
// producción y falla con `auditoria-ocupada`. El pedido lo avanza `crm_app`; en la cola real, `crm_worker` (ADR 0018).
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { crearTareaDeVencimiento, MOTIVO_EN_CURSO_SIN_TERMINAR } from "@crm/exportacion/worker";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { marcarBase } from "../pruebas.test-utils.ts";
import type { ContextoDeTrabajo, TrabajoADemanda } from "../trabajos.ts";
import { crearWorker, type Worker } from "../worker.ts";
import { crearTrabajoDeExportacionCompleta, type DependenciasDeExportacionCompleta } from "./exportacionCompleta.ts";
import {
  auditoriaDelPedido,
  carpetasTemporales,
  clavesDelPedido,
  type EntornoDeExportacion,
  filaDelPedido,
  type LineaDeLog,
  logDePrueba,
  pedidoAprobado,
  prepararEntornoDeExportacion,
} from "./pruebas.test-utils.ts";

// El `rm` de siempre, salvo en los tests que lo demoran o lo hacen fallar.
vi.mock("node:fs/promises", async (importar) => {
  const real = await importar<typeof import("node:fs/promises")>();
  return { ...real, rm: vi.fn(real.rm) };
});

const TRABAJO = "exportacion.completa";
const OCUPADA = { codigo: "auditoria-ocupada" };
const AL_MARCARLA = "la auditoría está ocupada: se vuelve a intentar marcar lista la exportación ya subida";
const AL_ANOTAR = "la auditoría está ocupada: se vuelve a intentar anotar que la exportación falló";
const SIN_ANOTAR = "la exportación falló y el pedido no se pudo pasar a fallido";

let entorno: EntornoDeExportacion;
let soltar: (() => Promise<void>) | undefined;
const workers: Worker[] = [];

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
  await marcarBase(entorno.base);
}, 60_000);

afterEach(async () => {
  await soltar?.();
  for (const worker of workers.splice(0)) await worker.detener();
  await entorno.base.pool.query("drop trigger if exists romper_t1_649 on auditoria.registro");
  await entorno.base.pool.query("drop function if exists public.romper_t1_649()");
}, 60_000);

afterAll(() => entorno?.cerrar());

/** Otra conexión toma la cabeza, como una escritura larga, y la suelta con `soltar` o a los `duranteMs`. */
async function ocuparLaAuditoria(duranteMs?: number) {
  if (soltar) return;
  const otra = await entorno.base.pool.connect();
  await otra.query("begin");
  await otra.query("select secuencia from auditoria.tomar_cabeza()");
  let reloj: NodeJS.Timeout | undefined;
  soltar = async () => {
    soltar = undefined;
    clearTimeout(reloj);
    await otra.query("rollback");
    otra.release();
  };
  if (duranteMs !== undefined) reloj = setTimeout(() => void soltar?.(), duranteMs);
}

/** La base rechaza el registro de `accion` con un error que no es el de la auditoría ocupada. */
async function romperAlAuditar(accion: string) {
  await entorno.base.pool.query(`create function public.romper_t1_649() returns trigger language plpgsql as $$
    begin raise exception 'otra falla'; end $$`);
  await entorno.base.pool.query(`create trigger romper_t1_649 before insert on auditoria.registro for each row
    when (new.accion = '${accion}') execute function public.romper_t1_649()`);
}

/** El almacén de verdad: cuenta lo que se sube y se borra, y avisa con cada paquete ya subido. */
function almacenObservado(alSubir: () => Promise<unknown> = async () => undefined) {
  const cuenta = { subidas: 0, borradas: 0 };
  const almacen: DependenciasDeExportacionCompleta["almacen"] = {
    async subir(entrada) {
      const guardada = await entorno.almacen.subir(entrada);
      cuenta.subidas++;
      await alSubir();
      return guardada;
    },
    async borrar(cual) {
      cuenta.borradas++;
      await entorno.almacen.borrar(cual);
    },
  };
  return { almacen, cuenta };
}

const trabajo = (cambios: Partial<DependenciasDeExportacionCompleta> = {}) =>
  crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
    // Alcanza para lo que mira cada test: la cadena entera y un esquema.
    esquemas: async () => ["exportacion"],
    ...cambios,
  });

function contexto(cambios: Partial<ContextoDeTrabajo> = {}) {
  const { log, lineas } = logDePrueba();
  const ctx: ContextoDeTrabajo = {
    trabajoId: randomUUID(),
    db: entorno.base.dbApp as unknown as Kysely<object>,
    log,
    senal: new AbortController().signal,
    intento: 1,
    ultimoIntento: false,
    apagando: () => false,
    ...cambios,
  };
  return { ctx, lineas };
}

const acciones = async (pedidoId: string) => (await auditoriaDelPedido(entorno.base, pedidoId)).map((a) => a.accion);
const cuantas = async (pedidoId: string, accion: string) =>
  (await acciones(pedidoId)).filter((a) => a === accion).length;
const con = (lineas: readonly LineaDeLog[], msg: string) => lineas.filter((l) => l.msg === msg);

/** La tarea diaria, 25 h después y sin ningún trabajo vivo del pedido. */
async function correrLaTareaDeCierre() {
  const reloj = { ahora: () => new Date(Date.now() + 25 * 60 * 60 * 1000) };
  const tarea = crearTareaDeVencimiento({ trabajos: { estadosDelPedido: async () => ["failed"] }, reloj });
  await tarea.manejar({
    trabajoId: randomUUID(),
    db: entorno.base.dbApp as unknown as Kysely<object>,
    senal: new AbortController().signal,
  });
}

/** Un registro alterado, salteando los triggers, mientras corre `correrlo`. */
async function conLaCadenaRota(correrlo: () => Promise<void>) {
  const { rows } = await sql<{ secuencia: string; accion: string }>`
    select secuencia, accion from auditoria.registro order by secuencia limit 1`.execute(entorno.base.db);
  const primero = rows[0];
  if (!primero) throw new Error("sin registros de auditoría");
  const alterar = (accion: string) =>
    entorno.base.db.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`update auditoria.registro set accion = ${accion} where secuencia = ${primero.secuencia}`.execute(trx);
    });
  await alterar("alterada");
  try {
    await correrlo();
  } finally {
    await alterar(primero.accion);
  }
}

describe("marcarla lista con la auditoría ocupada", () => {
  it("REQ-PLA-011: se reintenta solo ese paso: queda lista con el mismo paquete, sin generarlo ni subirlo otra vez", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { almacen, cuenta } = almacenObservado(() => ocuparLaAuditoria(3000));
    const { ctx, lineas } = contexto();

    await trabajo({ almacen }).manejar({ pedidoId }, ctx);

    const clave = `exportaciones/pedidos/${pedidoId}/intento-1.tar`;
    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({ estado: "listo", intentos: 1, clave });
    expect(cuenta).toEqual({ subidas: 1, borradas: 0 });
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([clave]);
    expect(await acciones(pedidoId)).toEqual(["cargar-para-exportar", "iniciar", "exportar", "entregar"]);
    // Mientras espera, el log nombra la copia: si el proceso muriera, es lo único que la nombra.
    expect(con(lineas, AL_MARCARLA)[0]).toMatchObject({ pedidoId, clave, version: expect.any(String) });
    expect(await carpetasTemporales(entorno)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-011: agotados esos reintentos, borra el paquete, relanza y el pedido sigue en curso para el intento siguiente", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { almacen, cuenta } = almacenObservado(() => ocuparLaAuditoria());
    const { ctx, lineas } = contexto();

    await expect(
      trabajo({ almacen, esperasMs: { alMarcarlaLista: [50, 50] } }).manejar({ pedidoId }, ctx),
    ).rejects.toMatchObject(OCUPADA);

    expect(con(lineas, AL_MARCARLA)).toHaveLength(2);
    expect(cuenta).toEqual({ subidas: 1, borradas: 1 });
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");
    expect(await carpetasTemporales(entorno)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-011: si además no se puede borrar el paquete, la copia queda anotada en el log con su clave", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { almacen } = almacenObservado(() => ocuparLaAuditoria());
    const noBorra = async () => {
      throw new Error("el almacén no responde");
    };
    const { ctx, lineas } = contexto();
    const sinBorrar = trabajo({ almacen: { ...almacen, borrar: noBorra }, esperasMs: { alMarcarlaLista: [50] } });

    await expect(sinBorrar.manejar({ pedidoId }, ctx)).rejects.toMatchObject(OCUPADA);

    const [clave] = await clavesDelPedido(entorno, pedidoId);
    expect(clave).toBeTruthy();
    expect(con(lineas, "no se pudo borrar una exportación sin registrar")).toMatchObject([{ pedidoId, clave }]);
  }, 60_000);

  it("REQ-PLA-011: otro error al marcarla lista no se reintenta: borra el paquete y relanza", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    await romperAlAuditar("entregar");
    const { almacen, cuenta } = almacenObservado();
    const { ctx, lineas } = contexto();

    await expect(trabajo({ almacen }).manejar({ pedidoId }, ctx)).rejects.toThrow("otra falla");

    expect(con(lineas, AL_MARCARLA)).toEqual([]);
    expect(cuenta).toEqual({ subidas: 1, borradas: 1 });
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");
  }, 60_000);

  for (const { caso, apagando, estado, motivo } of [
    { caso: "se apaga el worker", apagando: true, estado: "en-curso", motivo: null },
    { caso: "vence el trabajo", apagando: false, estado: "fallido", motivo: "venció el trabajo" },
  ]) {
    it(`REQ-PLA-011: si ${caso} mientras espera, no la marca lista aunque la auditoría se libere, y borra el paquete`, async () => {
      const pedidoId = await pedidoAprobado(entorno.base);
      const { almacen, cuenta } = almacenObservado(() => ocuparLaAuditoria());
      const control = new AbortController();
      const { ctx, lineas } = contexto({ senal: control.signal, apagando: () => apagando });
      const corriendo = trabajo({ almacen, esperasMs: { alMarcarlaLista: [600_000] } })
        .manejar({ pedidoId }, ctx)
        .then(
          () => null,
          (error: unknown) => error,
        );
      await vi.waitFor(() => expect(con(lineas, AL_MARCARLA)).toHaveLength(1), { timeout: 30_000, interval: 20 });

      await soltar?.();
      control.abort(new Error("corte"));
      const error = await corriendo;

      if (apagando) expect(error).toMatchObject(OCUPADA);
      else expect(error).toBeNull();
      expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({ estado, motivo_de_falla: motivo });
      expect(cuenta).toEqual({ subidas: 1, borradas: 1 });
      expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
      expect(await cuantas(pedidoId, "entregar")).toBe(0);
      expect(await carpetasTemporales(entorno)).toEqual([]);
    }, 60_000);
  }

  it("REQ-PLA-011: dos corridas del mismo pedido que esperan a la vez dejan una sola entrega y un solo paquete", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    // Las dos terminan de subir antes de que la auditoría se ocupe: después, esperan juntas.
    let subidos = 0;
    let seguir!: () => void;
    const juntas = new Promise<void>((listo) => (seguir = listo));
    const { almacen, cuenta } = almacenObservado(async () => {
      if (++subidos === 2) {
        await ocuparLaAuditoria(3000);
        seguir();
      }
      await juntas;
    });
    const correr = () => trabajo({ almacen }).manejar({ pedidoId }, contexto().ctx);

    const resultados = await Promise.allSettled([correr(), correr()]);

    expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(resultados.find((r) => r.status === "rejected")).toMatchObject({
      reason: { codigo: "transicion-invalida" },
    });
    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("listo");
    expect(cuenta).toEqual({ subidas: 2, borradas: 1 });
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([fila.clave]);
    expect(await cuantas(pedidoId, "entregar")).toBe(1);
  }, 60_000);

  it("REQ-PLA-011: si el proceso muere mientras espera, el log ya nombró la copia y la tarea de cierre deja el pedido fallido", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    // Un proceso aparte, para matarlo de verdad. Recibe sus datos por la entrada estándar.
    const codigo = `
      import { createInterface } from "node:readline";
      import { crearAlmacenDeExportaciones } from "@crm/archivos";
      import { crearDb, crearPool } from "@crm/db";
      import pino from "pino";
      import { crearTrabajoDeExportacionCompleta } from "./exportacionCompleta.ts";
      const lineas = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
      const datos = JSON.parse((await lineas.next()).value);
      const almacen = crearAlmacenDeExportaciones(datos.config, { vencimientoDias: 7 });
      const trabajo = crearTrabajoDeExportacionCompleta({
        databaseUrlExportacion: datos.urlExportacion,
        vencimientoDias: 7,
        carpetaTemporal: datos.temporales,
        esquemas: async () => ["exportacion"],
        almacen: {
          borrar: almacen.borrar,
          async subir(entrada) {
            const guardada = await almacen.subir(entrada);
            process.stdout.write("subido\\n");
            await lineas.next();
            return guardada;
          },
        },
      });
      await trabajo.manejar({ pedidoId: datos.pedidoId }, {
        trabajoId: "prueba", intento: 1, ultimoIntento: false, apagando: () => false,
        db: crearDb(crearPool({ url: datos.urlApp, max: 2 })), log: pino(), senal: new AbortController().signal,
      });`;
    const { urlApp, urlExportacion } = entorno.base;
    const datos = { pedidoId, urlApp, urlExportacion, config: entorno.config, temporales: entorno.temporales };
    const proceso = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", codigo], {
      cwd: import.meta.dirname,
      stdio: ["pipe", "pipe", "inherit"],
    });
    let salida = "";
    proceso.stdout.on("data", (parte: Buffer) => (salida += parte.toString("utf8")));
    const cierre = once(proceso, "close");
    try {
      proceso.stdin.write(`${JSON.stringify(datos)}\n`);
      await vi.waitFor(() => expect(salida).toContain("subido"), { timeout: 45_000, interval: 50 });
      await ocuparLaAuditoria();
      proceso.stdin.write("ya\n");
      await vi.waitFor(() => expect(salida).toContain(AL_MARCARLA), { timeout: 15_000, interval: 50 });
    } finally {
      proceso.kill("SIGKILL");
      await cierre;
    }
    await soltar?.();

    const clave = `exportaciones/pedidos/${pedidoId}/intento-1.tar`;
    expect(salida).toContain(clave);
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([clave]);
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");

    await correrLaTareaDeCierre();

    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR,
    });
    // Ley 25.326, art. 9: el proceso murió sin correr su `finally` y aun así no dejó los datos en claro en el disco.
    expect(await carpetasTemporales(entorno)).toEqual([]);
  }, 90_000);
});

// Ley 25.326, art. 9 (seguridad de los datos): con el paquete ya subido, los datos en claro no esperan a la auditoría.
describe("la carpeta en claro se borra apenas se subió el paquete", () => {
  const SIN_BORRAR = "no se pudo borrar la carpeta temporal";

  /** Una exportación que encuentra la auditoría ocupada al marcarla lista; anota qué había en la carpeta al subir. */
  function exportacionSubida() {
    const visto = { carpeta: "", alSubir: [] as string[] };
    const { almacen, cuenta } = almacenObservado(async () => {
      visto.alSubir = await readdir(visto.carpeta);
      await ocuparLaAuditoria();
    });
    const alCrearCarpeta = async (carpeta: string) => {
      visto.carpeta = carpeta;
    };
    return { exportacion: trabajo({ almacen, observar: { alCrearCarpeta } }), cuenta, visto };
  }

  const borrados = (carpeta: string) => vi.mocked(rm).mock.calls.filter(([cual]) => cual === carpeta).length;

  it("REQ-PLA-011: mientras espera para marcarla lista no queda ninguna carpeta con datos en claro, y se borra una sola vez", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { exportacion, cuenta, visto } = exportacionSubida();
    const { ctx, lineas } = contexto();
    const corriendo = Promise.allSettled([exportacion.manejar({ pedidoId }, ctx)]);
    await vi.waitFor(() => expect(con(lineas, AL_MARCARLA)).toHaveLength(1), { timeout: 30_000, interval: 20 });

    const enElDisco = await carpetasTemporales(entorno);
    const { estado } = await filaDelPedido(entorno.base, pedidoId);
    await soltar?.();
    const [resultado] = await corriendo;

    expect(visto.alSubir).toEqual(expect.arrayContaining(["datos", "paquete.tar"]));
    expect(estado).toBe("en-curso");
    expect(enElDisco).toEqual([]);
    expect(resultado.status).toBe("fulfilled");
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("listo");
    expect(cuenta).toEqual({ subidas: 1, borradas: 0 });
    expect(borrados(visto.carpeta)).toBe(1);
    expect(con(lineas, SIN_BORRAR)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-011: si ese borrado falla, la exportación igual queda lista, el log lo avisa y al terminar se borra", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { exportacion, cuenta, visto } = exportacionSubida();
    const { ctx, lineas } = contexto();
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("trabada"), { code: "EBUSY" }));
    const corriendo = Promise.allSettled([exportacion.manejar({ pedidoId }, ctx)]);
    await vi.waitFor(() => expect(con(lineas, AL_MARCARLA)).toHaveLength(1), { timeout: 30_000, interval: 20 });

    const avisosAlEsperar = con(lineas, SIN_BORRAR);
    await soltar?.();
    const [resultado] = await corriendo;
    const alTerminar = await carpetasTemporales(entorno);
    for (const resto of alTerminar) await rm(path.join(entorno.temporales, resto), { recursive: true });

    expect(avisosAlEsperar).toMatchObject([{ pedidoId, falla: { codigo: "EBUSY" } }]);
    expect(resultado.status).toBe("fulfilled");
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("listo");
    expect(cuenta).toEqual({ subidas: 1, borradas: 0 });
    expect(alTerminar).toEqual([]);
    expect(borrados(visto.carpeta)).toBe(2);
    expect(con(lineas, SIN_BORRAR)).toHaveLength(1);
  }, 60_000);
});

describe("anotar que falló con la auditoría ocupada", () => {
  /** El almacén falla y, justo antes, otra escritura ocupa la auditoría. */
  const almacenCaido = (duranteMs?: number) => ({
    async subir(): Promise<never> {
      await ocuparLaAuditoria(duranteMs);
      throw new RangeError("el almacén no responde");
    },
    borrar: async () => undefined,
  });

  it("REQ-PLA-011: en el último intento prueba unas veces y el pedido queda fallido una sola vez, con el motivo de la falla", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx, lineas } = contexto({ intento: 3, ultimoIntento: true });

    await expect(trabajo({ almacen: almacenCaido(3000) }).manejar({ pedidoId }, ctx)).rejects.toThrow(RangeError);

    expect(con(lineas, AL_ANOTAR).length).toBeGreaterThan(0);
    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toMatch(/^reintentos agotados: RangeError\./);
    expect(await cuantas(pedidoId, "fallar")).toBe(1);
  }, 60_000);

  it("REQ-PLA-011: si el último intento no pudo ni cargar el pedido ni anotarlo a la primera, igual queda fallido", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx } = contexto({ intento: 3, ultimoIntento: true });
    // Más que las dos primeras esperas de 2 s: la de cargarlo y la primera de anotarlo.
    await ocuparLaAuditoria(5000);

    await expect(trabajo().manejar({ pedidoId }, ctx)).rejects.toMatchObject(OCUPADA);

    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "reintentos agotados: no se pudo cargar el pedido",
    });
  }, 60_000);

  it("REQ-PLA-011: si en el último intento no se libera, se rinde, queda en el log y la tarea de cierre lo deja fallido", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx, lineas } = contexto({ intento: 3, ultimoIntento: true });
    const sinSuerte = trabajo({ almacen: almacenCaido(), esperasMs: { alAnotarLaFalla: [50, 50] } });

    await expect(sinSuerte.manejar({ pedidoId }, ctx)).rejects.toThrow(RangeError);

    expect(con(lineas, AL_ANOTAR)).toHaveLength(2);
    expect(con(lineas, SIN_ANOTAR)).toMatchObject([{ pedidoId, falla: OCUPADA }]);
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");

    await soltar?.();
    await correrLaTareaDeCierre();
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("fallido");
    expect(await cuantas(pedidoId, "fallar")).toBe(1);
  }, 60_000);

  it("REQ-PLA-011: si el trabajo venció, prueba unas veces en cualquier intento: el siguiente lo puede tomar otro proceso", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const { ctx, lineas } = contexto({ senal: control.signal });
    const vencido = trabajo({
      observar: {
        async alAbrirFoto() {
          await ocuparLaAuditoria(3000);
          control.abort(new Error("handler execution exceeded 21600s"));
        },
      },
    });

    await vencido.manejar({ pedidoId }, ctx);

    expect(con(lineas, AL_ANOTAR).length).toBeGreaterThan(0);
    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "venció el trabajo",
    });
    expect(await cuantas(pedidoId, "fallar")).toBe(1);
  }, 60_000);

  it("REQ-PLA-011: con el worker cerrándose no insiste, para llegar a borrar la carpeta en claro", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const { ctx, lineas } = contexto({ senal: control.signal, apagando: () => true, ultimoIntento: true });
    const cortado = trabajo({
      esperasMs: { alAnotarLaFalla: [600_000] },
      observar: {
        async alAbrirFoto() {
          await ocuparLaAuditoria();
          control.abort(new Error("corte"));
        },
      },
    });

    await expect(cortado.manejar({ pedidoId }, ctx)).rejects.toThrow("corte");

    expect(con(lineas, AL_ANOTAR)).toEqual([]);
    expect(con(lineas, SIN_ANOTAR)).toHaveLength(1);
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");
    expect(await carpetasTemporales(entorno)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-011: otro error al anotar la falla no se reintenta: queda en el log y el trabajo termina", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    await romperAlAuditar("fallar");
    const { ctx, lineas } = contexto();

    await conLaCadenaRota(() => trabajo().manejar({ pedidoId }, ctx));

    expect(con(lineas, AL_ANOTAR)).toEqual([]);
    expect(con(lineas, SIN_ANOTAR)).toHaveLength(1);
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");
  }, 60_000);
});

// Ley 25.326, art. 9 (seguridad de los datos): los CSV en claro no esperan a la auditoría.
describe("la carpeta en claro se borra antes de anotar la falla", () => {
  /** Los CSV que hay ahora en las carpetas de los intentos. */
  async function csvEnElDisco() {
    const archivos = await readdir(entorno.temporales, { recursive: true });
    return archivos.filter((archivo) => archivo.endsWith(".csv"));
  }

  /** Con los CSV ya escritos, el almacén falla, la auditoría se ocupa y, si se pide, el trabajo vence. */
  function almacenQueFalla(vencer?: AbortController) {
    const visto = { csv: 0 };
    const almacen: DependenciasDeExportacionCompleta["almacen"] = {
      async subir() {
        visto.csv = (await csvEnElDisco()).length;
        await ocuparLaAuditoria();
        vencer?.abort(new Error("handler execution exceeded 21600s"));
        throw new RangeError("el almacén no responde");
      },
      borrar: async () => undefined,
    };
    return { almacen, visto };
  }

  /** Otra escritura auditada, que espera a la auditoría lo mismo que la que anota la falla. */
  const otraEscritura = () =>
    enTransaccion(entorno.base.dbApp as unknown as Kysely<object>, (trx) =>
      auditar(trx, { actor: "sistema:prueba", accion: "probar", recurso: "prueba/t1-649" }),
    );

  /** Demora el próximo borrado hasta que dos escrituras seguidas se rindan: más de lo que tarda en fallar la anotación. */
  function demorarElBorrado(lineas: readonly LineaDeLog[]) {
    const visto = { borrados: 0, anotadaMientrasTanto: false };
    vi.mocked(rm).mockImplementationOnce(async (carpeta, opciones) => {
      await expect(otraEscritura()).rejects.toMatchObject(OCUPADA);
      await expect(otraEscritura()).rejects.toMatchObject(OCUPADA);
      visto.anotadaMientrasTanto = con(lineas, SIN_ANOTAR).length > 0;
      await rm(carpeta, opciones);
      visto.borrados++;
    });
    return visto;
  }

  /** Las promesas rechazadas que nadie atendió: en el worker, cada una lo cierra (fallasDelProceso.ts). */
  async function sinAtenderDurante(correrlo: () => Promise<void>) {
    const errores: unknown[] = [];
    const anotar = (error: unknown) => errores.push(error);
    process.on("unhandledRejection", anotar);
    try {
      await correrlo();
      await new Promise((listo) => setImmediate(listo));
    } finally {
      process.off("unhandledRejection", anotar);
    }
    return errores;
  }

  /** El intento falla sin poder anotarlo, con el borrado demorado; el siguiente solo lo anota. */
  async function comprobarElBorradoLento(
    cambios: Partial<DependenciasDeExportacionCompleta>,
    ctx: ContextoDeTrabajo,
    lineas: readonly LineaDeLog[],
    pedidoId: string,
  ) {
    const visto = demorarElBorrado(lineas);
    const exportacion = trabajo({ ...cambios, esperasMs: { alAnotarLaFalla: [] } });

    const sinAtender = await sinAtenderDurante(() =>
      expect(exportacion.manejar({ pedidoId }, ctx)).rejects.toMatchObject(OCUPADA),
    );

    expect(sinAtender).toEqual([]);
    expect(visto).toEqual({ borrados: 1, anotadaMientrasTanto: false });
    expect(await carpetasTemporales(entorno)).toEqual([]);
    expect(con(lineas, SIN_ANOTAR)).toHaveLength(1);

    await soltar?.();
    await exportacion.manejar({ pedidoId }, ctx);
    expect(await cuantas(pedidoId, "fallar")).toBe(1);
  }

  it("REQ-PLA-011: vencido y con el borrado más lento que la anotación, ninguna promesa queda sin atender y la carpeta se borra", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const { ctx, lineas } = contexto({ senal: control.signal });
    const { almacen, visto } = almacenQueFalla(control);

    await comprobarElBorradoLento({ almacen }, ctx, lineas, pedidoId);

    expect(visto.csv).toBeGreaterThan(0);
    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "venció el trabajo",
    });
  }, 60_000);

  it("REQ-PLA-011: con la cadena rota y el borrado más lento que la anotación, tampoco", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx, lineas } = contexto();

    await conLaCadenaRota(() =>
      comprobarElBorradoLento({ observar: { alAbrirFoto: () => ocuparLaAuditoria() } }, ctx, lineas, pedidoId),
    );

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toMatch(/^la cadena de auditoría no verifica: registro 1, /);
  }, 60_000);

  for (const { caso, vence, motivo } of [
    { caso: "vencido", vence: true, motivo: /^venció el trabajo$/ },
    { caso: "en el último intento", vence: false, motivo: /^reintentos agotados: RangeError\./ },
  ]) {
    it(`REQ-PLA-011: ${caso}, los CSV en claro ya no están en el disco mientras espera a la auditoría`, async () => {
      const pedidoId = await pedidoAprobado(entorno.base);
      const control = new AbortController();
      const { ctx, lineas } = contexto({ senal: control.signal, ultimoIntento: !vence });
      const { almacen, visto } = almacenQueFalla(vence ? control : undefined);
      const corriendo = Promise.allSettled([trabajo({ almacen }).manejar({ pedidoId }, ctx)]);
      await vi.waitFor(() => expect(con(lineas, AL_ANOTAR)).toHaveLength(1), { timeout: 30_000, interval: 20 });

      expect(visto.csv).toBeGreaterThan(0);
      expect(await carpetasTemporales(entorno)).toEqual([]);
      expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");

      await soltar?.();
      expect((await corriendo)[0].status).toBe(vence ? "fulfilled" : "rejected");
      const fila = await filaDelPedido(entorno.base, pedidoId);
      expect(fila.estado).toBe("fallido");
      expect(fila.motivo_de_falla).toMatch(motivo);
    }, 60_000);
  }

  it("REQ-PLA-011: si no se puede borrar la carpeta, el pedido igual queda fallido y el log lo avisa", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const { ctx, lineas } = contexto({ senal: control.signal });
    const { almacen } = almacenQueFalla(control);
    vi.mocked(rm).mockImplementationOnce(async () => {
      await soltar?.();
      throw Object.assign(new Error("trabada"), { code: "EBUSY" });
    });

    await trabajo({ almacen }).manejar({ pedidoId }, ctx);

    expect(await filaDelPedido(entorno.base, pedidoId)).toMatchObject({
      estado: "fallido",
      motivo_de_falla: "venció el trabajo",
    });
    expect(con(lineas, "no se pudo borrar la carpeta temporal")).toMatchObject([
      { pedidoId, falla: { codigo: "EBUSY" } },
    ]);
    // La que quedó la borra la limpieza de restos (T1-411). Acá, a mano: el test siguiente la mira.
    const restos = await carpetasTemporales(entorno);
    expect(restos).toHaveLength(1);
    for (const resto of restos) await rm(path.join(entorno.temporales, resto), { recursive: true });
  }, 60_000);
});

describe("la falla que no se pudo anotar, en la cola real", () => {
  async function iniciar(cambios: Partial<DependenciasDeExportacionCompleta>) {
    const { log, lineas } = logDePrueba();
    const worker = crearWorker({
      configuracion: {
        produccion: true,
        databaseUrl: entorno.base.urlWorker,
        despachoCadaMs: 100,
        sondeoSegundos: 0.5,
        cronSegundos: 1,
        apagadoMaxMs: 10_000,
        nivelDeLog: "silent",
      },
      trabajos: [trabajo(cambios) as TrabajoADemanda],
      log,
    });
    workers.push(worker);
    await worker.iniciar();
    return { worker, lineas };
  }

  /** El trabajo termina bien en su primer reintento. */
  const terminado = (id: string | null) =>
    vi.waitFor(
      async () => {
        const { rows } = await entorno.base.pool.query(
          "select state::text as estado, retry_count as reintentos from pgboss.job where id = $1",
          [id],
        );
        expect(rows).toEqual([{ estado: "completed", reintentos: 1 }]);
      },
      { timeout: 40_000, interval: 100 },
    );

  /** Lo que queda en los dos casos: una sola exportación empezada, ninguna subida y una sola falla con su motivo. */
  async function comprobar(pedidoId: string, motivo: RegExp, fotos: number, lineas: LineaDeLog[]) {
    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila).toMatchObject({ estado: "fallido", intentos: 1 });
    expect(fila.motivo_de_falla).toMatch(motivo);
    expect(fotos).toBe(1);
    expect(await acciones(pedidoId)).toEqual(["cargar-para-exportar", "iniciar", "exportar", "fallar"]);
    expect(con(lineas, SIN_ANOTAR)).toMatchObject([{ falla: OCUPADA }]);
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
    expect(await carpetasTemporales(entorno)).toEqual([]);
  }

  it("REQ-PLA-011: con la cadena rota, el trabajo se reintenta solo para anotarlo y el pedido queda fallido una vez", async () => {
    let fotos = 0;
    const { worker, lineas } = await iniciar({
      cola: { esperaSegundos: 1 },
      observar: {
        async alAbrirFoto() {
          fotos++;
          await ocuparLaAuditoria();
        },
      },
    });
    const pedidoId = await pedidoAprobado(entorno.base);

    await conLaCadenaRota(async () => {
      const id = await worker.encolar(TRABAJO, { pedidoId });
      await vi.waitFor(() => expect(con(lineas, SIN_ANOTAR)).toHaveLength(1), { timeout: 30_000, interval: 20 });
      await soltar?.();
      await terminado(id);
    });

    await comprobar(pedidoId, /^la cadena de auditoría no verifica: registro 1, /, fotos, lineas);
  }, 90_000);

  it("REQ-PLA-011: con el trabajo vencido, el reintento lo anota y no exporta de nuevo", async () => {
    let fotos = 0;
    const { worker, lineas } = await iniciar({
      cola: { esperaSegundos: 3, vencimientoSegundos: 3 },
      esperasMs: { alAnotarLaFalla: [50] },
      observar: {
        async alAbrirFoto() {
          fotos++;
          await ocuparLaAuditoria();
          await new Promise((listo) => setTimeout(listo, 4000));
        },
      },
    });
    const pedidoId = await pedidoAprobado(entorno.base);

    const id = await worker.encolar(TRABAJO, { pedidoId });
    await vi.waitFor(() => expect(con(lineas, SIN_ANOTAR)).toHaveLength(1), { timeout: 30_000, interval: 20 });
    await soltar?.();
    await terminado(id);

    await comprobar(pedidoId, /^venció el trabajo$/, fotos, lineas);
  }, 90_000);
});
