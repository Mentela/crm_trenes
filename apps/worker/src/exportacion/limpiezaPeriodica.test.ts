// La limpieza periódica de los restos en claro de la exportación completa (T1-411; REQ-PLA-011; técnico 9.2.6; Ley
// 25.326, art. 9), con el worker real en modo producción y como `crm_worker` contra PostgreSQL. La hora y el reloj de
// las vueltas los avanza cada test: no hay esperas ni se mira la hora del sistema. Cada worker tiene su carpeta temporal,
// como si estuviera en su máquina.
import { access, mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Temporizador, temporizadorDelSistema } from "../mantenimiento.ts";
import { marcarBase } from "../pruebas.test-utils.ts";
import { type TrabajoADemanda, validarTrabajos } from "../trabajos.ts";
import { crearWorker, RAIZ_DEL_MONOREPO, type Worker } from "../worker.ts";
import { crearTrabajoDeExportacionCompleta } from "./exportacionCompleta.ts";
import { logDePrueba } from "./pruebas.test-utils.ts";

const INICIO = new Date("2027-05-10T12:00:00Z");
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const COLA_DE_FALLAS = "exportacion.completa.limpiar-restos";
const RESTO = "crm-exportacion-resto1";

let base: BaseDePrueba;
let raiz: string;
const workers: Worker[] = [];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ_DEL_MONOREPO);
  await marcarBase(base);
}, 120_000);

beforeEach(async () => {
  raiz = await mkdtemp(path.join(tmpdir(), "crm-t1-411-"));
});

afterEach(async () => {
  for (const w of workers.splice(0)) await w.detener();
  await base.pool.query("delete from pgboss.job where name like 'exportacion.%'");
  await rm(raiz, { recursive: true, force: true });
});

afterAll(() => base?.cerrar());

/** La hora de una máquina y el reloj de su worker: `avanzar` corre cada vuelta a su hora y la espera. */
function maquinaDePrueba() {
  const reloj = relojFijo(INICIO);
  const programadas = new Set<{ vuelta: () => Promise<void>; a: number }>();
  const esperas: number[] = [];
  const temporizador: Temporizador = (vuelta, ms) => {
    const programada = { vuelta, a: reloj.ahora().getTime() + ms };
    esperas.push(ms);
    programadas.add(programada);
    return () => programadas.delete(programada);
  };
  async function avanzar(ms: number) {
    const hasta = reloj.ahora().getTime() + ms;
    for (;;) {
      const [proxima] = [...programadas].filter((p) => p.a <= hasta).sort((x, y) => x.a - y.a);
      if (!proxima) break;
      programadas.delete(proxima);
      reloj.avanzar(proxima.a - reloj.ahora().getTime());
      await proxima.vuelta();
    }
    reloj.avanzar(hasta - reloj.ahora().getTime());
  }
  return { reloj, temporizador, avanzar, programadas, esperas };
}

async function iniciarWorker(nombre: string, borrarResto?: (carpeta: string) => Promise<void>) {
  const maquina = maquinaDePrueba();
  const temporales = path.join(raiz, nombre);
  await mkdir(temporales, { recursive: true });
  const { log, lineas } = logDePrueba();
  const nunca = async () => {
    throw new Error("este test no exporta");
  };
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: base.urlExportacion,
    almacen: { subir: nunca, borrar: nunca },
    vencimientoDias: 7,
    carpetaTemporal: temporales,
    reloj: maquina.reloj,
    ...(borrarResto ? { borrarResto } : {}),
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
    temporizador: maquina.temporizador,
  });
  workers.push(worker);
  await worker.iniciar();
  return { ...maquina, worker, temporales, lineas };
}

/** Una carpeta de un intento cortado, modificada por última vez en `fecha`. */
async function dejarResto(temporales: string, fecha: Date) {
  const carpeta = path.join(temporales, RESTO);
  await mkdir(path.join(carpeta, "datos"), { recursive: true });
  await writeFile(path.join(carpeta, "datos", "reclamos.csv"), "reclamante\nVecina\n");
  await writeFile(path.join(carpeta, "paquete.tar"), "Vecina");
  await utimes(carpeta, fecha, fecha);
  return carpeta;
}

async function fallidos() {
  const { rows } = await base.pool.query<{ state: string; data: unknown; output: { message: string } }>(
    "select state, data, output from pgboss.job where name = $1 order by created_on",
    [COLA_DE_FALLAS],
  );
  return rows;
}

