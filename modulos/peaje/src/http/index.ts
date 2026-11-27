// Rutas HTTP del módulo de peaje. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto de
// composición (`crearPluginDePeaje({ db })`), y las tareas siguientes solo suman rutas acá. Toda ruta declara
// `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso
// (empresa, línea y ramal; contrato 7.2.10.2) y la separación de funciones, y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type ConsultaDeVigente,
  type DatosDeValor,
  type DependenciasDePeaje,
  type FiltroDeValores,
  leerValorDePeajeMaximo,
  listarValoresDePeajeMaximo,
  peajeMaximoVigente,
  registrarValorDePeajeMaximo,
  unidadDePenalizacion,
} from "../aplicacion/index.ts";
import {
  consultaDeUp,
  consultaDeVigente,
  erroresDeEscritura,
  erroresDeLectura,
  unidadDePenalizacion as esquemaDeUp,
  filtroDeValores,
  nuevoValor,
  paginaDeValores,
  parametroId,
  valor,
  vigente,
} from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps: por ahora, solo la base. */
export type DependenciasDelModuloDePeaje = DependenciasDePeaje;

const VALORES = "/peaje/peaje-maximo";
const TAGS = ["Peaje · peaje máximo"];

export function crearPluginDePeaje(dependencias: DependenciasDelModuloDePeaje): FastifyPluginAsync {
  return async function peaje(app) {
    const leer = { accion: "leer", recurso: "peaje.peaje-maximo" } as const;
    const escribir = { accion: "escribir", recurso: "peaje.peaje-maximo" } as const;

    app.get<{ Querystring: FiltroDeValores }>(
      VALORES,
      {
        config: { permiso: leer },
        schema: {
          summary: "Historial del peaje máximo que el usuario puede ver, en orden de vigencia (REQ-PEA-001)",
          tags: TAGS,
          querystring: filtroDeValores,
          response: { 200: paginaDeValores, ...erroresDeLectura },
        },
      },
      (request) => listarValoresDePeajeMaximo(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDeValor }>(
      VALORES,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Registra un valor del peaje máximo de una línea o de un tramo (REQ-PEA-001)",
          description:
            "El inicial, con el acto de adjudicación y dentro del piso y el tope del art. 7 del PBCP de la línea; " +
            "cada uno de los siguientes es un registro nuevo con su causa, su acto y su vigencia. Solo el " +
            "concesionario de la línea (separación de funciones). Un valor registrado no se edita ni se borra.",
          tags: TAGS,
          body: nuevoValor,
          response: { 201: valor, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarValorDePeajeMaximo(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${VALORES}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Querystring: ConsultaDeVigente }>(
      `${VALORES}/vigente`,
      {
        config: { permiso: leer },
        schema: {
          summary: "El único peaje máximo vigente para una línea, una fecha y, opcionalmente, un punto de un tramo",
          description: "Con `ramal` y `km`, rige el incremento de ese tramo si lo hay; si no, el de la línea.",
          tags: TAGS,
          querystring: consultaDeVigente,
          response: { 200: vigente, ...erroresDeLectura },
        },
      },
      (request) => peajeMaximoVigente(dependencias, usuarioDe(request), request.query),
    );

    app.get<{ Params: { id: string } }>(
      `${VALORES}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Un valor del peaje máximo",
          tags: TAGS,
          params: parametroId,
          response: { 200: valor, ...erroresDeLectura },
        },
      },
      (request) => leerValorDePeajeMaximo(dependencias, usuarioDe(request), request.params.id),
    );

    app.get<{ Querystring: { linea: string; fecha: string } }>(
      "/peaje/unidad-de-penalizacion",
      {
        config: { permiso: leer },
        schema: {
          summary: "Valor de la UP a una fecha: 100 × el peaje máximo vigente de la línea (anexo IV 3)",
          tags: TAGS,
          querystring: consultaDeUp,
          response: { 200: esquemaDeUp, ...erroresDeLectura },
        },
      },
      (request) => unidadDePenalizacion(dependencias, usuarioDe(request), request.query),
    );
  };
}
