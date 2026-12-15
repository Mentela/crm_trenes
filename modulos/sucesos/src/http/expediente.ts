// Rutas del expediente del suceso (T1-24; REQ-SUC-008 y REQ-SUC-011): documentos, versiones, firmas y presentación.
// Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso
// carga el suceso del que cuelga (por su id, o el del documento o la firma) y aplica el alcance (contrato 7.2.10.2).
// Los documentos reservados (/03 y denuncia; Ley 25.326) salen sin contenido, huella ni motivo.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  abrirExpediente,
  type CambiosDelExpediente,
  corregirDocumento,
  type DatosDelExpediente,
  type DependenciasDeSucesos,
  editarExpediente,
  type FiltroDeExpedientes,
  firmarDocumento,
  leerDocumento,
  leerExpediente,
  leerFirma,
  listarExpedientes,
  presentarExpediente,
  registrarDocumento,
} from "../aplicacion/index.ts";
import type { Firmante, TipoDeDocumento } from "../dominio/expediente.ts";
import { parametroId } from "./esquemas.ts";
import {
  cambiosDelExpediente,
  documento,
  documentoConVersiones,
  erroresDeEscrituraDelExpediente,
  erroresDeLecturaDelExpediente,
  expediente,
  filtroDeExpedientes,
  firmaRegistrada,
  nuevaFirma,
  nuevaVersionDeDocumento,
  nuevoDocumento,
  nuevoExpediente,
  paginaDeExpedientes,
  parametroDeDocumento,
  parametroDeFirma,
  pedidoDePresentacion,
} from "./esquemasDelExpediente.ts";

const SUCESOS = "/sucesos";
const DOCUMENTOS = "/sucesos/documentos";
const TAGS = ["Sucesos · expediente"];

type ConId = { Params: { id: string } };
type Contenido = Record<string, string>;

export function rutasDelExpediente(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.expediente" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.expediente" } as const;

  app.get<{ Querystring: FiltroDeExpedientes }>(
    `${SUCESOS}/expedientes`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Expedientes que el usuario puede ver, con su vencimiento y su presentación",
        tags: TAGS,
        querystring: filtroDeExpedientes,
        response: { 200: paginaDeExpedientes, ...erroresDeLecturaDelExpediente },
      },
    },
    (request) => listarExpedientes(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${SUCESOS}/:id/expediente`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El expediente del suceso: reloj, documentos exigidos, faltantes y documentos cargados",
        description:
          "La descarga del expediente. Los documentos reservados (informe /03 y denuncia) figuran como existentes y " +
          "cuentan para la completitud, sin su contenido.",
        tags: TAGS,
        params: parametroId,
        response: { 200: expediente, ...erroresDeLecturaDelExpediente },
      },
    },
    (request) => leerExpediente(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: DatosDelExpediente }>(
    `${SUCESOS}/:id/expediente`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Abre el expediente del suceso (uno por suceso)",
        description:
          "Con los datos que deciden qué documentos exige: operador (acta conjunta), daños (planilla /04) y paso a " +
          "nivel. Publica `sucesos.expediente-abierto`.",
        tags: TAGS,
        params: parametroId,
        body: nuevoExpediente,
        response: { 201: expediente, ...erroresDeEscrituraDelExpediente },
      },
    },
    async (request, reply) => {
      const abierto = await abrirExpediente(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${SUCESOS}/${request.params.id}/expediente`).send(abierto);
    },
  );

  app.patch<ConId & { Body: CambiosDelExpediente }>(
    `${SUCESOS}/:id/expediente`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Cambia los datos del expediente mientras no se presentó",
        description: "Publica `sucesos.expediente-actualizado` con los campos que cambiaron.",
        tags: TAGS,
        params: parametroId,
        body: cambiosDelExpediente,
        response: { 200: expediente, ...erroresDeEscrituraDelExpediente },
      },
    },
    (request) => editarExpediente(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: { version: number } }>(
    `${SUCESOS}/:id/expediente/presentar`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Presenta el expediente a Seguridad Operacional (REQ-SUC-008 y REQ-SUC-011)",
        description:
          "Solo completo: con los documentos y las firmas que pide el tipo de suceso y, con operador, el acta " +
          "conjunta firmada por las dos empresas (422 con todos los faltantes). Una sola vez. Cumple el reloj de 5 " +
          "días hábiles y publica `sucesos.expediente-presentado`.",
        tags: TAGS,
        params: parametroId,
        body: pedidoDePresentacion,
        response: { 200: expediente, ...erroresDeEscrituraDelExpediente },
      },
    },
    (request) => presentarExpediente(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: { tipo: TipoDeDocumento; contenido: Contenido } }>(
    `${SUCESOS}/:id/expediente/documentos`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Agrega un documento al expediente, con su versión 1",
        description:
          "El informe /03 y la denuncia quedan marcados `reservado`: la respuesta, los eventos y la auditoría no " +
          "llevan su contenido. Publica `sucesos.documento-registrado`.",
        tags: TAGS,
        params: parametroId,
        body: nuevoDocumento,
        response: { 201: documento, ...erroresDeEscrituraDelExpediente },
      },
    },
    async (request, reply) => {
      const creado = await registrarDocumento(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${DOCUMENTOS}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${DOCUMENTOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un documento del expediente con todas sus versiones y firmas",
        tags: TAGS,
        params: parametroDeDocumento,
        response: { 200: documentoConVersiones, ...erroresDeLecturaDelExpediente },
      },
    },
    (request) => leerDocumento(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: { contenido: Contenido; motivo: string } }>(
    `${DOCUMENTOS}/:id/versiones`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Corrige un documento: agrega la versión siguiente con su motivo",
        description:
          "La versión anterior queda con sus firmas; la nueva se firma de nuevo. Publica `sucesos.documento-corregido`.",
        tags: TAGS,
        params: parametroDeDocumento,
        body: nuevaVersionDeDocumento,
        response: { 201: documento, ...erroresDeEscrituraDelExpediente },
      },
    },
    async (request, reply) => {
      const corregido = await corregirDocumento(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${DOCUMENTOS}/${corregido.id}`).send(corregido);
    },
  );

  app.post<ConId & { Body: { firmante: Firmante; version: number } }>(
    `${DOCUMENTOS}/:id/firmas`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Firma la versión vigente de un documento por el cargo que su formulario pide",
        description:
          "`version` es la que se leyó: si ya no es la vigente, 409. Una firma por cargo y versión. Firma quien " +
          "ocupa el cargo en la línea y el ramal del suceso (claim `cargos` del token; ADR 0013): si no, 403. " +
          "Guarda el cargo como lo ocupaba (`cargoOcupado`) y publica `sucesos.documento-firmado`.",
        tags: TAGS,
        params: parametroDeDocumento,
        body: nuevaFirma,
        response: { 201: firmaRegistrada, ...erroresDeEscrituraDelExpediente },
      },
    },
    async (request, reply) => {
      const firma = await firmarDocumento(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${SUCESOS}/firmas/${firma.id}`).send(firma);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/firmas/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una firma de un documento del expediente",
        tags: TAGS,
        params: parametroDeFirma,
        response: { 200: firmaRegistrada, ...erroresDeLecturaDelExpediente },
      },
    },
    (request) => leerFirma(dependencias, usuarioDe(request), request.params.id),
  );
}
