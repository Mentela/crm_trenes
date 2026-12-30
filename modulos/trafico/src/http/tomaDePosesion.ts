// Rutas de la hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87; contrato 5.5.2 y 7.1.1; técnico 9.1.1 a
// 9.1.3). `crearPluginDeTrafico` las monta solo si recibe el puerto `tomaDePosesion`. Cada colección tiene su recurso y su
// GET por id con `linea`, que el modo degradado usa para saber de qué línea es una escritura (ADR 0019).
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  cargarTomaDePosesion,
  confirmarTomaDePosesion,
  type DependenciasDeTrafico,
  descartarTomaDePosesion,
  exigirPermisoDeCarga,
  type FiltroDePedidosDeToma,
  leerPedidoDeTomaDePosesion,
  leerTomaDePosesion,
  listarPedidosDeTomaDePosesion,
  listarTomasDePosesion,
  type NuevaHoraDeLaToma,
} from "../aplicacion/index.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  descarteDeLaHora,
  erroresAlCargarLaHora,
  erroresAlResponderLaHora,
  filtroDePedidosDeToma,
  filtroDeTomas,
  listaDeTomas,
  nuevaHoraDeLaToma,
  paginaDePedidosDeToma,
  pedidoDeTomaDePosesion,
  tomaDePosesion,
} from "./esquemasDeLaToma.ts";

const TOMAS = "/trafico/tomas-de-posesion";
const PEDIDOS = "/trafico/pedidos-de-toma-de-posesion";
const TAGS = ["Tráfico · toma de posesión de cada línea"];

type PorId = { Params: { id: string } };

export function montarTomaDePosesion(app: FastifyInstance, dependencias: DependenciasDeTrafico): void {
  const leerTomas = { permiso: { accion: "leer", recurso: "trafico.toma-de-posesion" } } as const;
  const leer = { permiso: { accion: "leer", recurso: "trafico.pedido-de-toma-de-posesion" } } as const;
  const escribir = { permiso: { accion: "escribir", recurso: "trafico.pedido-de-toma-de-posesion" } } as const;

  app.get<{ Querystring: { linea?: string } }>(
    TOMAS,
    {
      config: leerTomas,
      schema: {
        summary: "La hora de la toma de posesión que rige en cada línea que el usuario puede ver (REQ-TRA-001)",
        tags: TAGS,
        querystring: filtroDeTomas,
        response: { 200: listaDeTomas, ...erroresDeLectura },
      },
    },
    (request) => listarTomasDePosesion(dependencias, usuarioDe(request), request.query),
  );

  app.get<PorId>(
    `${TOMAS}/:id`,
    {
      config: leerTomas,
      schema: {
        summary: "La hora de la toma de posesión de una línea",
        tags: TAGS,
        params: parametroId,
        response: { 200: tomaDePosesion, ...erroresDeLectura },
      },
    },
    (request) => leerTomaDePosesion(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<{ Querystring: FiltroDePedidosDeToma }>(
    PEDIDOS,
    {
      config: leer,
      schema: {
        summary: "Horas de la toma de posesión cargadas, las últimas primero (REQ-TRA-001)",
        description: "Con `estado=confirmado`, el historial de cambios de cada línea.",
        tags: TAGS,
        querystring: filtroDePedidosDeToma,
        response: { 200: paginaDePedidosDeToma, ...erroresDeLectura },
      },
    },
    (request) => listarPedidosDeTomaDePosesion(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaHoraDeLaToma }>(
    PEDIDOS,
    {
      config: escribir,
      // Rol y alcance antes que el esquema del cuerpo: quien no puede cargar no se entera de qué datos se aceptan.
      preValidation: async (request) =>
        exigirPermisoDeCarga(
          dependencias,
          usuarioDe(request),
          (request.body as { linea?: unknown } | undefined)?.linea,
        ),
      schema: {
        summary: "Carga la hora de la toma de posesión de una línea, o el cambio de la que rige (REQ-TRA-001)",
        description:
          "Solo la concesionaria. La fecha tiene que ser la del Acta de Toma de Posesión que confirmó la red. El " +
          "pliego no da la hora: se carga con su respaldo y no se completa sola («Interpretación: validar con el " +
          "asesor»). Queda pendiente hasta que la confirme otra persona. Cambiar una hora que ya rige exige motivo. " +
          "La respuesta dice cuántos trenes y hechos cambian de lado (contrato 5.5.2).",
        tags: TAGS,
        body: nuevaHoraDeLaToma,
        response: { 201: pedidoDeTomaDePosesion, ...erroresAlCargarLaHora },
      },
    },
    async (request, reply) => {
      const pedido = await cargarTomaDePosesion(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${PEDIDOS}/${pedido.id}`).send(pedido);
    },
  );

  app.get<PorId>(
    `${PEDIDOS}/:id`,
    {
      config: leer,
      schema: {
        summary: "Una hora de la toma de posesión cargada",
        tags: TAGS,
        params: parametroId,
        response: { 200: pedidoDeTomaDePosesion, ...erroresDeLectura },
      },
    },
    (request) => leerPedidoDeTomaDePosesion(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId>(
    `${PEDIDOS}/:id/confirmacion`,
    {
      config: escribir,
      schema: {
        summary: "Confirma la hora otra persona que la que la cargó; desde ahí rige (REQ-TRA-001)",
        description:
          "Antes de confirmar, `cambianDeLado` del pedido dice cuántos trenes y hechos cambian de lado. Si ya no son esos, " +
          "409 `cambiaron-los-numeros`: se descarta y se pide de nuevo.",
        tags: TAGS,
        params: parametroId,
        response: { 200: tomaDePosesion, ...erroresAlResponderLaHora },
      },
    },
    (request) => confirmarTomaDePosesion(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId & { Body: { motivo: string } }>(
    `${PEDIDOS}/:id/descarte`,
    {
      config: escribir,
      schema: {
        summary: "Descarta una hora sin confirmar, con su motivo; también quien la cargó",
        tags: TAGS,
        params: parametroId,
        body: descarteDeLaHora,
        response: { 200: pedidoDeTomaDePosesion, ...erroresAlResponderLaHora },
      },
    },
    (request) => descartarTomaDePosesion(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
