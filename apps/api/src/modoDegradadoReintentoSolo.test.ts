// La cola del modo degradado se reintenta sola (T1-658; REQ-STC-002 y REQ-PLA-003; contrato 7.7.2; técnico 9.1.4;
// ADR 0019 §3): un cambio que esperaba a la auditoría queda registrado en cuanto se libera, sin que llegue ningún pedido
// ni se cierre la API.
//
// La cabeza la toma otra conexión de verdad, la API corre con crm_app y el tope de la espera es el de `auditar()`
// (`ESPERA_DE_LA_CABEZA_MS`, 2 s). Solo se acorta la pausa entre un intento y el siguiente.
import { setTimeout as esperar } from "node:timers/promises";
import { ESPERA_DE_LA_CABEZA_MS } from "@crm/auditoria";
import { crearDb, crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import type { ResumenDelError } from "@crm/nucleo/errores-en-registros";
import type { FastifyBaseLogger } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, iniciarApi, RAIZ_DEL_MONOREPO } from "./arranque.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracion } from "./configuracion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { claveDeLaFalla, crearModoDegradado, type LineaDegradada } from "./modoDegradado.ts";
import { identidadDePrueba, marcarBase } from "./pruebas.test-utils.ts";

const NO_SE_PUDO = "no se pudo auditar el cambio del modo degradado";
const SE_RESOLVIO = "no quedan cambios del modo degradado pendientes de auditar";
const SOLO_EN_EL_LOG = "la API se cierra con cambios del modo degradado sin auditar: quedan solo en este log";
/** La pausa entre intentos de estos tests: un número que nadie más usa, para reconocer el temporizador de la cola. */
const PAUSA_MS = 173;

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

/** Otra conexión toma la cabeza de la auditoría hasta que se la suelta. */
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

/**
 * Deja `auditoria.cabeza` sin su fila, como en una base sin las migraciones completas, hasta que se la repone. Es la base
 * del test, que se borra al terminar; con crm_app no se puede.
 */
async function vaciarLaCabeza() {
  const otra = await base.pool.connect();
  const sinProteccion = async (sentencia: string) => {
    await otra.query("begin");
    await otra.query("alter table auditoria.cabeza disable trigger proteger");
    await otra.query(sentencia);
    await otra.query("alter table auditoria.cabeza enable trigger proteger");
    await otra.query("commit");
  };
  await otra.query("create temp table cabeza_guardada as table auditoria.cabeza");
  await sinProteccion("delete from auditoria.cabeza");
  let repuesta = false;
  const reponer = async () => {
    if (repuesta) return;
    repuesta = true;
    await sinProteccion("insert into auditoria.cabeza select * from cabeza_guardada");
    otra.release(true);
  };
  alCerrar.push(reponer);
  return reponer;
}

/** Los cambios que auditó el modo degradado, en el orden de la cadena. */
async function auditados() {
  const { rows } = await base.pool.query<{ despues: Record<string, unknown> }>(
    "select despues from auditoria.registro where actor = 'sistema:api.modo-degradado' " +
      "and despues->>'momento' = 'cambio' order by secuencia",
  );
  return rows.map((r) => r.despues);
}

/** Cuántas conexiones esperan ahora un candado en la base: son los intentos de auditar en curso. */
async function intentosEnCurso() {
  const { rows } = await base.pool.query<{ cuantos: number }>(
    "select count(*)::int as cuantos from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
  );
  return rows[0]?.cuantos ?? 0;
}
const hayUnIntento = () => vi.waitFor(async () => expect(await intentosEnCurso()).toBe(1), { timeout: 5000 });
const noHayIntento = () => vi.waitFor(async () => expect(await intentosEnCurso()).toBe(0), { timeout: 5000 });

