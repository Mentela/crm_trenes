// Arranque de la API: pool de la base, verificador de tokens del realm, app con las rutas de los módulos,
// esquema de la base y escucha. Si algo falla, cierra lo que alcanzó a abrir y propaga el error: el proceso sale con 1.
//
// La API atiende con la credencial de la aplicación (DATABASE_URL, crm_app), que no tiene DDL (ADR 0011). En
// producción no migra: comprueba que la base esté al día y, si no, no arranca. Migrar es un paso del despliegue
// (`pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION). En desarrollo `pnpm dev` levanta API y web sin el
// worker, así que la API migra con la credencial del migrador o, si falta, con la de desarrollo y lo avisa.
//
// Antes que nada, en producción exige la marca `entorno=produccion` de la base (marcaDeProduccion.ts, T1-385): sobre una
// base sin marcar o con datos de prueba no arranca, no pide migrarla y no escribe nada. Fuera de producción no arranca ni
// migra si la marca dice `produccion` o si está y no la puede leer (T1-403). La lectura tiene tope: con la tabla bloqueada
// o una base que no contesta, no arranca en ningún modo y lo dice (T1-450).
//
// En producción, con la base al día y antes de escuchar, evalúa la configuración del STC (contrato 7.7.2, REQ-STC-002)
// y audita y loguea qué líneas quedan en modo degradado y por qué (ADR 0019). Nunca impide arrancar: las rutas de
// operación de STC y tráfico de esas líneas responden 503 y la configuración del STC se corrige desde la propia API.
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, type MigracionAplicada, migracionesPendientes, migrarMonorepo } from "@crm/db";
import {
  crearVerificador,
  type OpcionesAsignacionesDeRed,
  type OpcionesVerificador,
  type Verificador,
} from "@crm/identidad";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { type ResumenDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { Logger } from "pino";
import { cerrarConTope } from "./apagado.ts";
import { crearApp } from "./app.ts";
import type { Configuracion } from "./configuracion.ts";
import {
  BaseDeProduccionFueraDeProduccion,
  BaseSinMarcaDeProduccion,
  exigirMarcaDeProduccion,
  MarcaIlegibleFueraDeProduccion,
  MarcaSinRespuesta,
  rechazarBaseDeProduccion,
} from "./marcaDeProduccion.ts";
import {
  crearModoDegradado,
  type EvaluacionDelStc,
  REINTENTO_DE_LA_COLA_MS,
  TOPE_DE_CIERRE_MS,
} from "./modoDegradado.ts";

export const RAIZ_DEL_MONOREPO = fileURLToPath(new URL("../../../", import.meta.url));

/** Cuántas migraciones pendientes nombra el mensaje; el resto se cuenta. */
const PENDIENTES_A_NOMBRAR = 5;

/** La base de producción no tiene aplicadas todas las migraciones del código: la API no arranca. */
export class BaseDesactualizada extends Error {
  constructor(public readonly pendientes: readonly MigracionAplicada[]) {
    const nombres = pendientes.slice(0, PENDIENTES_A_NOMBRAR).map((m) => `${m.esquema}/${m.nombre}`);
    const resto = pendientes.length - nombres.length;
    const cuantas = pendientes.length === 1 ? "falta 1 migración" : `faltan ${pendientes.length} migraciones`;
    super(
      `La base no está al día: ${cuantas} (${nombres.join(", ")}${resto > 0 ? ` y ${resto} más` : ""}). ` +
        "En producción la API no migra (ADR 0011): corré `pnpm --filter @crm/db db:migrar` con " +
        "DATABASE_URL_MIGRACION y volvé a arrancarla.",
    );
    this.name = "BaseDesactualizada";
  }
}

/**
 * Los errores del arranque que escribe esta API para quien despliega: dicen qué falta y cómo se arregla, y se arman con
 * textos fijos, nombres de migraciones, el valor de la marca y un código. Ninguno repite el mensaje de otro error.
 */
const CON_INSTRUCCIONES = [
  BaseDesactualizada,
  BaseSinMarcaDeProduccion,
  BaseDeProduccionFueraDeProduccion,
  MarcaIlegibleFueraDeProduccion,
  MarcaSinRespuesta,
];

/**
 * Lo que va al log si la API no pudo arrancar (T1-581; Ley 25.326, arts. 4 y 9): el resumen y, solo en los de
 * `CON_INSTRUCCIONES`, el `motivo`. De cualquier otro error, el mensaje no se escribe.
 */
export function fallaDelArranque(error: unknown): { falla: ResumenDelError; motivo?: string } {
  const propio = CON_INSTRUCCIONES.find((clase) => error instanceof clase);
  return { falla: resumenDelError(error), ...(propio ? { motivo: (error as Error).message } : {}) };
}

/**
 * Producción: exige la marca y solo pregunta si la base está al día, con la credencial de la aplicación. Desarrollo:
 * rechaza una base marcada como de producción, o con una marca que no puede leer, y migra (ver el encabezado).
 */
async function prepararEsquema(pool: ReturnType<typeof crearPool>, configuracion: Configuracion, log: Logger) {
  if (configuracion.produccion) {
    // Primero la marca: con la base equivocada, el mensaje de las migraciones diría que la migren.
    await exigirMarcaDeProduccion(configuracion.databaseUrl);
    const pendientes = await migracionesPendientes(pool, RAIZ_DEL_MONOREPO);
    if (pendientes.length) throw new BaseDesactualizada(pendientes);
    return;
  }
  // Antes de migrar: con NODE_ENV ausente o mal escrito, esto podría ser la base de producción.
  await rechazarBaseDeProduccion(configuracion.databaseUrl);
  const aplicadas = await migrarMonorepo(RAIZ_DEL_MONOREPO, {
    entorno: { DATABASE_URL_MIGRACION: configuracion.databaseUrlMigracion, DATABASE_URL: configuracion.databaseUrl },
    avisar: (aviso) => log.warn(aviso),
  });
  if (aplicadas.length) log.info({ migraciones: aplicadas.length }, "migraciones aplicadas");
}

/** `pool.end()` con tope: si quedan consultas en vuelo que no terminan, no espera más y lo deja en el log. */
async function cerrarPoolConTope(pool: ReturnType<typeof crearPool>, topeMs: number, log: Logger) {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const fin = pool.end().then(
    () => "cerrado" as const,
    (error: unknown) => {
      log.error({ falla: resumenDelError(error) }, "error al cerrar el pool de la base");
      return "cerrado" as const;
    },
  );
  const tope = new Promise<"vencido">((listo) => {
    temporizador = setTimeout(() => listo("vencido"), topeMs);
  });
  try {
    if ((await Promise.race([fin, tope])) === "vencido") {
      log.error(
        { topeDeCierreMs: topeMs, clientesTomados: pool.totalCount - pool.idleCount },
        "el pool de la base no se cerró a tiempo: quedan consultas en vuelo y la API se cierra sin esperarlas",
      );
    }
  } finally {
    clearTimeout(temporizador);
  }
}

export type OpcionesDeArranque = {
  configuracion: Configuracion;
  log: Logger;
  modulos?: readonly FastifyPluginAsync[];
  /**
   * Arma los plugins de los módulos con el pool de la API (`componerModulos` de composicion.ts): se suman después de
   * `modulos`. El proceso real lo usa; los tests pueden pasar solo `modulos`.
   */
  componer?: (pool: ReturnType<typeof crearPool>) => readonly FastifyPluginAsync[];
  /**
   * Las asignaciones de ramales de la red para el plugin de identidad (`componerAsignacionesDeRed` de composicion.ts;
   * ADR 0009 §4, REQ-RED-006). Sin esto, el alcance de un subcontratista es el de su token.
   */
  asignacionesDeRed?: (pool: ReturnType<typeof crearPool>) => OpcionesAsignacionesDeRed;
  /**
   * Solo en producción: la evaluación del STC para el modo degradado (`componerEvaluacionDelStc` de composicion.ts;
   * REQ-STC-002, ADR 0019). Se corre con la base al día y antes de escuchar, se audita y se loguea; no impide arrancar.
   * En desarrollo no se usa.
   */
  evaluacionDelStc?: (pool: ReturnType<typeof crearPool>) => EvaluacionDelStc;
  /** El reloj del modo degradado (reevalúa al cambiar el día). Por omisión, el del sistema. */
  reloj?: Reloj;
  /**
   * Tope de cada paso del cierre de la base en `onClose`: el último intento de auditar del modo degradado y, después,
   * `pool.end()`. Por omisión, `TOPE_DE_CIERRE_MS`; los tests lo acortan.
   */
  topeDeCierreMs?: number;
  /** Pausa entre los reintentos de la cola del modo degradado. Por omisión, `REINTENTO_DE_LA_COLA_MS`; los tests la acortan. */
  reintentoDeLaColaMs?: number;
  /** Por omisión, el del realm de la configuración (JWKS remoto). Los tests pasan el del emisor de prueba. */
  verificar?: Verificador;
  /**
   * Empresa del concesionario (`CONCESION_EMPRESA`, configuracionDeLosModulos.ts) para el verificador del realm: los
   * roles reservados (administración, datos reservados) solo valen en sus usuarios (contrato 7.2.10.2, Ley 25.326).
   * Sin ella, todo token con un rol reservado recibe 403 `rol-reservado-no-habilitado`. No cambia un `verificar`
   * pasado.
   */
  empresaConcesionaria?: string;
  /** Claves del realm para el verificador que arma el arranque. Por omisión, su JWKS; los tests pasan las de prueba. */
  clavesDelRealm?: OpcionesVerificador["claves"];
};

export type Api = {
  app: FastifyInstance;
  /** URL en la que escucha, como `http://127.0.0.1:4100`. */
  url: string;
  /** Apagado prolijo: termina los requests en curso (hasta `apagadoMaxMs`) y cierra la base. */
  detener(): Promise<void>;
};

export async function iniciarApi({
  configuracion,
  log,
  modulos = [],
  componer,
  asignacionesDeRed,
  evaluacionDelStc,
  reloj = relojDelSistema,
  topeDeCierreMs = TOPE_DE_CIERRE_MS,
  reintentoDeLaColaMs = REINTENTO_DE_LA_COLA_MS,
  verificar,
  empresaConcesionaria,
  clavesDelRealm,
}: OpcionesDeArranque): Promise<Api> {
  const pool = crearPool({ url: configuracion.databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
  pool.on("error", (error) => log.error({ falla: resumenDelError(error) }, "error en una conexión ociosa del pool"));
  const db = crearDb<object>(pool);
  const modoDegradado =
    configuracion.produccion && evaluacionDelStc
      ? crearModoDegradado({ ...evaluacionDelStc(pool), db, log, reloj, topeDeCierreMs, reintentoDeLaColaMs })
      : undefined;
  const app = crearApp({
    db,
    log,
    modulos: [...modulos, ...(componer?.(pool) ?? [])],
    ...(asignacionesDeRed ? { asignacionesDeRed: asignacionesDeRed(pool) } : {}),
    ...(modoDegradado ? { modoDegradado } : {}),
    verificar: verificar ?? crearVerificador({ ...configuracion.oidc, claves: clavesDelRealm, empresaConcesionaria }),
  });
  // Fastify corre onClose recién cuando terminaron los requests en curso: la base se cierra última. Antes, el modo
  // degradado intenta por última vez auditar los cambios pendientes y, si no puede, los deja completos en el log
  // (ADR 0019 §3; contrato 7.7.2; técnico 9.1.4). `pool.end()` espera a que se liberen todos los clientes: si el último
  // intento quedó colgado (base que no responde, bloqueo de `auditoria.cabeza`), su cliente sigue tomado después del
  // tope de `cerrar()`. Por eso el cierre del pool también tiene tope: el apagado vuelve igual y el proceso sale; la
  // cola ya quedó completa en el log antes (técnico 9.2.2; ADR 0008).
  app.addHook("onClose", async () => {
    await modoDegradado?.cerrar();
    if (!pool.ended) await cerrarPoolConTope(pool, topeDeCierreMs, log);
  });

  try {
    // Primero las rutas (una sin permiso falla acá, antes de tocar la base); después, en producción la marca, y el
    // esquema; en producción, la evaluación del STC (modo degradado, ADR 0019: audita y loguea, no impide arrancar); al
    // final el puerto.
    await app.ready();
    await prepararEsquema(pool, configuracion, log);
    await modoDegradado?.iniciar();
    await app.listen({ port: configuracion.puerto, host: configuracion.host });
  } catch (error) {
    await app.close().catch(() => {});
    if (!pool.ended) await pool.end();
    throw error;
  }

  const { address, port, family } = app.server.address() as AddressInfo;
  const url = `http://${family === "IPv6" ? `[${address}]` : address}:${port}`;
  log.info({ url }, "api escuchando");
  return { app, url, detener: () => cerrarConTope(app, configuracion.apagadoMaxMs) };
}
