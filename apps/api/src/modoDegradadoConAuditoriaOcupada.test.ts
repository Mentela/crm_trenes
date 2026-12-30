// El modo degradado con la auditoría ocupada (T1-646; REQ-STC-002 y REQ-PLA-003; contrato 7.7.2; técnico 9.1.4;
// ADR 0019 §3): un 503 de la auditoría es transitorio. El cambio espera en la cola y se audita una sola vez, en orden, y
// el arranque reintenta unas pocas veces antes de rendirse, sin escuchar nunca sin su registro. El cierre reintenta
// mientras le quede tiempo de su tope.
//
// La cabeza la toma otra conexión de verdad y la API corre con crm_app; el tope de T1-640 lo simula
// topeDeLaAuditoria.test-utils.ts.
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { crearDb, crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, iniciarApi, RAIZ_DEL_MONOREPO } from "./arranque.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import {
  crearModoDegradado,
  esErrorPermanente,
  type LineaDegradada,
  REINTENTOS_DEL_ARRANQUE,
} from "./modoDegradado.ts";
import { identidadDePrueba, marcarBase } from "./pruebas.test-utils.ts";
import { DATO_EN_EL_MENSAJE, simularElTope } from "./topeDeLaAuditoria.test-utils.ts";

const NO_SE_PUDO = "no se pudo auditar el cambio del modo degradado";
const QUEDAN_EN_EL_LOG =
  "la API se cierra con cambios del modo degradado sin auditar: quedan en este log y se intenta auditarlos por última vez";
const SOLO_EN_EL_LOG = "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log";
const DESPUES_DEL_TOPE =
  "el último intento de auditar los cambios del modo degradado terminó después del tope: quedaron auditados";
const UNA_PARTE =
  "el último intento de auditar los cambios del modo degradado terminó después del tope: solo una parte quedó auditada";
const SE_REINTENTA = "no se pudo auditar el modo degradado al arrancar: se reintenta y la API todavía no escucha";