/** Los temporizadores de la cola que están puestos, reconocidos por su pausa, y el máximo que hubo a la vez. */
function mirarLosTemporizadores() {
  const puestos = new Set<NodeJS.Timeout>();
  const visto = { maximo: 0, puestosEnTotal: 0, mantienenVivoElProceso: 0 };
  const poner = globalThis.setTimeout;
  const cortar = globalThis.clearTimeout;
  const espiaDePoner = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    funcion: (...args: unknown[]) => void,
    ms?: number,
    ...args: unknown[]
  ) => {
    if (ms !== PAUSA_MS) return poner(funcion, ms, ...args);
    const temporizador = poner(() => {
      puestos.delete(temporizador);
      funcion(...args);
    }, ms);
    puestos.add(temporizador);
    visto.puestosEnTotal++;
    visto.maximo = Math.max(visto.maximo, puestos.size);
    // `unref()` se llama después de crearlo.
    queueMicrotask(() => {
      if (puestos.has(temporizador) && temporizador.hasRef()) visto.mantienenVivoElProceso++;
    });
    return temporizador;
  }) as typeof setTimeout);
  const espiaDeCortar = vi.spyOn(globalThis, "clearTimeout").mockImplementation((temporizador) => {
    puestos.delete(temporizador as NodeJS.Timeout);
    cortar(temporizador);
  });
  alCerrar.push(async () => {
    espiaDePoner.mockRestore();
    espiaDeCortar.mockRestore();
  });
  return { puestos, visto };
}

/** La API de producción, atendida con crm_app, con la evaluación del STC y el reloj en manos del test. */
async function apiDeProduccion() {
  const { verificar, emisor } = await identidadDePrueba();
  const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
  const lineas: Registro[] = [];
  let resultado: readonly LineaDegradada[] = [];
  let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
  api = await iniciarApi({
    configuracion: leerConfiguracion({
      PUERTO_API: "0",
      HOST_API: "127.0.0.1",
      API_APAGADO_MS: "5000",
      NODE_ENV: "production",
      OIDC_EMISOR: "https://identidad.ejemplo.ar/realms/crm",
      OIDC_AUDIENCIA: "crm-api",
      DATABASE_URL: base.urlApp,
    }),
    log: crearLog("info", { write: (linea: string) => void lineas.push(JSON.parse(linea)) }),
    verificar,
    reloj: { ahora: () => new Date(ahora) },
    componer: (pool) => componerModulos({ pool, configuracion: MODULOS }),
    evaluacionDelStc: () => ({ empresa: MODULOS.concesion.empresa, evaluar: async () => resultado }),
    reintentoDeLaColaMs: PAUSA_MS,
  });
  const { url } = api;
  return {
    con: (msg: string) => lineas.filter((l) => l.msg === msg),
    /** Pasa el minuto de reevaluación y pide una ruta de operación. */
    async pedir(nuevas: readonly LineaDegradada[]) {
      resultado = nuevas;
      ahora += 60_000;
      const evaluadoEn = new Date(ahora).toISOString();
      const desde = performance.now();
      const respuesta = await fetch(`${url}/trafico/decisiones-de-sistema?linea=urquiza`, {
        headers: { authorization: `Bearer ${token}` },
      });
      await respuesta.arrayBuffer();
      return { estado: respuesta.status, evaluadoEn, tardo: performance.now() - desde };
    },
  };
}

