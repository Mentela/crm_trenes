// Rutas de las exportaciones del módulo (T1-75): el expediente de un suceso para la JST u otra autoridad (REQ-SUC-017)
// y el módulo completo en formato abierto con sus huellas (REQ-SUC-016). Las monta `crearPluginDeSucesos`. Cada ruta
// declara `config.permiso` (ADR 0004: solo mira el rol); el caso de uso carga el suceso y aplica el alcance (contrato
// 7.2.10.2), en el expediente exige el concesionario de la empresa del suceso, exige el rol de datos reservados si se
// piden y audita. Los archivos se escriben en una carpeta temporal
// que se borra al responder; cada uno vuelve con su contenido en UTF-8, salvo los de las evidencias, en base64. Las
// dos respuestas llevan `cache-control: no-store` (pueden llevar datos personales, Ley 25.326). La exportación general
// corre de a una por proceso: arma el módulo entero en memoria y en disco. La del expediente arma sus evidencias en
// base64 en memoria: corren hasta `MAXIMO_DE_EXPEDIENTES_EN_CURSO` a la vez y sus evidencias suman hasta
// `topeDeEvidenciasDelExpediente` (T1-189). Pasado cualquiera de los dos límites responde 429 o 413 sin armar nada.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ARCHIVO_DE_MANIFIESTO, type FormatoDeExportacion } from "@crm/db";
import { usuarioDe } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  type ArchivoDelPaquete,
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

type ArchivoDevuelto = { archivo: string; contenido: string; codificacion: "utf8" | "base64" };

/** Corre `trabajo` con una carpeta temporal y devuelve, además, el contenido de cada archivo del paquete. */
async function enCarpetaTemporal<T extends { manifiesto: { archivos: ArchivoDelPaquete[] } }>(
  trabajo: (destino: string) => Promise<T>,
): Promise<{ resultado: T; archivos: ArchivoDevuelto[] }> {
  const destino = await mkdtemp(path.join(tmpdir(), "crm-sucesos-"));
  try {
    const resultado = await trabajo(destino);
    const nombres = [...resultado.manifiesto.archivos, { archivo: ARCHIVO_DE_MANIFIESTO, tipo: "manifiesto" as const }];
    const archivos = await Promise.all(
      nombres.map(async ({ archivo, tipo }): Promise<ArchivoDevuelto> => {
        const contenido = await readFile(path.join(destino, archivo));
        return tipo === "evidencia"
          ? { archivo, contenido: contenido.toString("base64"), codificacion: "base64" }
          : { archivo, contenido: contenido.toString("utf8"), codificacion: "utf8" };
      }),
    );
    return { resultado, archivos };
  } finally {
    await rm(destino, { recursive: true, force: true });
  }
}

/** Exportaciones generales que corren a la vez en este proceso. */
const MAXIMO_DE_EXPORTACIONES_GENERALES = 1;

/**
 * Exportaciones del expediente para una autoridad que corren a la vez en este proceso (de cualquier suceso y usuario).
 * Cada una tiene en memoria hasta `topeDeEvidenciasDelExpediente` de evidencias, en bytes y en base64 (T1-189).
 */
export const MAXIMO_DE_EXPEDIENTES_EN_CURSO = 2;

/** 429 con `retry-after`: el límite de exportaciones en curso de esta ruta está lleno. */
function exportacionEnCurso(reply: FastifyReply, titulo: string) {
  reply.header("retry-after", "30");
  return new ErrorDeDominio({
    codigo: "exportacion-en-curso",
    titulo,
    estado: 429,
    detalle: "Volvé a pedirla cuando termine",
  });
}