const MODULOS = leerConfiguracionDeLosModulos({ CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00" });
const vencida: LineaDegradada = {
  linea: "urquiza",
  motivo: "instrumento-vencido",
  detalle: "La licencia LIC-2024-7 de la línea urquiza venció el 2025-12-31",
};
const simulador: LineaDegradada = {
  linea: "urquiza",
  motivo: "simulador",
  detalle: "La línea urquiza tiene configurado el simulador del STC",
};

type Registro = { level: number; msg: string; [clave: string]: unknown };

const DE_PRODUCCION = {
  PUERTO_API: "0",
  HOST_API: "127.0.0.1",
  API_APAGADO_MS: "5000",
  NODE_ENV: "production",
  OIDC_EMISOR: "https://identidad.ejemplo.ar/realms/crm",
  OIDC_AUDIENCIA: "crm-api",
};

let base: BaseDePrueba;
let api: Api | undefined;
const alCerrar: (() => Promise<unknown>)[] = [];

beforeEach(async () => {
  base = await crearBaseDePrueba();
  await marcarBase(base);
  await base.migrar(RAIZ_DEL_MONOREPO);
}, 60_000);

afterEach(async () => {
  for (const cerrar of alCerrar.splice(0).reverse()) await cerrar();
  await api?.detener();
  api = undefined;
  await base?.cerrar();
}, 60_000);

/** Otra conexión toma la cabeza de la auditoría, como la importación de un anexo grande, hasta que se la suelta. */
async function ocuparLaAuditoria() {
  const otra = await base.pool.connect();
  await otra.query("begin");
  await otra.query("select * from auditoria.cabeza for update");
  let suelta = false;
  const soltar = async () => {
    if (suelta) return;
    suelta = true;
    await otra.query("rollback");
    otra.release();
  };
  alCerrar.push(soltar);
  return soltar;
}

/** Lo que auditó el modo degradado, en el orden de la cadena. */
async function auditados(momento: "arranque" | "cambio") {
  const { rows } = await base.pool.query<{ despues: Record<string, unknown> }>(
    "select despues from auditoria.registro where actor = 'sistema:api.modo-degradado' " +
      "and despues->>'momento' = $1 order by secuencia",
    [momento],
  );
  return rows.map((r) => r.despues);
}

/** La API de producción, atendida con crm_app, con la evaluación del STC y el reloj en manos del test. */
async function preparar(inicial: readonly LineaDegradada[], topeDeLaAuditoriaMs = 200) {
  const { verificar, emisor } = await identidadDePrueba();
  const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
  const lineas: Registro[] = [];
  const log = crearLog("info", { write: (linea: string) => void lineas.push(JSON.parse(linea)) });
  let resultado = inicial;
  let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
  return {
    lineas,
    con: (msg: string) => lineas.filter((l) => l.msg === msg),
    arrancar: () =>
      iniciarApi({
        configuracion: leerConfiguracion({ ...DE_PRODUCCION, DATABASE_URL: base.urlApp }),
        log,
        verificar,
        reloj: { ahora: () => new Date(ahora) },
        componer: (pool) => componerModulos({ pool, configuracion: MODULOS }),
        evaluacionDelStc: (pool) => {
          simularElTope(pool, topeDeLaAuditoriaMs);
          return { empresa: MODULOS.concesion.empresa, evaluar: async () => resultado };
        },
      }),
    /** Pasa el minuto de reevaluación y pide una ruta de operación; devuelve su estado y el momento evaluado. */
    async pedir(nuevas: readonly LineaDegradada[]) {
      resultado = nuevas;
      ahora += 60_000;
      const respuesta = await fetch(`${api?.url}/trafico/decisiones-de-sistema?linea=urquiza`, {
        headers: { authorization: `Bearer ${token}` },
      });
      await respuesta.arrayBuffer();
      return { estado: respuesta.status, evaluadoEn: new Date(ahora).toISOString() };
    },
  };
}

describe("un cambio con la auditoría ocupada (T1-646)", () => {
  it("REQ-STC-002 y REQ-PLA-003: con la auditoría ocupada (503), el cambio rige, queda en la cola y el intento siguiente lo audita una sola vez", async () => {
    const prueba = await preparar([]);
    api = await prueba.arrancar();
    const soltar = await ocuparLaAuditoria();

    const { estado, evaluadoEn } = await prueba.pedir([vencida]);

    expect(estado).toBe(503);
    expect(prueba.con(NO_SE_PUDO)).toEqual([
      expect.objectContaining({
        falla: expect.objectContaining({ codigo: "auditoria-ocupada" }),
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [vencida], evaluadoEn }],
      }),
    ]);
    // No salió de la cola: no quedó «solo en este log».
    expect(prueba.lineas.filter((l) => "cambioNoAuditado" in l)).toEqual([]);
    expect(await auditados("cambio")).toEqual([]);

    await soltar();
    await prueba.pedir([vencida]);
    await vi.waitFor(async () => expect(await auditados("cambio")).toHaveLength(1), { timeout: 5000 });
    // Ni otra reevaluación ni el cierre lo repiten.
    await prueba.pedir([vencida]);
    await api.detener();
    api = undefined;
    expect(await auditados("cambio")).toEqual([{ momento: "cambio", lineasDegradadas: [vencida], evaluadoEn }]);
    for (const dato of [DATO_EN_EL_MENSAJE, "statement timeout"]) {
      expect(JSON.stringify(prueba.lineas)).not.toContain(dato);
    }
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: con varios cambios en la cola y la auditoría ocupada, no se pierde ninguno y se auditan en orden, una vez cada uno", async () => {
    const prueba = await preparar([]);
    api = await prueba.arrancar();
    const soltar = await ocuparLaAuditoria();

    const primero = await prueba.pedir([vencida]);
    const segundo = await prueba.pedir([]);
    const tercero = await prueba.pedir([simulador]);
    expect(await auditados("cambio")).toEqual([]);
    expect(prueba.con(NO_SE_PUDO).at(-1)).toMatchObject({ cambiosPendientes: 3 });

    await soltar();
    // Un cambio nuevo, ya con la auditoría libre: va detrás de los que esperaban.
    const cuarto = await prueba.pedir([]);
    expect(cuarto.estado).toBe(200);
    await api.detener();
    api = undefined;
    expect(await auditados("cambio")).toEqual([
      { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: primero.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [], evaluadoEn: segundo.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: tercero.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [], evaluadoEn: cuarto.evaluadoEn },
    ]);
  }, 60_000);

  it("REQ-PLA-003: un error de dominio es permanente si es 4xx y transitorio desde 500", () => {
    const conEstado = (estado?: number) =>
      new ErrorDeDominio({ codigo: "de-prueba", titulo: "De prueba", ...(estado ? { estado } : {}) });
    // Sin estado es 422, el de los rechazos por límite de la auditoría.
    for (const estado of [undefined, 400, 409, 422, 499]) expect(esErrorPermanente(conEstado(estado))).toBe(true);
    for (const estado of [500, 503, 504]) expect(esErrorPermanente(conEstado(estado))).toBe(false);
  });
});