const conCodigo = (codigo: string) => Object.assign(new Error(`${codigo}: no se pudo`), { code: codigo });

describe("limpieza periódica de los restos en claro", () => {
  it("REQ-PLA-011: un resto reciente al arrancar se borra sin reiniciar, antes de las 7 h de su última modificación", async () => {
    // El peor caso: al arrancar todavía no tiene 6 h por un minuto, y el worker no vuelve a arrancar.
    for (const [nombre, edadAlArrancar] of [
      ["recien-cortado", MINUTO],
      ["casi-seis-horas", 6 * HORA - MINUTO],
    ] as const) {
      const temporales = path.join(raiz, nombre);
      await dejarResto(temporales, new Date(INICIO.getTime() - edadAlArrancar));
      const { avanzar } = await iniciarWorker(nombre);

      await avanzar(6 * HORA - edadAlArrancar);
      expect(await readdir(temporales)).toEqual([RESTO]);

      await avanzar(HORA - MINUTO);
      expect(await readdir(temporales)).toEqual([]);
    }
    expect(await fallidos()).toEqual([]);
  });

  it("REQ-PLA-011: la limpieza se repite mientras el worker vive, con menos de una hora entre vueltas", async () => {
    const { avanzar, reloj, temporales, esperas } = await iniciarWorker("a");

    for (let dia = 0; dia < 3; dia++) {
      await dejarResto(temporales, reloj.ahora());
      await avanzar(7 * HORA);
      expect(await readdir(temporales)).toEqual([]);
      await avanzar(17 * HORA);
    }

    expect(esperas.length).toBeGreaterThanOrEqual(3 * 24);
    expect(Math.max(...esperas)).toBeLessThan(HORA);
  });

  it("REQ-PLA-011: cada worker limpia su propio disco, aunque compartan la base", async () => {
    const a = await iniciarWorker("a");
    const b = await iniciarWorker("b");
    await dejarResto(a.temporales, INICIO);
    await dejarResto(b.temporales, INICIO);

    await a.avanzar(7 * HORA);
    expect(await readdir(a.temporales)).toEqual([]);
    expect(await readdir(b.temporales)).toEqual([RESTO]);

    await b.avanzar(7 * HORA);
    expect(await readdir(b.temporales)).toEqual([]);
  });
});

describe("un resto que no se puede borrar", () => {
  it("REQ-PLA-011: deja un trabajo failed con la máquina y la ruta, y ningún worker lo atiende", async () => {
    const atender = vi.spyOn(PgBoss.prototype, "work");
    await iniciarWorker("b");
    const temporales = path.join(raiz, "a");
    const carpeta = await dejarResto(temporales, new Date(INICIO.getTime() - 7 * HORA));

    const { lineas } = await iniciarWorker("a", () => Promise.reject(conCodigo("EACCES")));

    expect(await fallidos()).toEqual([
      {
        state: "failed",
        data: { maquina: hostname(), pid: process.pid },
        output: { message: `quedaron restos en claro sin borrar: ${carpeta} (EACCES)` },
      },
    ]);
    expect(lineas).toContainEqual(
      expect.objectContaining({ level: 50, carpeta, msg: expect.stringContaining("no se pudo borrar") }),
    );
    const atendidas = atender.mock.calls.map(([cola]) => cola);
    atender.mockRestore();
    expect(atendidas.filter((cola) => cola === "exportacion.completa")).toHaveLength(2);
    expect(atendidas).not.toContain(COLA_DE_FALLAS);
    expect(await readdir(temporales)).toEqual([RESTO]);
  });

  it("REQ-PLA-011: si el borrado quedó a medias, la vuelta siguiente lo termina sin esperar otras 6 h", async () => {
    let trabado = true;
    const temporales = path.join(raiz, "a");
    await dejarResto(temporales, new Date(INICIO.getTime() - 7 * HORA));
    const { avanzar, esperas } = await iniciarWorker("a", async (carpeta) => {
      if (trabado) {
        // Borra una parte, y eso cambia la fecha de la carpeta (acá, a la hora simulada).
        await rm(path.join(carpeta, "paquete.tar"));
        await utimes(carpeta, INICIO, INICIO);
        trabado = false;
        throw conCodigo("EBUSY");
      }
      await rm(carpeta, { recursive: true });
    });
    expect(await readdir(path.join(temporales, RESTO))).toEqual(["datos"]);

    await avanzar(esperas[0] ?? 0);

    expect(await readdir(temporales)).toEqual([]);
    expect(await fallidos()).toHaveLength(1);
  });

  it("REQ-PLA-011: si la carpeta temporal no se puede leer, también queda un trabajo failed", async () => {
    const { temporales, avanzar } = await iniciarWorker("a");
    await rm(temporales, { recursive: true });

    await avanzar(HORA);

    const filas = await fallidos();
    expect(filas.length).toBeGreaterThanOrEqual(1);
    expect(filas[0]).toMatchObject({ state: "failed" });
    expect(filas[0]?.output.message).toContain(`${temporales} (ENOENT)`);
  });

  it("REQ-PLA-011: si tampoco se puede dejar el trabajo failed, queda en el log y la limpieza sigue", async () => {
    let trabado = false;
    const { temporales, avanzar, lineas, esperas } = await iniciarWorker("a", async (carpeta) => {
      if (trabado) throw conCodigo("EACCES");
      await rm(carpeta, { recursive: true });
    });
    await dejarResto(temporales, new Date(INICIO.getTime() - 7 * HORA));
    trabado = true;
    await base.pool.query("revoke insert on pgboss.job from crm_worker");
    try {
      await avanzar(esperas[0] ?? 0);
    } finally {
      await base.pool.query("grant insert on pgboss.job to crm_worker");
    }
    expect(lineas).toContainEqual(expect.objectContaining({ msg: "no se pudo dejar el trabajo fallido" }));

    trabado = false;
    await avanzar(esperas[0] ?? 0);
    expect(await readdir(temporales)).toEqual([]);
  });
});