export function rutasDeExportacion(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const ahora = () => (dependencias.reloj?.ahora() ?? new Date()).toISOString();
  let generalesEnCurso = 0;
  let expedientesEnCurso = 0;

  app.get<{ Querystring: { formato?: FormatoDeExportacion } }>(
    "/sucesos/exportacion",
    {
      config: { permiso: { accion: "leer", recurso: RECURSO_DE_EXPORTACION } },
      schema: {
        summary: "Exporta el módulo de sucesos en formato abierto con sus huellas verificables (REQ-SUC-016)",
        description:
          "Un archivo CSV o JSON por tabla (sucesos, expedientes, documentos, evidencias, comunicaciones, avisos, " +
          "plan de respuesta y registros emitidos, cada uno con su fecha de conservación) y `manifiesto.json` con " +
          "la huella SHA-256 de cada archivo. De las evidencias, solo la fila con su huella, sin el archivo. Solo lo " +
          "que está en el alcance del usuario, sin datos personales reservados; los textos libres (del suceso, " +
          "sus comunicaciones, avisos, evidencias, daños, investigación, medidas, normalización, demandas, correcciones " +
          "de documentos y plan de respuesta), los valores del contenido de los documentos y las huellas de lo reservado salen como «[reservado]» " +
          "salvo con el rol `datos_reservados` (Ley 25.326). A quien no es del concesionario, los documentos para la CNRT cuyos " +
          "envíos se anularon todos por `cargado_por_error` o `documento_equivocado` no le salen: `envios_anulados_sin_documento.json` " +
          "le dice tipo, línea, período, cuándo se registró el envío, cuándo se anuló y la causa (contrato 7.6.5.1). Vacío es que " +
          "ninguno está en ese caso o que el alcance no tiene todas las empresas y todos los ramales. Queda auditada. " +
          "Corre de a una por proceso: si ya hay otra en curso responde 429.",
        tags: TAGS,
        querystring: consultaDeExportacionDelModulo,
        response: { 200: exportacionDelModulo, ...erroresDeExportacion },
      },
    },
    async (request, reply) => {
      if (generalesEnCurso >= MAXIMO_DE_EXPORTACIONES_GENERALES) {
        throw exportacionEnCurso(reply, "Ya hay una exportación del módulo en curso");
      }
      generalesEnCurso++;
      try {
        const { resultado, archivos } = await enCarpetaTemporal((destino) =>
          exportarSucesos(dependencias, usuarioDe(request), { destino, formato: request.query.formato ?? "csv" }),
        );
        // Puede llevar textos libres completos (con el rol de datos reservados): que no quede en ningún caché.
        reply.header("cache-control", "no-store");
        return { generadaEn: ahora(), ...resultado, archivos };
      } finally {
        generalesEnCurso--;
      }
    },
  );

  app.post<{ Params: { id: string }; Body: PedidoDeAutoridad }>(
    "/sucesos/:id/exportacion",
    {
      config: { permiso: { accion: "leer", recurso: "sucesos.suceso" } },
      schema: {
        summary: "Exporta el expediente del suceso para la JST u otra autoridad (REQ-SUC-017)",
        description:
          "Todos sus documentos, evidencias (la fila y el archivo, en base64), comunicaciones y lo demás " +
          "que cuelga del suceso, en un archivo por tabla, con `manifiesto.json` y la huella SHA-256 de cada " +
          "archivo. Registra la autoridad y el motivo, y queda auditada. Solo la exporta un usuario `concesionario` " +
          "de la empresa del suceso (403 para operadores, subcontratistas y la CNRT, que lo pide por su vía; " +
          "contrato 7.6.4.2). " +
          "`cambios_del_suceso` lista cada dato del suceso que cambió desde el alta, también antes de informarlo, con el " +
          "valor anterior, el nuevo y la fecha, sin quién ni por qué; lo reservado y lo que escribe una persona figura " +
          "como cambiado, sin los valores. Los del tren, la locomotora, el origen, el destino, el clima y los vagones " +
          "salen en esa tabla solo con `incluirReservados`. No dice si lo anterior ya se había informado: el parte diario y el " +
          "registro semestral, que llevan datos del suceso, no figuran en su expediente. " +
          "Los textos libres que pueden llevar datos personales, los valores del contenido de los documentos y sus " +
          "huellas salen como «[reservado]». " +
          "`incluirReservados` los entrega completos y suma los datos personales reservados (Ley 25.326); exige el " +
          "rol `datos_reservados` (403 sin él); el fundamento de la validación de un envío sale igual como «[reservado]» si quien exporta no " +
          "lo validó ni ocupa un cargo del concesionario en esa línea y ese ramal (contrato 24.3.1). Corren hasta " +
          MAXIMO_DE_EXPEDIENTES_EN_CURSO +
          " a la vez por proceso (429 con `retry-after`) y sus evidencias suman hasta un múltiplo del tamaño " +
          "máximo de archivo (413); 409 si una evidencia no coincide con su huella (queda auditado el intento) y " +
          "503 si hay evidencias y el almacén no está configurado.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeAutoridad,
        response: { 200: exportacionDelExpediente, ...erroresDeExportacion },
      },
    },
    async (request, reply) => {
      if (expedientesEnCurso >= MAXIMO_DE_EXPEDIENTES_EN_CURSO) {
        throw exportacionEnCurso(reply, "Ya hay demasiadas exportaciones de expedientes en curso");
      }
      expedientesEnCurso++;
      try {
        const { resultado, archivos } = await enCarpetaTemporal((destino) =>
          exportarExpedienteParaAutoridad(dependencias, usuarioDe(request), request.params.id, {
            ...request.body,
            destino,
          }),
        );
        // Puede llevar datos personales reservados: que no quede en ningún caché.
        reply.header("cache-control", "no-store");
        return { generadaEn: ahora(), ...resultado, archivos };
      } finally {
        expedientesEnCurso--;
      }
    },
  );
}