describe("el cierre con la auditoría ocupada (T1-646)", () => {
  /** El modo degradado solo, con crm_app y su pool abierto después de `cerrar()`: se ve si algo empieza más tarde. */
  async function modoSolo(topes: { topeDeLaAuditoriaMs: number; topeDeCierreMs: number }) {
    const pool = crearPool({ url: base.urlApp, max: 1 });
    simularElTope(pool, topes.topeDeLaAuditoriaMs);
    const db = crearDb<object>(pool);
    alCerrar.push(() => db.destroy());
    const lineas: Registro[] = [];
    let resultado: readonly LineaDegradada[] = [];
    let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
    const modo = crearModoDegradado({
      empresa: MODULOS.concesion.empresa,
      evaluar: async () => resultado,
      db,
      log: crearLog("info", { write: (linea: string) => void lineas.push(JSON.parse(linea)) }),
      reloj: { ahora: () => new Date(ahora) },
      topeDeCierreMs: topes.topeDeCierreMs,
    });
    await modo.iniciar();
    return {
      modo,
      con: (msg: string) => lineas.filter((l) => l.msg === msg),
      cambiar(nuevas: readonly LineaDegradada[]) {
        resultado = nuevas;
        ahora += 60_000;
        return { evaluado: modo.vigentes(), evaluadoEn: new Date(ahora).toISOString() };
      },
    };
  }

  it("REQ-STC-002 y REQ-PLA-003: si la auditoría se libera entre los 2 y los 5 s del cierre, el cambio queda auditado una sola vez", async () => {
    const prueba = await preparar([], 2000);
    api = await prueba.arrancar();
    const soltar = await ocuparLaAuditoria();
    const { evaluadoEn } = await prueba.pedir([vencida]);

    const deteniendo = api.detener();
    api = undefined;
    await esperar(3000);
    expect(await auditados("cambio")).toEqual([]);
    await soltar();
    await deteniendo;

    expect(await auditados("cambio")).toEqual([{ momento: "cambio", lineasDegradadas: [vencida], evaluadoEn }]);
    // El respaldo salió antes que el resultado de cualquier intento del cierre, y nada dice que quedó sin auditar.
    const mensajes = prueba.lineas.map((l) => l.msg);
    expect(prueba.con(QUEDAN_EN_EL_LOG)).toHaveLength(1);
    expect(mensajes.indexOf(QUEDAN_EN_EL_LOG)).toBeLessThan(mensajes.lastIndexOf(NO_SE_PUDO));
    expect(prueba.con(SOLO_EN_EL_LOG)).toEqual([]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: con dos cambios pendientes, el cierre que reintenta audita los dos, en orden y una vez cada uno", async () => {
    const prueba = await preparar([], 2000);
    api = await prueba.arrancar();
    const soltar = await ocuparLaAuditoria();
    const primero = await prueba.pedir([vencida]);
    const segundo = await prueba.pedir([simulador]);

    const deteniendo = api.detener();
    api = undefined;
    await esperar(3000);
    await soltar();
    await deteniendo;

    expect(await auditados("cambio")).toEqual([
      { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: primero.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: segundo.evaluadoEn },
    ]);
    expect(prueba.con(SOLO_EN_EL_LOG)).toEqual([]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: si la auditoría no se libera nunca, el cierre reintenta hasta su tope, deja la cola en el log y ningún intento empieza después", async () => {
    const { modo, con, cambiar } = await modoSolo({ topeDeLaAuditoriaMs: 1000, topeDeCierreMs: 2000 });
    const soltar = await ocuparLaAuditoria();
    const { evaluado, evaluadoEn } = cambiar([vencida]);
    await evaluado;
    expect(con(NO_SE_PUDO)).toHaveLength(1);

    const desde = performance.now();
    await modo.cerrar();
    const tardo = performance.now() - desde;

    // El segundo intento del cierre (desde 1,25 s) sigue en curso al vencer el tope.
    expect(tardo).toBeGreaterThan(1900);
    expect(tardo).toBeLessThan(2700);
    expect(con(SOLO_EN_EL_LOG)).toEqual([
      expect.objectContaining({
        topeDeCierreMs: 2000,
        cambiosPendientes: 1,
        pendientes: [{ momento: "cambio", lineasDegradadas: [vencida], evaluadoEn }],
      }),
    ]);
    // Ese intento falla después del tope. Con la auditoría ya libre, otro intento dejaría su registro.
    await modo.esperarAuditoria();
    await soltar();
    await esperar(1000);
    expect(con(NO_SE_PUDO)).toHaveLength(3);
    expect(await auditados("cambio")).toEqual([]);
    expect(con(DESPUES_DEL_TOPE)).toEqual([]);
  }, 60_000);

  it("REQ-PLA-003: si el intento que ya estaba en curso al cerrar falla después del tope, el cierre no empieza otro", async () => {
    const { modo, con, cambiar } = await modoSolo({ topeDeLaAuditoriaMs: 1000, topeDeCierreMs: 300 });
    const soltar = await ocuparLaAuditoria();
    const { evaluado } = cambiar([vencida]);
    await modo.cerrar();
    expect(con(NO_SE_PUDO)).toEqual([]);

    await evaluado;
    await soltar();
    await esperar(1000);
    expect(con(NO_SE_PUDO)).toHaveLength(1);
    expect(await auditados("cambio")).toEqual([]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: si un reintento del cierre termina bien después del tope, el cambio queda auditado una vez y el log lo dice", async () => {
    const { modo, con, cambiar } = await modoSolo({ topeDeLaAuditoriaMs: 2000, topeDeCierreMs: 3000 });
    const soltar = await ocuparLaAuditoria();
    const { evaluado, evaluadoEn } = cambiar([vencida]);
    await evaluado;

    await modo.cerrar();
    expect(con(DESPUES_DEL_TOPE)).toEqual([]);
    await soltar();

    await vi.waitFor(() => expect(con(DESPUES_DEL_TOPE)).toHaveLength(1), { timeout: 5000 });
    expect(await auditados("cambio")).toEqual([{ momento: "cambio", lineasDegradadas: [vencida], evaluadoEn }]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: con dos cambios, si el primero se audita después del tope, el segundo no empieza y el log dice cuál quedó auditado y cuál no", async () => {
    const { modo, con, cambiar } = await modoSolo({ topeDeLaAuditoriaMs: 2000, topeDeCierreMs: 3000 });
    const soltar = await ocuparLaAuditoria();
    const primero = cambiar([vencida]);
    await primero.evaluado;
    const segundo = cambiar([simulador]);
    await segundo.evaluado;
    const auditado = { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: primero.evaluadoEn };
    const pendiente = { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn: segundo.evaluadoEn };

    await modo.cerrar();
    expect(con(SOLO_EN_EL_LOG)).toEqual([expect.objectContaining({ pendientes: [auditado, pendiente] })]);
    await soltar();

    await vi.waitFor(() => expect(con(UNA_PARTE)).toHaveLength(1), { timeout: 5000 });
    expect(con(UNA_PARTE)[0]).toMatchObject({
      level: 50,
      topeDeCierreMs: 3000,
      auditados: [auditado],
      pendientes: [pendiente],
    });
    // Con la auditoría ya libre, un intento del segundo dejaría su registro.
    await esperar(1000);
    expect(await auditados("cambio")).toEqual([auditado]);
    expect(con(DESPUES_DEL_TOPE)).toEqual([]);
  }, 60_000);
});

describe("el arranque con la auditoría ocupada (T1-646)", () => {
  it("REQ-STC-002 y REQ-PLA-003: el arranque reintenta y escucha recién con su registro, uno solo", async () => {
    const prueba = await preparar([vencida]);
    const soltar = await ocuparLaAuditoria();

    const arrancando = prueba.arrancar();
    arrancando.catch(() => undefined);
    await vi.waitFor(() => expect(prueba.con(SE_REINTENTA).length).toBeGreaterThan(0), { timeout: 10_000 });
    expect(prueba.con("api escuchando")).toEqual([]);
    expect(await auditados("arranque")).toEqual([]);
    await soltar();

    api = await arrancando;
    expect(prueba.con("api escuchando")).toHaveLength(1);
    expect(await auditados("arranque")).toEqual([
      expect.objectContaining({ momento: "arranque", lineasDegradadas: [vencida] }),
    ]);
    expect(prueba.con(SE_REINTENTA)[0]).toMatchObject({
      level: 40,
      falla: { codigo: "auditoria-ocupada" },
      intento: 1,
      intentos: REINTENTOS_DEL_ARRANQUE.intentos,
    });
    expect(JSON.stringify(prueba.lineas)).not.toContain(DATO_EN_EL_MENSAJE);
  }, 60_000);

  it("REQ-PLA-003: si la auditoría sigue ocupada, el proceso agota sus intentos y sale con 1 sin haber escuchado ni auditado", async () => {
    await ocuparLaAuditoria();
    const { DATABASE_URL: _, DATABASE_URL_MIGRACION: __, NODE_ENV: ___, ...heredado } = process.env;
    const proceso = spawn(
      process.execPath,
      ["--import", "tsx", "--import", "./src/topeEnElProceso.test-utils.ts", "src/servidor.ts"],
      {
        cwd: path.resolve(import.meta.dirname, ".."),
        env: {
          ...heredado,
          ...DE_PRODUCCION,
          DATABASE_URL: base.urlApp,
          LOG_LEVEL: "info",
          CONCESION_EMPRESA: "concesionaria",
          CONCESION_TOMA_DE_POSESION: "2026-03-01T00:00:00-03:00",
          CONCESION_FIN: "2077-02-28",
          ARCHIVOS_S3_BUCKET: "crm-evidencias",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    alCerrar.push(async () => proceso.exitCode ?? proceso.kill("SIGKILL"));
    let salida = "";
    for (const flujo of [proceso.stdout, proceso.stderr]) {
      flujo.on("data", (parte: Buffer) => {
        salida += parte.toString("utf8");
      });
    }

    const [codigo] = await once(proceso, "close");

    expect(codigo, salida).toBe(1);
    expect(salida).not.toContain("api escuchando");
    expect(salida.split(SE_REINTENTA).length - 1).toBe(REINTENTOS_DEL_ARRANQUE.intentos - 1);
    const final = salida.split("\n").find((l) => l.includes("la api no pudo arrancar"));
    expect(JSON.parse(final ?? "{}")).toMatchObject({ falla: { codigo: "auditoria-ocupada" } });
    expect(await auditados("arranque")).toEqual([]);
    for (const dato of [DATO_EN_EL_MENSAJE, "statement timeout"]) expect(salida).not.toContain(dato);
  }, 60_000);

  it("REQ-PLA-003: un rechazo de la auditoría (4xx) no se reintenta: el arranque falla enseguida", async () => {
    // jsonb no admite U+0000: la auditoría lo rechaza siempre (auditoria-fuera-de-limite).
    const prueba = await preparar([{ ...vencida, detalle: "detalle con \u0000 que jsonb rechaza" }]);

    await expect(prueba.arrancar()).rejects.toMatchObject({ codigo: "auditoria-fuera-de-limite" });

    expect(prueba.con(SE_REINTENTA)).toEqual([]);
    expect(prueba.con("api escuchando")).toEqual([]);
  }, 60_000);

  it("REQ-PLA-003: el tope total corta los reintentos aunque queden intentos", async () => {
    await ocuparLaAuditoria();
    const pool = crearPool({ url: base.urlApp, max: 1 });
    simularElTope(pool, 200);
    const db = crearDb<object>(pool);
    alCerrar.push(() => db.destroy());
    const reintentos: Registro[] = [];
    const modo = crearModoDegradado({
      empresa: MODULOS.concesion.empresa,
      evaluar: async () => [vencida],
      db,
      log: crearLog("warn", {
        write: (linea: string) => {
          const registro = JSON.parse(linea) as Registro;
          if (registro.msg === SE_REINTENTA) reintentos.push(registro);
        },
      }),
      reloj: { ahora: () => new Date("2026-12-10T12:00:00-03:00") },
      reintentosDelArranque: { intentos: 50, esperaMs: 100, topeMs: 1000 },
    });

    await expect(modo.iniciar()).rejects.toMatchObject({ estado: 503, codigo: "auditoria-ocupada" });

    // Cada vuelta tarda unos 300 ms (200 del intento y 100 de espera): en un segundo no entran más de cuatro.
    expect(reintentos.length).toBeLessThanOrEqual(4);
  }, 60_000);

  it("REQ-PLA-003: todos los intentos entran en el tope total si cada uno espera los 2 s de T1-640", () => {
    const { intentos, esperaMs, topeMs } = REINTENTOS_DEL_ARRANQUE;
    expect(intentos * 2000 + (intentos - 1) * esperaMs).toBeLessThanOrEqual(topeMs);
  });
});