/** El modo degradado solo, con crm_app y su pool abierto después de `cerrar()`: se ve si algo empieza más tarde. */
async function modoSolo({
  topeDeCierreMs,
  esperaDeLaConexionMs,
  envolver = (log) => log,
}: {
  topeDeCierreMs?: number;
  esperaDeLaConexionMs?: number;
  envolver?: (log: FastifyBaseLogger) => FastifyBaseLogger;
} = {}) {
  const pool = crearPool({
    url: base.urlApp,
    max: 1,
    idleTimeoutMillis: 0,
    ...(esperaDeLaConexionMs ? { connectionTimeoutMillis: esperaDeLaConexionMs } : {}),
  });
  const db = crearDb<object>(pool);
  alCerrar.push(() => db.destroy());
  const lineas: Registro[] = [];
  let resultado: readonly LineaDegradada[] = [];
  let ahora = new Date("2026-12-10T12:00:00-03:00").getTime();
  const modo = crearModoDegradado({
    empresa: MODULOS.concesion.empresa,
    evaluar: async () => resultado,
    db,
    log: envolver(crearLog("info", { write: (linea: string) => void lineas.push(JSON.parse(linea)) })),
    reloj: { ahora: () => new Date(ahora) },
    reintentoDeLaColaMs: PAUSA_MS,
    ...(topeDeCierreMs ? { topeDeCierreMs } : {}),
  });
  // Un modo sin cerrar seguiría reintentando durante el test siguiente.
  alCerrar.push(() => modo.cerrar());
  await modo.iniciar();
  return {
    modo,
    lineas,
    con: (msg: string) => lineas.filter((l) => l.msg === msg),
    /** La sesión pasa a solo lectura: la auditoría falla enseguida, en la base, con 25006. */
    soloLectura: (si: boolean) => pool.query(`set default_transaction_read_only = ${si ? "on" : "off"}`),
    /** Toma la única conexión del pool: los intentos fallan porque no consiguen ninguna. */
    async ocuparElPool() {
      const conexion = await pool.connect();
      let suelta = false;
      const soltar = async () => {
        if (!suelta) conexion.release();
        suelta = true;
      };
      alCerrar.push(soltar);
      return soltar;
    },
    async cambiar(nuevas: readonly LineaDegradada[]) {
      resultado = nuevas;
      ahora += 60_000;
      const evaluadoEn = new Date(ahora).toISOString();
      await modo.vigentes();
      return { momento: "cambio", lineasDegradadas: nuevas, evaluadoEn };
    },
  };
}

describe("la cola del modo degradado se reintenta sola (T1-658)", () => {
  it("REQ-STC-002 y REQ-PLA-003: con la auditoría otra vez libre, el cambio queda auditado sin que llegue ningún pedido, una sola vez y con su hora", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await apiDeProduccion();
    const soltar = await ocuparLaAuditoria();
    const { estado, evaluadoEn } = await prueba.pedir([vencida]);
    expect(estado).toBe(503);
    expect(await auditados()).toEqual([]);

    // Empieza otro intento sin que nadie pida nada, y también falla.
    await hayUnIntento();
    await noHayIntento();
    expect(await auditados()).toEqual([]);
    await soltar();

    const registro = { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn };
    await vi.waitFor(async () => expect(await auditados()).toEqual([registro]), { timeout: 5000 });
    // Con la cola vacía no queda ningún temporizador y nadie lo repite.
    await vi.waitFor(() => expect(temporizadores.puestos.size).toBe(0));
    const { puestosEnTotal } = temporizadores.visto;
    await esperar(PAUSA_MS * 4);
    expect(temporizadores.visto.puestosEnTotal).toBe(puestosEnTotal);
    await api?.detener();
    api = undefined;
    expect(await auditados()).toEqual([registro]);
    expect(prueba.con(SOLO_EN_EL_LOG)).toEqual([]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: si llegan pedidos de operación durante un intento, sigue habiendo uno solo, no esperan más que un intento y los cambios se auditan en orden, una vez cada uno", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await apiDeProduccion();
    const soltar = await ocuparLaAuditoria();
    const primero = await prueba.pedir([vencida]);
    let maximo = 0;
    let mirando = true;
    const mirar = (async () => {
      while (mirando) {
        maximo = Math.max(maximo, await intentosEnCurso());
        await esperar(20);
      }
    })();
    alCerrar.push(async () => {
      mirando = false;
      await mirar;
    });

    // Sin cambio nuevo, el pedido no espera el intento en curso.
    await hayUnIntento();
    const sinCambio = await prueba.pedir([vencida]);
    expect(sinCambio.tardo).toBeLessThan(ESPERA_DE_LA_CABEZA_MS / 2);
    expect(await intentosEnCurso()).toBe(1);
    // Con un cambio nuevo, espera a lo sumo un intento, como antes del temporizador.
    const segundo = await prueba.pedir([]);
    expect(segundo.tardo).toBeLessThan(ESPERA_DE_LA_CABEZA_MS + 1000);
    await hayUnIntento();
    const tercero = prueba.pedir([simulador]);
    await esperar(300);
    await soltar();
    const { evaluadoEn } = await tercero;

    const enOrden = [
      { momento: "cambio", lineasDegradadas: [vencida], evaluadoEn: primero.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [], evaluadoEn: segundo.evaluadoEn },
      { momento: "cambio", lineasDegradadas: [simulador], evaluadoEn },
    ];
    await vi.waitFor(async () => expect(await auditados()).toEqual(enOrden), { timeout: 5000 });
    await esperar(PAUSA_MS * 4);
    expect(await auditados()).toEqual(enOrden);
    expect(maximo).toBe(1);
    expect(temporizadores.visto).toMatchObject({ maximo: 1, mantienenVivoElProceso: 0 });
    expect(temporizadores.puestos.size).toBe(0);
  }, 60_000);

  it("REQ-PLA-003: sin cambios pendientes no hay ningún temporizador; con la cola con algo, uno solo que no mantiene vivo el proceso", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo();
    await prueba.cambiar([vencida]);
    await prueba.cambiar([]);
    expect(await auditados()).toHaveLength(2);
    expect(temporizadores.visto.puestosEnTotal).toBe(0);

    await prueba.soloLectura(true);
    await prueba.cambiar([simulador]);
    expect(temporizadores.puestos.size).toBe(1);
    await vi.waitFor(() => expect(temporizadores.visto.puestosEnTotal).toBeGreaterThan(3), { timeout: 5000 });
    expect(temporizadores.visto).toMatchObject({ maximo: 1, mantienenVivoElProceso: 0 });
  }, 60_000);
});

