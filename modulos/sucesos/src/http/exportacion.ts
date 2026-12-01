// Rutas de las exportaciones del módulo (T1-75): el expediente de un suceso para la JST u otra autoridad (REQ-SUC-017)
// y el módulo completo en formato abierto con sus huellas (REQ-SUC-016). Las monta `crearPluginDeSucesos`. Cada ruta
// declara `config.permiso` (ADR 0004: solo mira el rol); el caso de uso carga el suceso y aplica el alcance (contrato
// 7.2.10.2), exige el rol de datos reservados si se piden y audita. Los archivos se escriben en una carpeta temporal
// que se borra al responder.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ARCHIVO_DE_MANIFIESTO, type FormatoDeExportacion } from "@crm/db";
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  type DependenciasDeSucesos,
  exportarExpedienteParaAutoridad,
  exportarSucesos,
  type PedidoDeAutoridad,
  RECURSO_DE_EXPORTACION,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  consultaDeExportacionDelModulo,
  erroresDeExportacion,
  exportacionDelExpediente,
  exportacionDelModulo,
  pedidoDeAutoridad,
} from "./esquemasDeExportacion.ts";

const TAGS = ["Sucesos · exportación"];

/** Corre `trabajo` con una carpeta temporal y devuelve, además, el contenido de los archivos que escribió. */
async function enCarpetaTemporal<T>(
  trabajo: (destino: string) => Promise<T>,
  nombres: (resultado: T) => string[],
): Promise<{ resultado: T; archivos: { archivo: string; contenido: string }[] }> {
  const destino = await mkdtemp(path.join(tmpdir(), "crm-sucesos-"));
  try {
    const resultado = await trabajo(destino);
    const archivos = await Promise.all(
      nombres(resultado).map(async (archivo) => ({
        archivo,
        contenido: await readFile(path.join(destino, archivo), "utf8"),
      })),
    );
    return { resultado, archivos };
  } finally {
    await rm(destino, { recursive: true, force: true });
  }
}

export function rutasDeExportacion(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const ahora = () => (dependencias.reloj?.ahora() ?? new Date()).toISOString();

  app.get<{ Querystring: { formato?: FormatoDeExportacion } }>(
    "/sucesos/exportacion",
    {
      config: { permiso: { accion: "leer", recurso: RECURSO_DE_EXPORTACION } },
      schema: {
        summary: "Exporta el módulo de sucesos en formato abierto con sus huellas verificables (REQ-SUC-016)",
        description:
          "Un archivo CSV o JSON por tabla (sucesos, expedientes, documentos, evidencias, comunicaciones, avisos, " +
          "plan de respuesta y registros emitidos, cada uno con su fecha de conservación) y `manifiesto.json` con " +
          "la huella SHA-256 de cada archivo. Solo lo que está en el alcance del usuario, sin datos personales " +
          "reservados; queda auditada.",
        tags: TAGS,
        querystring: consultaDeExportacionDelModulo,
        response: { 200: exportacionDelModulo, ...erroresDeExportacion },
      },
    },
    async (request) => {
      const { resultado, archivos } = await enCarpetaTemporal(
        (destino) =>
          exportarSucesos(dependencias, usuarioDe(request), { destino, formato: request.query.formato ?? "csv" }),
        ({ manifiesto, contenidos }) => [
          ...manifiesto.tablas.map((t) => t.archivo),
          ARCHIVO_DE_MANIFIESTO,
          contenidos.archivo,
        ],
      );
      return { generadaEn: ahora(), ...resultado, archivos };
    },
  );

  app.post<{ Params: { id: string }; Body: PedidoDeAutoridad }>(
    "/sucesos/:id/exportacion",
    {
      config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } },
      schema: {
        summary: "Exporta el expediente del suceso para la JST u otra autoridad (REQ-SUC-017)",
        description:
          "Todos sus documentos, evidencias con huella, comunicaciones y lo demás que cuelga del suceso, en un " +
          "archivo por tabla con `manifiesto.json`, más `historial_de_auditoria.json` con el historial de auditoría " +
          "del suceso (sin valores reservados) y su huella. Registra la autoridad y el motivo, y queda auditada. " +
          "`incluirReservados` suma los datos personales reservados (Ley 25.326) y exige el rol `datos_reservados` " +
          "(403 sin él).",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeAutoridad,
        response: { 200: exportacionDelExpediente, ...erroresDeExportacion },
      },
    },
    async (request, reply) => {
      const { resultado, archivos } = await enCarpetaTemporal(
        (destino) =>
          exportarExpedienteParaAutoridad(dependencias, usuarioDe(request), request.params.id, {
            ...request.body,
            destino,
          }),
        ({ manifiesto, historial, contenidos }) => [
          ...manifiesto.tablas.map((t) => t.archivo),
          ARCHIVO_DE_MANIFIESTO,
          historial.archivo,
          contenidos.archivo,
        ],
      );
      // Puede llevar datos personales reservados: que no quede en ningún caché.
      reply.header("cache-control", "no-store");
      return { generadaEn: ahora(), ...resultado, archivos };
    },
  );
}
