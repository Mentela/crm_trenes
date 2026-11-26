import type { FastifyPluginAsync } from "fastify";

// Ruta de ejemplo del patrón: plugin de Fastify con esquema de respuesta declarado.
// El chequeo de base y el apagado prolijo llegan con la tarea T0-11.
export const rutasDeSalud: FastifyPluginAsync = async (app) => {
  app.get(
    "/salud",
    {
      schema: {
        response: {
          200: {
            type: "object",
            required: ["estado"],
            properties: { estado: { type: "string", enum: ["ok"] } },
          },
        },
      },
    },
    async () => ({ estado: "ok" as const }),
  );
};