describe("lo que deja en el log la cola que se reintenta sola (T1-658)", () => {
  it("REQ-PLA-003: el mismo error repetido queda en el log al empezar y al resolverse; un error distinto o un cambio nuevo, también, con la cola completa", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo();
    const { visto } = temporizadores;
    const variosIntentosMas = () => {
      const desde = visto.puestosEnTotal;
      return vi.waitFor(() => expect(visto.puestosEnTotal).toBeGreaterThan(desde + 3), { timeout: 5000 });
    };
    await prueba.soloLectura(true);
    const primero = await prueba.cambiar([vencida]);
    await variosIntentosMas();
    expect(prueba.con(NO_SE_PUDO)).toEqual([
      expect.objectContaining({ level: 50, cambiosPendientes: 1, pendientes: [primero] }),
    ]);

    const segundo = await prueba.cambiar([]);
    await variosIntentosMas();
    expect(prueba.con(NO_SE_PUDO)).toHaveLength(2);
    expect(prueba.con(NO_SE_PUDO)[1]).toMatchObject({ cambiosPendientes: 2, pendientes: [primero, segundo] });

    // Otro error: la auditoría ocupada. Queda una vez, aunque se repita.
    const soltar = await ocuparLaAuditoria();
    await prueba.soloLectura(false);
    await vi.waitFor(() => expect(prueba.con(NO_SE_PUDO)).toHaveLength(3), { timeout: 5000 });
    expect(prueba.con(NO_SE_PUDO)[2]).toMatchObject({
      falla: { codigo: "auditoria-ocupada" },
      pendientes: [primero, segundo],
    });
    await hayUnIntento();
    await noHayIntento();
    expect(prueba.con(NO_SE_PUDO)).toHaveLength(3);
    expect(prueba.con(SE_RESOLVIO)).toEqual([]);

    await soltar();
    await vi.waitFor(() => expect(prueba.con(SE_RESOLVIO)).toHaveLength(1), { timeout: 5000 });
    // Cada intento que falló puso un temporizador, y ninguno más.
    expect(prueba.con(SE_RESOLVIO)[0]).toMatchObject({
      level: 30,
      cambiosAuditados: 2,
      intentosFallidos: visto.puestosEnTotal,
    });
    expect(await auditados()).toEqual([primero, segundo]);

    // Otra falla más adelante es otra: vuelve a dejar constancia.
    await prueba.soloLectura(true);
    await prueba.cambiar([simulador]);
    expect(prueba.con(NO_SE_PUDO)).toHaveLength(4);
  }, 60_000);

  it("REQ-PLA-003: después de resolverse, el mismo error vuelve a quedar en el log aunque lo encuentre el temporizador, y el aviso de que se resolvió cuenta solo el segundo corte", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo();
    const { visto } = temporizadores;
    /** Falla primero un pedido, por la base en solo lectura; la auditoría ocupada la encuentra el temporizador. */
    const corte = async (cambios: readonly (readonly LineaDegradada[])[]) => {
      const [escritas, resueltas, puestos] = [
        prueba.con(NO_SE_PUDO).length,
        prueba.con(SE_RESOLVIO).length,
        visto.puestosEnTotal,
      ];
      await prueba.soloLectura(true);
      for (const cambio of cambios) await prueba.cambiar(cambio);
      expect(prueba.con(NO_SE_PUDO)).toHaveLength(escritas + cambios.length);
      const soltar = await ocuparLaAuditoria();
      await prueba.soloLectura(false);
      await hayUnIntento();
      await noHayIntento();
      await hayUnIntento();
      const nuevas = prueba.con(NO_SE_PUDO).slice(escritas + cambios.length);
      await soltar();
      await vi.waitFor(() => expect(prueba.con(SE_RESOLVIO)).toHaveLength(resueltas + 1), { timeout: 5000 });
      return { nuevas, resuelto: prueba.con(SE_RESOLVIO).at(-1), intentos: visto.puestosEnTotal - puestos };
    };
    const ocupada = [expect.objectContaining({ falla: expect.objectContaining({ codigo: "auditoria-ocupada" }) })];

    const primero = await corte([[vencida], []]);
    expect(primero.nuevas).toEqual(ocupada);
    expect(primero.resuelto).toMatchObject({ cambiosAuditados: 2, intentosFallidos: primero.intentos });

    const segundo = await corte([[simulador]]);
    expect(segundo.nuevas).toEqual(ocupada);
    expect(segundo.resuelto).toMatchObject({ cambiosAuditados: 1, intentosFallidos: segundo.intentos });
  }, 60_000);

  it("REQ-PLA-003: dos errores de la misma clase, sin código y de distinto origen, quedan los dos en el log, una vez cada uno aunque se repitan", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo({ esperaDeLaConexionMs: 1000 });
    const { visto } = temporizadores;
    const dosIntentosMas = () => {
      const desde = visto.puestosEnTotal;
      return vi.waitFor(() => expect(visto.puestosEnTotal).toBeGreaterThan(desde + 2), { timeout: 10_000 });
    };
    // El pool que no da ninguna conexión.
    const soltarElPool = await prueba.ocuparElPool();
    const cambio = await prueba.cambiar([vencida]);
    await dosIntentosMas();
    expect(prueba.con(NO_SE_PUDO)).toHaveLength(1);

    // La auditoría sin su cabeza: lo encuentra el temporizador.
    const reponer = await vaciarLaCabeza();
    await soltarElPool();
    await dosIntentosMas();
    const escritas = prueba.con(NO_SE_PUDO);
    expect(escritas).toHaveLength(2);
    const fallas = escritas.map((l) => l.falla as ResumenDelError);
    for (const falla of fallas) {
      expect(falla.clase).toBe("Error");
      expect(falla).not.toHaveProperty("codigo");
    }
    expect(fallas[0]?.pila[0]).toContain("pg-pool");
    expect(fallas[1]?.pila[0]).toContain("plataforma/auditoria/src/auditar.ts");

    // La clave con la que se reconocen no se escribe, y del mensaje de los errores no hay nada.
    const todo = JSON.stringify(prueba.lineas);
    for (const linea of escritas) {
      const claves = ["cambiosPendientes", "falla", "level", "msg", "pendientes", "proceso", "time"];
      expect(Object.keys(linea).sort()).toEqual(claves);
      const clave = claveDeLaFalla(linea.falla as ResumenDelError);
      expect(todo).not.toContain(clave);
      expect(todo).not.toContain(JSON.stringify(clave).slice(1, -1));
    }
    expect(todo).not.toMatch(/timeout exceeded|está vacía/);

    await reponer();
    await vi.waitFor(async () => expect(await auditados()).toEqual([cambio]), { timeout: 5000 });
  }, 60_000);

  it("REQ-PLA-003: si durante el intento del temporizador entra un cambio nuevo y el error es el de siempre, ese cambio igual queda completo en el log", async () => {
    const prueba = await modoSolo();
    await ocuparLaAuditoria();
    const primero = await prueba.cambiar([vencida]);
    await hayUnIntento();
    const segundo = await prueba.cambiar([simulador]);

    expect(prueba.con(NO_SE_PUDO)).toHaveLength(2);
    expect(prueba.con(NO_SE_PUDO)[1]).toMatchObject({ pendientes: [primero, segundo] });
  }, 60_000);

  it("REQ-PLA-003: si hasta el log falla durante un intento del temporizador, no queda ningún rechazo sin atender y el cambio se audita igual", async () => {
    const sinAtender: unknown[] = [];
    const anotar = (motivo: unknown) => void sinAtender.push(motivo);
    process.on("unhandledRejection", anotar);
    alCerrar.push(async () => void process.off("unhandledRejection", anotar));
    let falla = false;
    let fallasDelLog = 0;
    const prueba = await modoSolo({
      envolver: (log) =>
        new Proxy(log, {
          get(destino, clave) {
            const valor = Reflect.get(destino, clave);
            if (clave !== "error" || !falla) return typeof valor === "function" ? valor.bind(destino) : valor;
            return () => {
              fallasDelLog++;
              throw new Error("el log no escribe");
            };
          },
        }),
    });
    await prueba.soloLectura(true);
    const cambio = await prueba.cambiar([vencida]);
    falla = true;
    // Otro error, para que el temporizador lo quiera escribir.
    const soltar = await ocuparLaAuditoria();
    await prueba.soloLectura(false);
    await vi.waitFor(() => expect(fallasDelLog).toBeGreaterThan(0), { timeout: 5000 });
    await soltar();

    await vi.waitFor(async () => expect(await auditados()).toEqual([cambio]), { timeout: 5000 });
    await esperar(50);
    expect(sinAtender).toEqual([]);
  }, 60_000);
});

