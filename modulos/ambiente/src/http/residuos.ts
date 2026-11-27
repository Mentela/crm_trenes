// Rutas de los retiros de residuos (REQ-AMB-011) y de la gestión social: reuniones, convenios y permisos de paso, y
// reclamos de la comunidad (REQ-AMB-012). Las monta `crearPluginDeAmbiente`. Cada ruta declara `config.permiso` (solo
// mira el rol, ADR 0004) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  type CambiosDeReclamo,
  type CambiosDeRegistroSocial,
  type CambiosDeRetiro,
  catalogoDeResiduos,
  cerrarRetiro,
  type DependenciasDeLineaDeBase,
  editarReclamo,
  editarRegistroSocial,
  editarRetiro,
  type FiltroDeReclamos,
  type FiltroDeRegistrosSociales,
  type FiltroDeRetiros,
  type FiltroDeTotales,
  leerReclamo,
  leerRegistroSocial,
  leerRetiro,
  listarReclamos,
  listarRegistrosSociales,
  listarRetiros,
  type NuevoReclamo,
  type NuevoRegistroSocial,
  type NuevoRetiro,
  type RespuestaAReclamo,
  recibirReclamo,
  registrarRegistroSocial,
  registrarRetiro,
  responderReclamo,
  totalesDeResiduos,
} from "../aplicacion/index.ts";
import type { ClaseDeDocumentoSocial } from "../dominio/gestionSocial.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  cambiosDeReclamo,
  cambiosDeRegistroSocial,
  cambiosDeRetiro,
  cierreDeRetiro,
  erroresDeEscrituraSocial as erroresDeEscritura,
  catalogoDeResiduos as esquemaDelCatalogo,
  totalesDeResiduos as esquemaDeTotales,
  filtroDeReclamos,
  filtroDeRegistrosSociales,
  filtroDeRetiros,
  filtroDeTotales,
  nuevoReclamo,
  nuevoRegistroSocial,
  nuevoRetiro,
  paginaDeReclamos,
  paginaDeRegistrosSociales,
  paginaDeRetiros,
  reclamo,
  registroSocial,
  respuestaAReclamo,
  retiro,
} from "./esquemasDeResiduos.ts";

