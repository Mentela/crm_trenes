import { sql } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";
import { resumenDelError } from "@crm/nucleo/errores-en-registros";
import type { FastifyPluginAsync } from "fastify";
import { esquemaDeProblema } from "./problema.ts";

// Ruta de ejemplo del patrón: plugin de Fastify con permiso y esquema de respuesta declarados (el esquema alimenta
// el OpenAPI). Técnico 9.2.2: funcionamiento 24 h; la salud la consultan el balanceador y el monitoreo.
export type OpcionesDeSalud = {
  /** La base a la que se le pregunta: lo que acepta `sql``.execute()` (un Kysely o una transacción). */
  db: Parameters<ReturnType<typeof sql>["execute"]>[0];
  /** Cuánto se espera a la base antes de declararla caída. */
  timeoutMs?: number;
};

export const baseSinRespuesta = () =>
  new ErrorDeDominio({
    codigo: "base-sin-respuesta",
    titulo: "Servicio no disponible",
    estado: 503,
    detalle: "La base de datos no responde",
  });

/** `{ error }` si la base no contestó un `select 1` dentro del tope (o falló); `null` si respondió. */
async function chequearBase(db: OpcionesDeSalud["db"], timeoutMs: number): Promise<{ error: unknown } | null> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(`la base no respondió en ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    await Promise.race([sql`select 1`.execute(db), tope]);
    return null;
  } catch (error) {
    return { error };
  } finally {
    clearTimeout(temporizador);
  }
}

export const rutasDeSalud: FastifyPluginAsync<OpcionesDeSalud> = async (app, { db, timeoutMs = 2000 }) => {
  app.get(
    "/salud",
    {
      config: { permiso: "publico" },
      schema: {
        summary: "Salud de la API y de su base de datos",
        tags: ["Plataforma"],
        response: {
          200: {
            type: "object",
            required: ["estado"],
            properties: { estado: { type: "string", enum: ["ok"] } },
          },
          503: { description: "La base no responde o la API se está apagando", ...esquemaDeProblema },
        },
      },
    },
    async (request) => {
      const falla = await chequearBase(db, timeoutMs);
      if (falla) {
        request.log.error({ falla: resumenDelError(falla.error) }, "la base no responde al chequeo de salud");
        throw baseSinRespuesta();
      }
      return { estado: "ok" as const };
    },
  );
};
