// Rutas de los incidentes ambientales que nacen de los sucesos (REQ-AMB-010). Las monta `crearPluginDeAmbiente`. No hay
// alta: el incidente lo abre el suscriptor del worker desde el evento del suceso. Cada ruta declara `config.permiso`
// (solo mira el rol, ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso (empresa, línea y
// ramal) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  cerrarIncidente,
  type DependenciasDeLineaDeBase,
  type DocumentoNuevo,
  type EvidenciaNueva,
  evaluarImpacto,
  type FiltroDeIncidentes,
  leerIncidente,
  listarIncidentes,
  type PedidoDeAviso,
  type PedidoDeCierreDeIncidente,
  type PedidoDeEvaluacion,
  type PedidoDeMedida,
  registrarAvisoASeguridad,
  registrarMedidaDeContencion,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  erroresDeEscrituraDeIncidentes as erroresDeEscritura,
  filtroDeIncidentes,
  incidente,
  paginaDeIncidentes,
  pedidoDeAviso,
  pedidoDeCierre,
  pedidoDeEvaluacion,
  pedidoDeMedida,
} from "./esquemasDeIncidentes.ts";

const INCIDENTES = "/ambiente/incidentes";
const TAGS = ["Ambiente · incidentes ambientales"];

/** Hasta 10 evidencias por pedido, en base64 (un tercio más que los bytes). */
const LIMITE_DEL_CUERPO = 96 * 1024 * 1024;

type ArchivoEnCuerpo<T> = Omit<T, "contenido"> & { contenido: string };

const bytes = (contenido: string) => new Uint8Array(Buffer.from(contenido, "base64"));

export function registrarRutasDeIncidentes(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  const leer = { accion: "leer", recurso: "ambiente.incidente" } as const;
  const escribir = { accion: "escribir", recurso: "ambiente.incidente" } as const;

  app.get<{ Querystring: FiltroDeIncidentes }>(
    INCIDENTES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Incidentes ambientales que el usuario puede ver (REQ-AMB-010)",
        description:
          "Abiertos desde los sucesos con incendio, derrame o daño ambiental. Filtrados por el alcance del usuario en la " +
          "consulta; `avisoPendiente=true` da los derrames sin el aviso a Seguridad del Trabajo.",
        tags: TAGS,
        querystring: filtroDeIncidentes,
        response: { 200: paginaDeIncidentes, ...erroresDeLectura },
      },
    },
    (request) => listarIncidentes(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Params: { id: string } }>(
    `${INCIDENTES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un incidente ambiental con sus medidas de contención y el aviso a Seguridad del Trabajo",
        tags: TAGS,
        params: parametroId,
        response: { 200: incidente, ...erroresDeLectura },
      },
    },
    (request) => leerIncidente(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<{ Params: { id: string }; Body: PedidoDeEvaluacion }>(
    `${INCIDENTES}/:id/evaluacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Evalúa el impacto del incidente (REQ-AMB-010)",
        description: "Magnitud, componentes afectados y descripción; se puede volver a evaluar mientras está abierto.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeEvaluacion,
        response: { 200: incidente, ...erroresDeEscritura },
      },
    },
    (request) => evaluarImpacto(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{
    Params: { id: string };
    Body: Omit<PedidoDeMedida, "evidencias"> & { evidencias: ArchivoEnCuerpo<EvidenciaNueva>[] };
  }>(
    `${INCIDENTES}/:id/medidas`,
    {
      config: { permiso: escribir },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Registra una medida de contención con su evidencia (REQ-AMB-010)",
        description: "La evidencia queda en el almacén con su huella; la medida no se modifica después.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeMedida,
        response: { 200: incidente, ...erroresDeEscritura },
      },
    },
    (request) =>
      registrarMedidaDeContencion(dependencias, usuarioDe(request), request.params.id, {
        ...request.body,
        evidencias: request.body.evidencias.map((e) => ({ ...e, contenido: bytes(e.contenido) })),
      }),
  );

  app.post<{
    Params: { id: string };
    Body: Omit<PedidoDeAviso, "documento"> & { documento?: ArchivoEnCuerpo<DocumentoNuevo> | null };
  }>(
    `${INCIDENTES}/:id/aviso-a-seguridad`,
    {
      config: { permiso: escribir },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Registra el aviso del derrame a Seguridad del Trabajo con hora y constancia (REQ-AMB-010)",
        description:
          "Disposiciones de Seguridad Operativa X.3.5: aviso inmediato. Uno por incidente; no se modifica. El documento " +
          "de la constancia es opcional y queda con su huella.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeAviso,
        response: { 200: incidente, ...erroresDeEscritura },
      },
    },
    (request) => {
      const { documento, ...resto } = request.body;
      return registrarAvisoASeguridad(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        documento: documento ? { tipo: documento.tipo, contenido: bytes(documento.contenido) } : null,
      });
    },
  );

  app.post<{ Params: { id: string }; Body: PedidoDeCierreDeIncidente }>(
    `${INCIDENTES}/:id/cierre`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Cierra el incidente con la evidencia de las medidas o el fundamento (REQ-AMB-010)",
        description:
          "Necesita la evaluación del impacto; sin medidas de contención, el fundamento de que no hacían falta; y, con " +
          "derrame, el aviso a Seguridad del Trabajo.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeCierre,
        response: { 200: incidente, ...erroresDeEscritura },
      },
    },
    (request) => cerrarIncidente(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
