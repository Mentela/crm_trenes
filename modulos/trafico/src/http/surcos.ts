// Rutas de los surcos y del diagrama de cada día (REQ-TRA-005; T2-09). Una sola colección con su recurso. El GET por id y el
// alta llevan la `linea`, que el modo degradado usa para saber de qué línea es una escritura (ADR 0019).
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  aprobarSurco,
  crearSurco,
  type DependenciasDeTrafico,
  descartarVersion,
  exigirPermisoDePlanificar,
  exigirPermisoSobreElSurco,
  type FiltroDelDiagrama,
  type FiltroDeSurcos,
  leerDiagrama,
  leerSurco,
  listarSurcos,
  type NuevaAprobacion,
  type NuevaVersionDeSurco,
  type NuevoDescarte,
  type NuevoSurco,
  versionarSurco,
} from "../aplicacion/index.ts";
import { exigirQueCircule, exigirTiposExactos } from "../dominio/surcos.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  diagrama,
  erroresAlAprobarSurco,
  erroresAlCrearSurco,
  erroresAlDescartarSurco,
  erroresAlLeerElDiagrama,
  erroresAlListarSurcos,
  erroresAlVersionarSurco,
  filtroDelDiagrama,
  filtroDeSurcos,
  nuevaAprobacion,
  nuevaVersionDeSurco,
  nuevoDescarte,
  nuevoSurco,
  paginaDeSurcos,
  surco,
} from "./esquemasDeSurcos.ts";

const SURCOS = "/trafico/surcos";
const TAGS = ["Tráfico · surcos y diagramas"];

type PorId = { Params: { id: string } };

export function montarSurcos(app: FastifyInstance, dependencias: DependenciasDeTrafico): void {
  const leer = { permiso: { accion: "leer", recurso: "trafico.surco" } } as const;
  const escribir = { permiso: { accion: "escribir", recurso: "trafico.surco" } } as const;

  app.get<{ Querystring: FiltroDeSurcos }>(
    SURCOS,
    {
      config: leer,
      schema: {
        summary: "Surcos con su última versión, los últimos cargados primero (REQ-TRA-005)",
        description: "Un operador o un subcontratista ve solo los suyos, sin los textos escritos (contrato 7.2.10.2).",
        tags: TAGS,
        querystring: filtroDeSurcos,
        response: { 200: paginaDeSurcos, ...erroresAlListarSurcos },
      },
    },
    (request) => listarSurcos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevoSurco }>(
    SURCOS,
    {
      config: escribir,
      // Rol y alcance antes que el esquema del cuerpo: quien no puede planificar no se entera de qué datos se aceptan.
      preValidation: async (request) => {
        exigirPermisoDePlanificar(dependencias, usuarioDe(request), request.body);
        exigirTiposExactos(request.body);
        exigirQueCircule(request.body);
      },
      schema: {
        summary: "Alta del surco de un tren, con su recorrido y su horario (REQ-TRA-005)",
        description:
          "Solo la concesionaria. Se compara con la velocidad de cada tramo, con sus precauciones, desde el primer día que " +
          "circula y en cada cambio que la red ya tiene cargado para después: si no la respeta, 422 con el tramo que lo " +
          "impide y desde qué día. El de pasajeros no rige hasta que se registra su acto de aprobación. Un tren cargado con " +
          "otro tipo se corrige dándolo de alta de nuevo, cuando el anterior ya no circula o no llegó a regir; si era de " +
          "pasajeros, con el motivo escrito.",
        tags: TAGS,
        body: nuevoSurco,
        response: { 201: surco, ...erroresAlCrearSurco },
      },
    },
    async (request, reply) => {
      const creado = await crearSurco(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${SURCOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Querystring: FiltroDelDiagrama }>(
    `${SURCOS}/diagrama`,
    {
      config: leer,
      schema: {
        summary: "El diagrama de un día: los trenes que circulan, con la versión que rige (REQ-TRA-005)",
        description:
          "También de un día pasado. Un horario de pasajeros sin su acto de aprobación no está. Un operador o un subcontratista ve solo los " +
          "suyos (contrato 7.2.10.2).",
        tags: TAGS,
        querystring: filtroDelDiagrama,
        response: { 200: diagrama, ...erroresAlLeerElDiagrama },
      },
    },
    (request) => leerDiagrama(dependencias, usuarioDe(request), request.query),
  );

  app.get<PorId>(
    `${SURCOS}/:id`,
    {
      config: leer,
      schema: {
        summary: "Un surco con todas sus versiones, los días en que rige cada una y el historial de su tren",
        description:
          "Quien está limitado a unos ramales ve solo las versiones que no salen de ellos. Si se corrigió el tipo del tren, dice " +
          "qué surco reemplaza y cuál lo reemplazó.",
        tags: TAGS,
        params: parametroId,
        response: { 200: surco, ...erroresDeLectura },
      },
    },
    (request) => leerSurco(dependencias, usuarioDe(request), request.params.id),
  );

  const sobreElSurco = async (request: Parameters<typeof usuarioDe>[0]) => {
    await exigirPermisoSobreElSurco(dependencias, usuarioDe(request), (request.params as PorId["Params"]).id);
    exigirTiposExactos(request.body);
  };

  app.post<PorId & { Body: NuevaVersionDeSurco }>(
    `${SURCOS}/:id/versiones`,
    {
      config: escribir,
      preValidation: sobreElSurco,
      schema: {
        summary: "Cambia un surco con una versión nueva, desde un día que no empezó (REQ-TRA-005)",
        description:
          "Lleva el horario entero, o `circula: false` para que el tren deje de circular. No toca las anteriores: rige la " +
          "de mayor número entre las que valen y ya empezaron.",
        tags: TAGS,
        params: parametroId,
        body: nuevaVersionDeSurco,
        response: { 201: surco, ...erroresAlVersionarSurco },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await versionarSurco(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.post<PorId & { Body: NuevaAprobacion }>(
    `${SURCOS}/:id/aprobacion`,
    {
      config: escribir,
      preValidation: sobreElSurco,
      schema: {
        summary: "Registra el acto que aprueba un horario de pasajeros; desde ahí vale (REQ-TRA-005)",
        description:
          "Sobre la última versión y antes de que empiece su vigencia. Se vuelve a comparar con la velocidad de la vía.",
        tags: TAGS,
        params: parametroId,
        body: nuevaAprobacion,
        response: { 201: surco, ...erroresAlAprobarSurco },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await aprobarSurco(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.post<PorId & { Body: NuevoDescarte }>(
    `${SURCOS}/:id/descarte`,
    {
      config: escribir,
      preValidation: sobreElSurco,
      schema: {
        summary: "Descarta la última versión de pasajeros sin su acto, rechazada o cargada por error (REQ-TRA-005)",
        description:
          "Queda en la historia y no rige nunca. El motivo `sin-acto-a-tiempo` vale cuando ya empezó su vigencia. La anterior que siga en trámite vuelve a ser la que se puede aprobar.",
        tags: TAGS,
        params: parametroId,
        body: nuevoDescarte,
        response: { 201: surco, ...erroresAlDescartarSurco },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await descartarVersion(dependencias, usuarioDe(request), request.params.id, request.body)),
  );
}