/** Un documento en base64 (un tercio más que los bytes); el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 64 * 1024 * 1024;

const RESIDUOS = "/ambiente/residuos";
const RETIROS = `${RESIDUOS}/retiros`;
const REGISTROS = "/ambiente/gestion-social/registros";
const RECLAMOS = "/ambiente/gestion-social/reclamos";
const TAGS_RESIDUOS = ["Ambiente · residuos"];
const TAGS_SOCIAL = ["Ambiente · gestión social"];

type DocumentoEnCuerpo = { tipo: string; contenido: string };

const decodificar = (documento: DocumentoEnCuerpo) => ({
  tipo: documento.tipo,
  contenido: new Uint8Array(Buffer.from(documento.contenido, "base64")),
});

export function registrarRutasDeResiduosYGestionSocial(
  app: FastifyInstance,
  dependencias: DependenciasDeLineaDeBase,
): void {
  const leerRetiros = { accion: "leer", recurso: "ambiente.retiro-residuo" } as const;
  const escribirRetiros = { accion: "escribir", recurso: "ambiente.retiro-residuo" } as const;
  const leerRegistros = { accion: "leer", recurso: "ambiente.registro-social" } as const;
  const escribirRegistros = { accion: "escribir", recurso: "ambiente.registro-social" } as const;
  const leerReclamos = { accion: "leer", recurso: "ambiente.reclamo" } as const;
  const escribirReclamos = { accion: "escribir", recurso: "ambiente.reclamo" } as const;

  app.get(
    `${RESIDUOS}/tipos`,
    {
      config: { permiso: leerRetiros },
      schema: {
        summary: "Catálogo de tipos de residuo con su marca de peligroso (REQ-AMB-011)",
        tags: TAGS_RESIDUOS,
        response: { 200: esquemaDelCatalogo, ...erroresDeLectura },
      },
    },
    () => catalogoDeResiduos(dependencias),
  );

  app.get<{ Querystring: FiltroDeTotales }>(
    `${RESIDUOS}/totales`,
    {
      config: { permiso: leerRetiros },
      schema: {
        summary: "Totales de lo retirado por tipo, origen y período, siempre por unidad (REQ-AMB-011)",
        description:
          "Origen: línea, ramal y obra. Período: el mes o el año del retiro. Solo los retiros que el usuario puede " +
          "ver. `por` elige las dimensiones (todas si no se pasa).",
        tags: TAGS_RESIDUOS,
        querystring: filtroDeTotales,
        response: { 200: esquemaDeTotales, ...erroresDeLectura },
      },
    },
    (request) => totalesDeResiduos(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeRetiros }>(
    RETIROS,
    {
      config: { permiso: leerRetiros },
      schema: {
        summary: "Retiros de residuos que el usuario puede ver (REQ-AMB-011)",
        tags: TAGS_RESIDUOS,
        querystring: filtroDeRetiros,
        response: { 200: paginaDeRetiros, ...erroresDeLectura },
      },
    },
    (request) => listarRetiros(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoRetiro }>(
    RETIROS,
    {
      config: { permiso: escribirRetiros },
      schema: {
        summary: "Alta de un retiro de residuos con su origen, transportista y destino (REQ-AMB-011)",
        description:
          "La empresa es la del usuario autenticado; la línea y el ramal tienen que estar en su alcance. El tipo sale " +
          "del catálogo, que trae la marca de peligroso. Entra abierto.",
        tags: TAGS_RESIDUOS,
        body: nuevoRetiro,
        response: { 201: retiro, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarRetiro(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${RETIROS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${RETIROS}/:id`,
    {
      config: { permiso: leerRetiros },
      schema: {
        summary: "Un retiro de residuos con su disposición final y certificado",
        tags: TAGS_RESIDUOS,
        params: parametroId,
        response: { 200: retiro, ...erroresDeLectura },
      },
    },
    (request) => leerRetiro(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeRetiro }>(
    `${RETIROS}/:id`,
    {
      config: { permiso: escribirRetiros },
      schema: {
        summary: "Edición de un retiro abierto",
        description:
          "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance. Cerrado, 409.",
        tags: TAGS_RESIDUOS,
        params: parametroId,
        body: cambiosDeRetiro,
        response: { 200: retiro, ...erroresDeEscritura },
      },
    },
    (request) => editarRetiro(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{
    Params: { id: string };
    Body: { version: number; dispuestoEl: string; certificado?: DocumentoEnCuerpo | null };
  }>(
    `${RETIROS}/:id/cierre`,
    {
      config: { permiso: escribirRetiros },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Cierre del retiro con su disposición final (REQ-AMB-011)",
        description:
          "Un residuo peligroso no se cierra sin el certificado de disposición final, que queda con su huella. El " +
          "cierre es definitivo.",
        tags: TAGS_RESIDUOS,
        params: parametroId,
        body: cierreDeRetiro,
        response: { 200: retiro, ...erroresDeEscritura },
      },
    },
    (request) => {
      const { certificado, ...resto } = request.body;
      return cerrarRetiro(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        certificado: certificado ? decodificar(certificado) : null,
      });
    },
  );

  app.get<{ Querystring: FiltroDeRegistrosSociales }>(
    REGISTROS,
    {
      config: { permiso: leerRegistros },
      schema: {
        summary: "Reuniones, convenios y permisos de paso que el usuario puede ver (REQ-AMB-012)",
        tags: TAGS_SOCIAL,
        querystring: filtroDeRegistrosSociales,
        response: { 200: paginaDeRegistrosSociales, ...erroresDeLectura },
      },
    },
    (request) => listarRegistrosSociales(dependencias, usuarioDe(request), request.query),
  );

  app.post<{
    Body: Omit<NuevoRegistroSocial, "documento"> & { documento: DocumentoEnCuerpo & { clase: ClaseDeDocumentoSocial } };
  }>(
    REGISTROS,
    {
      config: { permiso: escribirRegistros },
      bodyLimit: LIMITE_DEL_CUERPO,
      schema: {
        summary: "Alta de una reunión, un convenio o un permiso de paso con su documento (REQ-AMB-012)",
        description:
          "La empresa es la del usuario autenticado. Un convenio o un permiso de paso con vencimiento avisa " +
          "`avisoDiasAntes` días antes (tarea `ambiente.vencimiento-de-documentos`).",
        tags: TAGS_SOCIAL,
        body: nuevoRegistroSocial,
        response: { 201: registroSocial, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const { documento, ...resto } = request.body;
      const creado = await registrarRegistroSocial(dependencias, usuarioDe(request), {
        ...resto,
        documento: { ...decodificar(documento), clase: documento.clase },
      });
      return reply.status(201).header("location", `${REGISTROS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${REGISTROS}/:id`,
    {
      config: { permiso: leerRegistros },
      schema: {
        summary: "Una reunión, un convenio o un permiso de paso con su documento y vigencia",
        tags: TAGS_SOCIAL,
        params: parametroId,
        response: { 200: registroSocial, ...erroresDeLectura },
      },
    },
    (request) => leerRegistroSocial(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeRegistroSocial }>(
    `${REGISTROS}/:id`,
    {
      config: { permiso: escribirRegistros },
      schema: {
        summary: "Edición de una reunión, un convenio o un permiso de paso (no su clase ni su documento)",
        description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
        tags: TAGS_SOCIAL,
        params: parametroId,
        body: cambiosDeRegistroSocial,
        response: { 200: registroSocial, ...erroresDeEscritura },
      },
    },
    (request) => editarRegistroSocial(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: FiltroDeReclamos }>(
    RECLAMOS,
    {
      config: { permiso: leerReclamos },
      schema: {
        summary: "Reclamos de la comunidad que el usuario puede ver (REQ-AMB-012)",
        tags: TAGS_SOCIAL,
        querystring: filtroDeReclamos,
        response: { 200: paginaDeReclamos, ...erroresDeLectura },
      },
    },
    (request) => listarReclamos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoReclamo }>(
    RECLAMOS,
    {
      config: { permiso: escribirReclamos },
      schema: {
        summary: "Recepción de un reclamo de la comunidad (REQ-AMB-012)",
        description:
          "La empresa es la del usuario autenticado. El plazo de respuesta es el configurado al recibirlo; sin " +
          "respuesta pasado el plazo, la tarea `ambiente.vencimiento-de-documentos` deja la alerta.",
        tags: TAGS_SOCIAL,
        body: nuevoReclamo,
        response: { 201: reclamo, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await recibirReclamo(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${RECLAMOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${RECLAMOS}/:id`,
    {
      config: { permiso: leerReclamos },
      schema: {
        summary: "Un reclamo de la comunidad con su estado, plazo y respuesta",
        tags: TAGS_SOCIAL,
        params: parametroId,
        response: { 200: reclamo, ...erroresDeLectura },
      },
    },
    (request) => leerReclamo(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<{ Params: { id: string }; Body: CambiosDeReclamo }>(
    `${RECLAMOS}/:id`,
    {
      config: { permiso: escribirReclamos },
      schema: {
        summary: "Edición de un reclamo y de su estado a mano",
        description:
          "La recepción y el plazo no cambian; lo cerrado tampoco. La empresa no cambia nunca; una línea o un ramal " +
          "nuevos tienen que estar en el alcance.",
        tags: TAGS_SOCIAL,
        params: parametroId,
        body: cambiosDeReclamo,
        response: { 200: reclamo, ...erroresDeEscritura },
      },
    },
    (request) => editarReclamo(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: RespuestaAReclamo }>(
    `${RECLAMOS}/:id/respuesta`,
    {
      config: { permiso: escribirReclamos },
      schema: {
        summary: "Respuesta fechada a un reclamo: pasa a «respondido» (REQ-AMB-012)",
        tags: TAGS_SOCIAL,
        params: parametroId,
        body: respuestaAReclamo,
        response: { 200: reclamo, ...erroresDeEscritura },
      },
    },
    (request) => responderReclamo(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
