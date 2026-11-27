// Rutas de las inspecciones y el monitoreo (REQ-AMB-009), los desvíos y las acciones correctivas con verificación de
// eficacia (REQ-AMB-013). Las monta `crearPluginDeAmbiente`. Cada ruta declara `config.permiso` (solo mira el rol,
// ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso (empresa, línea y ramal) y es la única
// que escribe.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  type CambiosDeAccionCorrectiva,
  type CambiosDeInspeccion,
  catalogoDeAspectos,
  crearAccionCorrectiva,
  type DependenciasDeLineaDeBase,
  type EvidenciaNueva,
  editarAccionCorrectiva,
  editarInspeccion,
  type FiltroDeAccionesCorrectivas,
  type FiltroDeDesvios,
  type FiltroDeInspecciones,
  implementarAccionCorrectiva,
  leerAccionCorrectiva,
  leerDesvio,
  leerInspeccion,
  listarAccionesCorrectivas,
  listarDesvios,
  listarInspecciones,
  type NuevaAccionCorrectiva,
  type NuevaInspeccion,
  type PedidoDeImplementacion,
  type PedidoDeVerificacion,
  registrarInspeccion,
  verificarEficacia,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  accionCorrectiva,
  cambiosDeAccionCorrectiva,
  cambiosDeInspeccion,
  desvio,
  erroresDeEscrituraDeInspecciones as erroresDeEscritura,
  catalogoDeAspectos as esquemaDelCatalogo,
  filtroDeAccionesCorrectivas,
  filtroDeDesvios,
  filtroDeInspecciones,
  filtroDelCatalogo,
  inspeccion,
  nuevaAccionCorrectiva,
  nuevaInspeccion,
  paginaDeAccionesCorrectivas,
  paginaDeDesvios,
  paginaDeInspecciones,
  pedidoDeImplementacion,
  pedidoDeVerificacion,
} from "./esquemasDeInspecciones.ts";

const INSPECCIONES = "/ambiente/inspecciones";
const DESVIOS = "/ambiente/desvios";
const ACCIONES = "/ambiente/acciones-correctivas";
const TAGS = ["Ambiente · inspecciones, desvíos y acciones correctivas"];

/** Hasta 10 evidencias por pedido, en base64 (un tercio más que los bytes). */
const LIMITE_DEL_CUERPO = 96 * 1024 * 1024;

type EvidenciaEnCuerpo = Omit<EvidenciaNueva, "contenido"> & { contenido: string };

const decodificar = (evidencias: readonly EvidenciaEnCuerpo[]): EvidenciaNueva[] =>
  evidencias.map((e) => ({ ...e, contenido: new Uint8Array(Buffer.from(e.contenido, "base64")) }));