describe("el cierre corta el reintento de la cola (T1-658)", () => {
  it("REQ-STC-002 y REQ-PLA-003: al cerrar con el temporizador puesto, se corta y no empieza ningún registro después", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo();
    await prueba.soloLectura(true);
    const cambio = await prueba.cambiar([vencida]);
    expect(temporizadores.puestos.size).toBe(1);

    await prueba.modo.cerrar();
    expect(temporizadores.puestos.size).toBe(0);
    expect(prueba.con(SOLO_EN_EL_LOG)).toEqual([expect.objectContaining({ pendientes: [cambio] })]);
    // Con la base otra vez sana, un intento más dejaría su registro.
    await prueba.soloLectura(false);
    await esperar(PAUSA_MS * 4);
    expect(temporizadores.puestos.size).toBe(0);
    expect(await auditados()).toEqual([]);
  }, 60_000);

  it("REQ-STC-002 y REQ-PLA-003: si al cerrar hay un intento del temporizador en curso y falla después del tope, no empieza ningún otro", async () => {
    const temporizadores = mirarLosTemporizadores();
    const prueba = await modoSolo({ topeDeCierreMs: 300 });
    const soltar = await ocuparLaAuditoria();
    await prueba.cambiar([vencida]);
    await hayUnIntento();

    await prueba.modo.cerrar();
    expect(prueba.con(SOLO_EN_EL_LOG)).toHaveLength(1);
    await prueba.modo.esperarAuditoria();
    await soltar();
    await esperar(PAUSA_MS * 4);
    expect(temporizadores.puestos.size).toBe(0);
    expect(await auditados()).toEqual([]);
  }, 60_000);
});
