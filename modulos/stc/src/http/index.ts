// Rutas HTTP del módulo STC. `apps/api` monta el plugin una sola vez (T1-84), con sus dependencias armadas en el punto
// de composición (`crearPluginDeStc({ db, concesion })`), y las tareas siguientes solo suman rutas acá. Toda ruta
// declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance sobre el
// recurso (empresa y línea; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type CambiosDeRenovacion,
  type CambiosDeSistema,
  type DependenciasDeStc,
  editarRenovacion,
  editarSistema,
  type FiltroDeAvisos,
  type FiltroDeSistemas,
  leerSistema,
  listarAvisos,
  listarSistemas,
  type NuevaRenovacion,
  type NuevoSistema,
  registrarRenovacion,
  registrarSistema,
} from "../aplicacion/index.ts";
import {
  cambiosDeRenovacion,
  cambiosDeSistema,
  erroresDeAvisos,
  erroresDeEscritura,
  erroresDeLectura,
  filtroDeAvisos,
  filtroDeSistemas,
  nuevaRenovacion,
  nuevoSistema,
  paginaDeAvisos,
  paginaDeSistemas,
  parametroId,
  parametrosDeRenovacion,
  renovacion,
  sistema,
} from "./esquemas.ts";

export type { DependenciasDeStc } from "../aplicacion/index.ts";

const SISTEMAS = "/stc/sistemas-conectados";
const TAGS = ["STC · sistema conectado"];

export function crearPluginDeStc(dependencias: DependenciasDeStc): FastifyPluginAsync {
  return async function stc(app) {
    const leer = { accion: "leer", recurso: "stc.sistema-conectado" } as const;
    const escribir = { accion: "escribir", recurso: "stc.sistema-conectado" } as const;

    app.get<{ Querystring: FiltroDeSistemas }>(
      SISTEMAS,
      {
        config: { permiso: leer },
        schema: {
          summary: "Sistemas conectados de las líneas que el usuario puede ver (REQ-STC-002)",
          tags: TAGS,
          querystring: filtroDeSistemas,
          response: { 200: paginaDeSistemas, ...erroresDeLectura },
        },
      },
      (request) => listarSistemas(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevoSistema }>(
      SISTEMAS,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Alta del sistema conectado de una línea con su licencia o contrato (REQ-STC-002)",
          description:
            "La empresa es la del usuario autenticado y la línea tiene que estar en su alcance. Un STC de BCyL o un " +
            "sistema alternativo lleva su licencia o contrato con su vigencia (contrato 7.7.2); el simulador, ninguno.",
          tags: TAGS,
          body: nuevoSistema,
          response: { 201: sistema, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarSistema(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${SISTEMAS}/${creado.id}`).send(creado);
      },
    );

    // Bajo la configuración, y no en `/stc/avisos`: las rutas de operación de `/stc` responden 503 en la línea que no
    // puede operar (ADR 0019), que es la que tiene avisos.
    app.get<{ Querystring: FiltroDeAvisos }>(
      `${SISTEMAS}/avisos`,
      {
        config: { permiso: leer },
        schema: {
          summary:
            "Avisos del sistema conectado de las líneas de la empresa, los que siguen sin resolver primero (REQ-STC-002)",
          description:
            "La licencia o el contrato que vence en 90 o 30 días, el vencido (uno por día hábil) y la línea que llega a " +
            "la toma de posesión con el simulador, sin sistema o sin una licencia vigente. Solo el concesionario, y solo los de su empresa.",
          tags: TAGS,
          querystring: filtroDeAvisos,
          response: { 200: paginaDeAvisos, ...erroresDeAvisos },
        },
      },
      (request) => listarAvisos(dependencias, usuarioDe(request), request.query),
    );

    app.get<{ Params: { id: string } }>(
      `${SISTEMAS}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "El sistema conectado de una línea",
          tags: TAGS,
          params: parametroId,
          response: { 200: sistema, ...erroresDeLectura },
        },
      },
      (request) => leerSistema(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeSistema }>(
      `${SISTEMAS}/:id`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Cambio del sistema conectado de una línea (queda auditado)",
          description: "La empresa no cambia nunca; una línea nueva tiene que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeSistema,
          response: { 200: sistema, ...erroresDeEscritura },
        },
      },
      (request) => editarSistema(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.post<{ Params: { id: string }; Body: NuevaRenovacion }>(
      `${SISTEMAS}/:id/renovaciones`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Carga la renovación de la licencia o el contrato del sistema, con su vigencia (REQ-STC-002)",
          description:
            "Se carga por adelantado sin tocar el instrumento vigente: el arranque y los avisos toman, a cada fecha, " +
            "el que rige. El simulador no lleva licencia ni contrato. Solo el concesionario.",
          tags: TAGS,
          params: parametroId,
          body: nuevaRenovacion,
          response: { 201: renovacion, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarRenovacion(dependencias, usuarioDe(request), request.params.id, request.body);
        return reply
          .status(201)
          .header("location", `${SISTEMAS}/${request.params.id}/renovaciones/${creada.id}`)
          .send(creada);
      },
    );

    app.patch<{ Params: { id: string; renovacionId: string }; Body: CambiosDeRenovacion }>(
      `${SISTEMAS}/:id/renovaciones/:renovacionId`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Corrige una renovación del instrumento del sistema (queda auditado)",
          tags: TAGS,
          params: parametrosDeRenovacion,
          body: cambiosDeRenovacion,
          response: { 200: renovacion, ...erroresDeEscritura },
        },
      },
      (request) =>
        editarRenovacion(
          dependencias,
          usuarioDe(request),
          request.params.id,
          request.params.renovacionId,
          request.body,
        ),
    );
  };
}