describe("apagado del worker con la limpieza periódica", () => {
  it("REQ-PLA-011: el apagado cancela la próxima vuelta y no la espera", async () => {
    const { worker, programadas, temporales, avanzar } = await iniciarWorker("a");
    expect(programadas.size).toBe(1);

    await worker.detener();

    expect(programadas.size).toBe(0);
    const carpeta = await dejarResto(temporales, INICIO);
    await avanzar(8 * HORA);
    await expect(access(carpeta)).resolves.toBeUndefined();
  });

  it("REQ-PLA-011: una vuelta que está corriendo termina, deja su falla y no programa otra", async () => {
    let empezo!: () => void;
    let trabar!: () => void;
    const empezada = new Promise<void>((listo) => (empezo = listo));
    const trabada = new Promise<void>((listo) => (trabar = listo));
    const { worker, temporales, avanzar, programadas, esperas } = await iniciarWorker("a", async () => {
      empezo();
      await trabada;
      throw conCodigo("EACCES");
    });
    await dejarResto(temporales, new Date(INICIO.getTime() - 7 * HORA));
    const vuelta = avanzar(esperas[0] ?? 0);
    await empezada;

    const apagado = worker.detener();
    trabar();
    await Promise.all([apagado, vuelta]);

    expect((await fallidos()).map((f) => f.state)).toEqual(["failed"]);
    expect(programadas.size).toBe(0);
  });

  it("REQ-PLA-011: el temporizador del sistema corre la vuelta a su hora y cancelado no la corre", () => {
    vi.useFakeTimers();
    try {
      const vuelta = vi.fn(async () => {});
      temporizadorDelSistema(vuelta, HORA);
      const cancelar = temporizadorDelSistema(vuelta, HORA);
      cancelar();
      vi.advanceTimersByTime(HORA - 1);
      expect(vuelta).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(vuelta).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("validación del mantenimiento de un trabajo", () => {
  const trabajo = (proposito: string, cadaMs: number): TrabajoADemanda => ({
    nombre: "exportacion.completa",
    validar: (payload) => payload,
    cola: { politica: "exclusive", vencimientoSegundos: 1, reintentos: 0, esperaSegundos: 0 },
    enCadaProceso: { proposito, cadaMs, correr: async () => {} },
    manejar: async () => {},
  });

  it("REQ-PLA-011: rechaza un nombre inválido o repetido y una espera que setTimeout no admite", () => {
    expect(() => validarTrabajos([trabajo("limpiar-restos", HORA)])).not.toThrow();
    expect(() => validarTrabajos([trabajo("Limpiar", HORA)])).toThrow(/nombre inválido/);
    expect(() => validarTrabajos([trabajo("limpiar-restos", HORA)], [{ nombre: COLA_DE_FALLAS }])).toThrow(/repetido/);
    for (const espera of [0, 1.5, Number.NaN, 2 ** 31]) {
      expect(() => validarTrabajos([trabajo("limpiar-restos", espera)])).toThrow(/espera inválida/);
    }
  });
});
