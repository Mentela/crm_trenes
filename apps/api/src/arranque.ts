// Arranque de la API: pool de la base, verificador de tokens del realm, app con las rutas de los módulos,
// esquema de la base y escucha. Si algo falla, cierra lo que alcanzó a abrir y propaga el error: el proceso sale con 1.
//
// La API atiende con la credencial de la aplicación (DATABASE_URL, crm_app), que no tiene DDL (ADR 0011). En
// producción no migra: comprueba que la base esté al día y, si no, no arranca. Migrar es un paso del despliegue
// (`pnpm --filter @crm/db db:migrar` con DATABASE_URL_MIGRACION). En desarrollo `pnpm dev` levanta API y web sin el
// worker, así que la API migra con la credencial del migrador o, si falta, con la de desarrollo y lo avisa.
//
// En producción, con la base al día, corre además el control de la configuración de los módulos (`controlDeProduccion`,
// hoy el del STC: contrato 7.7.2, REQ-STC-002): si falla, no escucha.
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, type MigracionAplicada, migracionesPendientes, migrarMonorepo } from "@crm/db";
import {
  crearVerificador,
  type OpcionesAsignacionesDeRed,
  type OpcionesVerificador,
  type Verificador,
} from "@crm/identidad";
import type { ProblemaDeArranque } from "@crm/stc/arranque";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { Logger } from "pino";
import { cerrarConTope } from "./apagado.ts";
import { crearApp } from "./app.ts";
import type { Configuracion } from "./configuracion.ts";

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
 * La configuración del STC no sirve para operar en producción (contrato 7.7.2; anexo IV 5.5): una línea sin sistema
 * conectado, con el simulador o con su licencia o contrato fuera de vigencia. El mensaje dice cuál y por qué.
 */
export class ConfiguracionDelStcNoPermiteArrancar extends Error {
  constructor(public readonly problemas: readonly ProblemaDeArranque[]) {
    super(
      `La configuración del STC no permite arrancar en producción (contrato 7.7.2): ${problemas
        .map((p) => p.detalle)
        .join("; ")}. Mientras tanto la API no escucha: ni /stc ni ningún otro módulo, así que la carga o renovación ` +
        "del sistema conectado no se puede hacer por la API. Corregir la configuración del STC en producción " +
        "requiere intervención de una persona (la vía de recuperación está pendiente de decisión en la revisión " +
        "de T1-84).",
    );
    this.name = "ConfiguracionDelStcNoPermiteArrancar";
  }
}

/** Producción: solo pregunta, con la credencial de la aplicación. Desarrollo: migra (ver el encabezado). */
async function prepararEsquema(pool: ReturnType<typeof crearPool>, configuracion: Configuracion, log: Logger) {
  if (configuracion.produccion) {
    const pendientes = await migracionesPendientes(pool, RAIZ_DEL_MONOREPO);
    if (pendientes.length) throw new BaseDesactualizada(pendientes);
    return;
  }
  const aplicadas = await migrarMonorepo(RAIZ_DEL_MONOREPO, {
    entorno: { DATABASE_URL_MIGRACION: configuracion.databaseUrlMigracion, DATABASE_URL: configuracion.databaseUrl },
    avisar: (aviso) => log.warn(aviso),
  });
  if (aplicadas.length) log.info({ migraciones: aplicadas.length }, "migraciones aplicadas");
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
   * Solo en producción, con la base al día y antes de escuchar: lanza si la configuración de los módulos no permite
   * operar (`controlarArranqueDelStc` de composicion.ts; REQ-STC-002). En desarrollo no se corre.
   */
  controlDeProduccion?: (pool: ReturnType<typeof crearPool>) => Promise<void>;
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
  controlDeProduccion,
  verificar,
  empresaConcesionaria,
  clavesDelRealm,
}: OpcionesDeArranque): Promise<Api> {
  const pool = crearPool({ url: configuracion.databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
  pool.on("error", (error) => log.error({ err: error }, "error en una conexión ociosa del pool"));
  const db = crearDb<object>(pool);
  const app = crearApp({
    db,
    log,
    modulos: [...modulos, ...(componer?.(pool) ?? [])],
    ...(asignacionesDeRed ? { asignacionesDeRed: asignacionesDeRed(pool) } : {}),
    verificar: verificar ?? crearVerificador({ ...configuracion.oidc, claves: clavesDelRealm, empresaConcesionaria }),
  });
  // Fastify corre onClose recién cuando terminaron los requests en curso: la base se cierra última.
  app.addHook("onClose", async () => {
    if (!pool.ended) await pool.end();
  });

  try {
    // Primero las rutas (una sin permiso falla acá, antes de tocar la base), después el esquema y, en producción, el
    // control de la configuración de los módulos; al final el puerto.
    await app.ready();
    await prepararEsquema(pool, configuracion, log);
    if (configuracion.produccion) await controlDeProduccion?.(pool);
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
