// Rutas de la corrección de la hora de un paso ya informado (REQ-TRA-001; T2-101; contrato 5.5.2). Se montan con las de las
// circulaciones, en su propia colección y con su recurso. El GET por id y el alta llevan la `linea`, que el modo degradado
// usa para saber de qué línea es una escritura (ADR 0019).
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  confirmarCorreccion,
  type DependenciasDeTrafico,
  descartarCorreccion,
  exigirPermisoDeCorregir,
  type FiltroDeCorrecciones,
  leerCorreccion,
  listarCorrecciones,
  type NuevaCorreccion,
  pedirCorreccion,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  correccionDeHora,
  descarteDeLaCorreccion,
  erroresAlPedirCorreccion,
  erroresAlResponderCorreccion,
  filtroDeCorrecciones,
  nuevaCorreccion,
  paginaDeCorrecciones,
} from "./esquemasDeCorrecciones.ts";

const CORRECCIONES = "/trafico/pedidos-de-correccion-de-hora";
const TAGS = ["Tráfico · corrección de la hora de un paso"];

type PorId = { Params: { id: string } };

export function montarCorrecciones(app: FastifyInstance, dependencias: DependenciasDeTrafico): void {
  const leer = { permiso: { accion: "leer", recurso: "trafico.pedido-de-correccion-de-hora" } } as const;
  const escribir = { permiso: { accion: "escribir", recurso: "trafico.pedido-de-correccion-de-hora" } } as const;

  app.get<{ Querystring: FiltroDeCorrecciones }>(
    CORRECCIONES,
    {
      config: leer,
      schema: {
        summary: "Correcciones de la hora de los pasos, las últimas primero (REQ-TRA-001)",
        description: "Un operador ve solo las de sus trenes, sin los textos escritos (contrato 7.2.10.2).",
        tags: TAGS,
        querystring: filtroDeCorrecciones,
        response: { 200: paginaDeCorrecciones, ...erroresDeLectura },
      },
    },
    (request) => listarCorrecciones(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaCorreccion }>(
    CORRECCIONES,
    {
      config: escribir,
      // El tren y el rol antes que el esquema del cuerpo: quien no puede corregir no se entera de qué datos se aceptan.
      preValidation: async (request) =>
        exigirPermisoDeCorregir(
          dependencias,
          usuarioDe(request),
          (request.body as { transicionId?: unknown } | null | undefined)?.transicionId,
        ),
      schema: {
        summary: "Pide corregir la hora de un paso ya informado (REQ-TRA-001)",
        description:
          "Solo la concesionaria. El paso no se edita: queda un registro que lo apunta, pendiente hasta que lo confirme " +
          "otra persona, y mientras tanto no cambia nada. La respuesta dice si el hecho y el tren cambian de lado, y de " +
          "cuál a cuál (contrato 5.5.2).",
        tags: TAGS,
        body: nuevaCorreccion,
        response: { 201: correccionDeHora, ...erroresAlPedirCorreccion },
      },
    },
    async (request, reply) => {
      const pedida = await pedirCorreccion(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${CORRECCIONES}/${pedida.id}`).send(pedida);
    },
  );

  app.get<PorId>(
    `${CORRECCIONES}/:id`,
    {
      config: leer,
      schema: {
        summary: "Una corrección: las dos horas, quién la pidió, quién la confirmó y por qué",
        tags: TAGS,
        params: parametroId,
        response: { 200: correccionDeHora, ...erroresDeLectura },
      },
    },
    (request) => leerCorreccion(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId>(
    `${CORRECCIONES}/:id/confirmacion`,
    {
      config: escribir,
      schema: {
        summary: "Confirma la corrección otra persona que la que la pidió; desde ahí vale (REQ-TRA-001)",
        description:
          "`cambioDeLado` dice si el tren cambia de lado, y de cuál a cuál. Si había un cambio de la hora de la toma de " +
          "posesión sin confirmar, su confirmación da 409 cuando la corrección cambia lo que contaba.",
        tags: TAGS,
        params: parametroId,
        response: { 200: correccionDeHora, ...erroresAlResponderCorreccion },
      },
    },
    (request) => confirmarCorreccion(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId & { Body: { motivo: string } }>(
    `${CORRECCIONES}/:id/descarte`,
    {
      config: escribir,
      schema: {
        summary: "Descarta una corrección sin confirmar, con su motivo; también quien la pidió",
        tags: TAGS,
        params: parametroId,
        body: descarteDeLaCorreccion,
        response: { 200: correccionDeHora, ...erroresAlResponderCorreccion },
      },
    },
    (request) => descartarCorreccion(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