export function registrarRutasDeInspecciones(app: FastifyInstance, dependencias: DependenciasDeLineaDeBase): void {
  const leerInspecciones = { accion: "leer", recurso: "ambiente.inspeccion" } as const;
  const escribirInspecciones = { accion: "escribir", recurso: "ambiente.inspeccion" } as const;
  const leerDesvios = { accion: "leer", recurso: "ambiente.desvio" } as const;
  const leerAcciones = { accion: "leer", recurso: "ambiente.accion-correctiva" } as const;
  const escribirAcciones = { accion: "escribir", recurso: "ambiente.accion-correctiva" } as const;

  app.get<{ Querystring: FiltroDeInspecciones }>(
    INSPECCIONES,
    {
      config: { permiso: leerInspecciones },
      schema: {
        summary: "Inspecciones y monitoreos que el usuario puede ver (REQ-AMB-009)",
        description: "Filtrados por el alcance del usuario en la consulta; `legajoId` filtra por contratista.",
        tags: TAGS,
        querystring: filtroDeInspecciones,
        response: { 200: paginaDeInspecciones, ...erroresDeLectura },
      },
    },
    (request) => listarInspecciones(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: Omit<NuevaInspeccion, "evidencias"> & { evidencias: EvidenciaEnCuerpo[] } }>(
    INSPECCIONES,
    {
      config: { permiso: escribirInspecciones },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Alta de una inspección o monitoreo con sus evidencias (REQ-AMB-009)",
        description:
          "La empresa es la del usuario autenticado; la línea y el ramal, de su alcance, y el km, en el eje. El aspecto " +
          "es del catálogo vigente a la fecha. Un resultado «no conforme» abre un desvío (REQ-AMB-013).",
        tags: TAGS,
        body: nuevaInspeccion,
        response: { 201: inspeccion, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await registrarInspeccion(dependencias, usuarioDe(request), {
        ...request.body,
        evidencias: decodificar(request.body.evidencias),
      });
      return reply.status(201).header("location", `${INSPECCIONES}/${creada.id}`).send(creada);
    },
  );

  app.get<{ Querystring: { fecha?: string } }>(
    `${INSPECCIONES}/aspectos`,
    {
      config: { permiso: leerInspecciones },
      schema: {
        summary: "Catálogo versionado de aspectos ambientales y sociales vigente a una fecha (REQ-AMB-009)",
        tags: TAGS,
        querystring: filtroDelCatalogo,
        response: { 200: esquemaDelCatalogo, ...erroresDeLectura },
      },
    },
    (request) => catalogoDeAspectos(dependencias, request.query.fecha),
  );

  app.get<{ Params: { id: string } }>(
    `${INSPECCIONES}/:id`,
    {
      config: { permiso: leerInspecciones },
      schema: {
        summary: "Una inspección con sus evidencias y el desvío que abrió",
        tags: TAGS,
        params: parametroId,
        response: { 200: inspeccion, ...erroresDeLectura },
      },
    },
    (request) => leerInspeccion(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeInspeccion }>(
    `${INSPECCIONES}/:id`,
    {
      config: { permiso: escribirInspecciones },
      schema: {
        summary: "Edición de una inspección: responsable, ubicación, ámbito y contratista",
        description:
          "Lo constatado (fecha, aspecto, resultado y observaciones) y las evidencias no cambian. La empresa no cambia " +
          "nunca; una línea o un ramal nuevos tienen que estar en el alcance, y el desvío y sus acciones la siguen.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDeInspeccion,
        response: { 200: inspeccion, ...erroresDeEscritura },
      },
    },
    (request) => editarInspeccion(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: FiltroDeDesvios }>(
    DESVIOS,
    {
      config: { permiso: leerDesvios },
      schema: {
        summary: "Desvíos que el usuario puede ver (REQ-AMB-013)",
        tags: TAGS,
        querystring: filtroDeDesvios,
        response: { 200: paginaDeDesvios, ...erroresDeLectura },
      },
    },
    (request) => listarDesvios(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Params: { id: string } }>(
    `${DESVIOS}/:id`,
    {
      config: { permiso: leerDesvios },
      schema: {
        summary: "Un desvío con sus acciones correctivas",
        description: "Cerrado cuando tiene al menos una acción y todas están cerradas.",
        tags: TAGS,
        params: parametroId,
        response: { 200: desvio, ...erroresDeLectura },
      },
    },
    (request) => leerDesvio(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<{ Querystring: FiltroDeAccionesCorrectivas }>(
    ACCIONES,
    {
      config: { permiso: leerAcciones },
      schema: {
        summary: "Acciones correctivas que el usuario puede ver (REQ-AMB-013)",
        description:
          "Filtradas por el alcance del usuario en la consulta; `vencida=true` da las vencidas sin implementar.",
        tags: TAGS,
        querystring: filtroDeAccionesCorrectivas,
        response: { 200: paginaDeAccionesCorrectivas, ...erroresDeLectura },
      },
    },
    (request) => listarAccionesCorrectivas(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaAccionCorrectiva }>(
    ACCIONES,
    {
      config: { permiso: escribirAcciones },
      schema: {
        summary: "Crea una acción correctiva sobre un desvío (REQ-AMB-013)",
        description:
          "Con análisis de causa, responsable y fecha de implementación (contrato 19.6.4). El desvío tiene que ser de " +
          "la empresa del usuario y estar en su alcance.",
        tags: TAGS,
        body: nuevaAccionCorrectiva,
        response: { 201: accionCorrectiva, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creada = await crearAccionCorrectiva(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${ACCIONES}/${creada.id}`).send(creada);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${ACCIONES}/:id`,
    {
      config: { permiso: leerAcciones },
      schema: {
        summary: "Una acción correctiva con su evidencia y sus verificaciones de eficacia",
        tags: TAGS,
        params: parametroId,
        response: { 200: accionCorrectiva, ...erroresDeLectura },
      },
    },
    (request) => leerAccionCorrectiva(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeAccionCorrectiva }>(
    `${ACCIONES}/:id`,
    {
      config: { permiso: escribirAcciones },
      schema: {
        summary: "Edición de una acción correctiva abierta",
        tags: TAGS,
        params: parametroId,
        body: cambiosDeAccionCorrectiva,
        response: { 200: accionCorrectiva, ...erroresDeEscritura },
      },
    },
    (request) => editarAccionCorrectiva(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{
    Params: { id: string };
    Body: Omit<PedidoDeImplementacion, "evidencias"> & { evidencias: EvidenciaEnCuerpo[] };
  }>(
    `${ACCIONES}/:id/implementacion`,
    {
      config: { permiso: escribirAcciones },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Implementa la acción con su evidencia: pasa a «implementada» (REQ-AMB-013)",
        description: "Solo una acción abierta, y con al menos una evidencia, que queda en el almacén con su huella.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeImplementacion,
        response: { 200: accionCorrectiva, ...erroresDeEscritura },
      },
    },
    (request) =>
      implementarAccionCorrectiva(dependencias, usuarioDe(request), request.params.id, {
        ...request.body,
        evidencias: decodificar(request.body.evidencias),
      }),
  );

  app.post<{ Params: { id: string }; Body: PedidoDeVerificacion }>(
    `${ACCIONES}/:id/verificacion`,
    {
      config: { permiso: escribirAcciones },
      schema: {
        summary: "Verifica la eficacia de una acción implementada (REQ-AMB-013)",
        description:
          "Con fecha, autor (el usuario) y resultado: «eficaz» la cierra; «no_eficaz» la reabre para una nueva " +
          "implementación con su propia evidencia.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDeVerificacion,
        response: { 200: accionCorrectiva, ...erroresDeEscritura },
      },
    },
    (request) => verificarEficacia(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
