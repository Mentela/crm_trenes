// Los PDF del inventario inicial y del reclamo hacia afuera (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2 y 9.6.7):
// las respuestas llevan la huella y el tamaño de cada uno, sin dónde está guardado (Ley 25.326, art. 9), y el documento lo
// entrega la API, con la sesión de siempre. Ninguna pantalla usa la clave ni la versión, así que no las ve ningún rol.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  type ActaDelInventario,
  type ArchivoGuardadoDelActa,
  type DependenciasDeBienes,
  type InventarioInicial,
  type PdfParaDescargar,
  pdfDelInventario,
  pdfDelReclamo,
  type Reclamo,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  erroresDeLaDescarga,
  erroresDeLecturaDelInventario,
  erroresDeLecturaDeReclamos,
  parametrosDeLaComunicacion,
  pdfEntregado,
} from "./esquemasDeLineaDeBase.ts";

// ---------------------------------------------------------------------------------------------------------------------
// Lo que se responde: cada PDF sin su lugar en el almacén

const publico = ({ huella, tamano }: ArchivoGuardadoDelActa) => ({ huella, tamano });

export const actaPublica = (acta: ActaDelInventario) => ({ ...acta, archivo: publico(acta.archivo) });

export const comunicacionPublica = <C extends { constanciaDeEnvio: ArchivoGuardadoDelActa }>(comunicacion: C) => ({
  ...comunicacion,
  constanciaDeEnvio: publico(comunicacion.constanciaDeEnvio),
});

export const inventarioPublico = (inventario: InventarioInicial) => ({
  ...inventario,
  acta: inventario.acta && actaPublica(inventario.acta),
  comunicaciones: inventario.comunicaciones.map(comunicacionPublica),
});

export const reclamoPublico = (reclamo: Reclamo) => ({
  ...reclamo,
  constatacion: reclamo.constatacion && {
    ...reclamo.constatacion,
    archivo: publico(reclamo.constatacion.archivo),
    comunicaciones: reclamo.constatacion.comunicaciones.map(comunicacionPublica),
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Las rutas que entregan cada PDF

const COMUN =
  "Lo entrega la API byte por byte, después de comparar su huella con la registrada y de dejar en la auditoría quién lo " +
  "bajó, qué documento y su huella. Se lee entero en memoria: pesa hasta el tamaño máximo de las cargas, " +
  "`ARCHIVOS_TAMANO_MAXIMO_MB` (50 MiB por omisión).";
const DE_LAS_ACTAS =
  "Solo para el concesionario dueño del registro y la CNRT: el PDF nombra a quienes firmaron y puede mostrar su documento " +
  `(Ley 25.326). ${COMUN}`;
const DE_LAS_CONSTANCIAS =
  "Solo para el concesionario dueño del registro: la constancia puede nombrar a personas de cualquiera de los destinatarios " +
  `(Ley 25.326). La CNRT ve en la lectura del registro que la comunicación existe, con su fecha y su huella. ${COMUN}`;

/** Se descarga con un nombre fijo; nadie lo guarda en un caché ni lo interpreta como otra cosa (Ley 25.326, art. 9). */
const entregar = (reply: FastifyReply, { nombre, contenido }: PdfParaDescargar) =>
  reply
    .header("content-disposition", `attachment; filename="${nombre}"`)
    .type("application/pdf")
    // Los mismos bytes, sin copiarlos: el archivo ya está entero en memoria.
    .send(Buffer.from(contenido.buffer, contenido.byteOffset, contenido.byteLength));

export function registrarRutasDeLosPdf(
  app: FastifyInstance,
  deps: DependenciasDeBienes,
  { inventarios, reclamos, tags }: { inventarios: string; reclamos: string; tags: string[] },
): void {
  const registros = [
    {
      permiso: { accion: "leer", recurso: "bienes.inventario-inicial" },
      leer: pdfDelInventario,
      errores: { ...erroresDeLecturaDelInventario, ...erroresDeLaDescarga },
      delActa: `${inventarios}/:id/acta/pdf`,
      queActa: "El PDF del acta firmada del inventario inicial (REQ-BIE-006)",
      deLaComunicacion: `${inventarios}/:id/comunicaciones/:comunicacionId/pdf`,
      queComunicacion: "El PDF de la constancia de envío de la huella del inventario (REQ-BIE-006)",
    },
    {
      permiso: { accion: "leer", recurso: "bienes.reclamo" },
      leer: pdfDelReclamo,
      errores: { ...erroresDeLecturaDeReclamos, ...erroresDeLaDescarga },
      delActa: `${reclamos}/:id/constatacion/pdf`,
      queActa: "El PDF del acta de constatación del reclamo (REQ-BIE-007)",
      deLaComunicacion: `${reclamos}/:id/constatacion/comunicaciones/:comunicacionId/pdf`,
      queComunicacion: "El PDF de la constancia de envío de la huella del acta de constatación (REQ-BIE-007)",
    },
  ] as const;
  // Los encabezados que lleva también un error. Van antes de leer.
  const cuidar = (reply: FastifyReply) =>
    reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff");
  for (const { permiso, leer, errores, delActa, queActa, deLaComunicacion, queComunicacion } of registros) {
    const comun = { tags, response: { 200: pdfEntregado, ...errores } };
    // Sin HEAD: Fastify lo atiende con el mismo camino, y quedaría auditada una entrega que no hubo.
    const opciones = { config: { permiso }, exposeHeadRoute: false };
    app.get<{ Params: { id: string } }>(
      delActa,
      { ...opciones, schema: { summary: queActa, description: DE_LAS_ACTAS, params: parametroId, ...comun } },
      async (request, reply) => {
        cuidar(reply);
        return entregar(reply, await leer(deps, usuarioDe(request), request.params.id, undefined, request.log));
      },
    );
    app.get<{ Params: { id: string; comunicacionId: string } }>(
      deLaComunicacion,
      {
        ...opciones,
        schema: {
          summary: queComunicacion,
          description: DE_LAS_CONSTANCIAS,
          params: parametrosDeLaComunicacion,
          ...comun,
        },
      },
      async (request, reply) => {
        cuidar(reply);
        const { id, comunicacionId } = request.params;
        return entregar(reply, await leer(deps, usuarioDe(request), id, comunicacionId, request.log));
      },
    );
  }
}
