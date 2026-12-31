// Rutas HTTP de boletines. `apps/api` monta el plugin una sola vez (T2-83) y las tareas siguientes solo suman rutas acá. Toda
// ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance, la
// separación de funciones y la designación, y es la única que escribe.
//
// Ninguna da vía libre ni autoriza un tren (técnico 9.2.1; RO art. 14).
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  cambiarVigenciaDeDesignacion,
  crearDesignacion,
  type DependenciasDeBoletines,
  emitirNovedad,
  exigirPermisoDeDesignar,
  exigirPermisoDeEmision,
  type FiltroDeBoletines,
  type FiltroDeDesignaciones,
  leerBoletin,
  leerDesignacion,
  listarBoletines,
  listarDesignaciones,
  type NuevaDesignacion,
  revocarDesignacion,
} from "../aplicacion/index.ts";
import type { CambioDeVigencia } from "../dominio/designaciones.ts";
import type { NuevaNovedad } from "../dominio/novedades.ts";
import {
  boletin,
  cambioDeVigencia,
  designacion,
  erroresAlDesignar,
  erroresAlEmitir,
  erroresDeLectura,
  filtroDeBoletines,
  filtroDeDesignaciones,
  nuevaDesignacion,
  nuevaNovedad,
  paginaDeBoletines,
  paginaDeDesignaciones,
  parametroId,
  revocacion,
  validarSinConvertirTipos,
} from "./esquemas.ts";

export type { DependenciasDeBoletines } from "../aplicacion/index.ts";

const NOVEDADES = "/boletines/novedades";
const DESIGNACIONES = "/boletines/designaciones";

type PorId = { Params: { id: string } };
const permiso = (accion: "leer" | "escribir", recurso: string) => ({ permiso: { accion, recurso } });

export function crearPluginDeBoletines(deps: DependenciasDeBoletines): FastifyPluginAsync {
  return async function boletines(app) {
    const deNovedades = ["Boletines · novedades, alertas e incidentes"];
    const deDesignaciones = ["Boletines · designaciones"];

    app.get<{ Querystring: FiltroDeBoletines }>(
      NOVEDADES,
      {
        config: permiso("leer", "boletines.novedad"),
        schema: {
          summary: "Boletines que el usuario puede ver, el último emitido primero (REQ-BOL-001)",
          tags: deNovedades,
          querystring: filtroDeBoletines,
          response: { 200: paginaDeBoletines, ...erroresDeLectura },
        },
      },
      (request) => listarBoletines(deps, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaNovedad }>(
      NOVEDADES,
      {
        config: permiso("escribir", "boletines.novedad"),
        // Rol y alcance antes que el esquema: quien no puede emitir recibe 403 o 404, nunca un 400 o un 422.
        preValidation: async (request) => exigirPermisoDeEmision(deps, usuarioDe(request), request.body),
        validatorCompiler: validarSinConvertirTipos,
        schema: {
          summary: "Emite una novedad o una alerta, con el número que sigue en la línea (REQ-BOL-001)",
          description:
            "Solo una persona de la concesionaria designada como Operador de Control en la línea. No se edita ni se " +
            "borra. No es un boletín de vía: no da vía libre ni autoriza un tren.",
          tags: deNovedades,
          body: nuevaNovedad,
          response: { 201: boletin, ...erroresAlEmitir },
        },
      },
      async (request, reply) => {
        const emitido = await emitirNovedad(deps, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${NOVEDADES}/${emitido.id}`).send(emitido);
      },
    );

    app.get<PorId>(
      `${NOVEDADES}/:id`,
      {
        config: permiso("leer", "boletines.novedad"),
        schema: {
          summary: "Un boletín",
          tags: deNovedades,
          params: parametroId,
          response: { 200: boletin, ...erroresDeLectura },
        },
      },
      (request) => leerBoletin(deps, usuarioDe(request), request.params.id),
    );

    app.get<{ Querystring: FiltroDeDesignaciones }>(
      DESIGNACIONES,
      {
        config: permiso("leer", "boletines.designacion"),
        schema: {
          summary: "Designaciones de las líneas del usuario, también las vencidas y las revocadas (ADR 0012)",
          tags: deDesignaciones,
          querystring: filtroDeDesignaciones,
          response: { 200: paginaDeDesignaciones, ...erroresDeLectura },
        },
      },
      (request) => listarDesignaciones(deps, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaDesignacion }>(
      DESIGNACIONES,
      {
        config: permiso("escribir", "boletines.designacion"),
        preValidation: async (request) => exigirPermisoDeDesignar(deps, usuarioDe(request), request.body),
        validatorCompiler: validarSinConvertirTipos,
        schema: {
          summary: "Designa a una persona para una función en una línea (ADR 0012)",
          description: "Solo la concesionaria, y nunca a uno mismo.",
          tags: deDesignaciones,
          body: nuevaDesignacion,
          response: { 201: designacion, ...erroresAlDesignar },
        },
      },
      async (request, reply) => {
        const creada = await crearDesignacion(deps, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${DESIGNACIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<PorId>(
      `${DESIGNACIONES}/:id`,
      {
        config: permiso("leer", "boletines.designacion"),
        schema: {
          summary: "Una designación",
          tags: deDesignaciones,
          params: parametroId,
          response: { 200: designacion, ...erroresDeLectura },
        },
      },
      (request) => leerDesignacion(deps, usuarioDe(request), request.params.id),
    );

    app.patch<PorId & { Body: CambioDeVigencia & { version: number } }>(
      `${DESIGNACIONES}/:id`,
      {
        config: permiso("escribir", "boletines.designacion"),
        preValidation: async (request) => exigirPermisoDeDesignar(deps, usuarioDe(request)),
        validatorCompiler: validarSinConvertirTipos,
        schema: {
          summary: "Cambia la vigencia de una designación ajena (ADR 0012)",
          description: "Los días que ya corrieron no se reescriben. Para cortarla en el momento, se revoca.",
          tags: deDesignaciones,
          params: parametroId,
          body: cambioDeVigencia,
          response: { 200: designacion, ...erroresAlDesignar },
        },
      },
      (request) => cambiarVigenciaDeDesignacion(deps, usuarioDe(request), request.params.id, request.body),
    );

    app.post<PorId & { Body: { version: number } }>(
      `${DESIGNACIONES}/:id/revocacion`,
      {
        config: permiso("escribir", "boletines.designacion"),
        preValidation: async (request) => exigirPermisoDeDesignar(deps, usuarioDe(request)),
        validatorCompiler: validarSinConvertirTipos,
        schema: {
          summary: "Revoca una designación ajena: desde ese momento no vale (ADR 0012)",
          tags: deDesignaciones,
          params: parametroId,
          body: revocacion,
          response: { 200: designacion, ...erroresAlDesignar },
        },
      },
      (request) => revocarDesignacion(deps, usuarioDe(request), request.params.id, request.body),
    );
  };
}
