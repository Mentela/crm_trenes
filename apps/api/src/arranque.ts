// Arranque de la API: pool de la base, verificador de tokens del realm, app con las rutas de los módulos,
// migraciones y escucha. Si algo falla, cierra lo que alcanzó a abrir y propaga el error: el proceso sale con 1.
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { crearDb, crearPool, migrarMonorepo } from "@crm/db";
import { crearVerificador, type Verificador } from "@crm/identidad";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { Logger } from "pino";
import { cerrarConTope } from "./apagado.ts";
import { crearApp } from "./app.ts";
import type { Configuracion } from "./configuracion.ts";

export const RAIZ_DEL_MONOREPO = fileURLToPath(new URL("../../../", import.meta.url));

export type OpcionesDeArranque = {
  configuracion: Configuracion;
  log: Logger;
  modulos?: readonly FastifyPluginAsync[];
  /** Por omisión, el del realm de la configuración (JWKS remoto). Los tests pasan el del emisor de prueba. */
  verificar?: Verificador;
};

export type Api = {
  app: FastifyInstance;
  /** URL en la que escucha, como `http://127.0.0.1:4100`. */
  url: string;
  /** Apagado prolijo: termina los requests en curso (hasta `apagadoMaxMs`) y cierra la base. */
  detener(): Promise<void>;
};

export async function iniciarApi({ configuracion, log, modulos = [], verificar }: OpcionesDeArranque): Promise<Api> {
  const pool = crearPool({ url: configuracion.databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
  pool.on("error", (error) => log.error({ err: error }, "error en una conexión ociosa del pool"));
  const db = crearDb<object>(pool);
  const app = crearApp({
    db,
    log,
    modulos,
    verificar: verificar ?? crearVerificador(configuracion.oidc),
  });
  // Fastify corre onClose recién cuando terminaron los requests en curso: la base se cierra última.
  app.addHook("onClose", async () => {
    if (!pool.ended) await pool.end();
  });

  try {
    // Primero las rutas (una sin permiso falla acá, antes de tocar la base), después el esquema, al final el puerto.
    await app.ready();
    const aplicadas = await migrarMonorepo(pool, RAIZ_DEL_MONOREPO);
    if (aplicadas.length) log.info({ migraciones: aplicadas.length }, "migraciones aplicadas");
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
