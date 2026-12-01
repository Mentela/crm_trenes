// Rutas HTTP del módulo de exportación. `apps/api` monta el plugin una sola vez (T1-61), con sus dependencias armadas
// en el punto de composición (`crearPluginDeExportacion({ db })`); la descarga llega con T1-149.
//
// Pedido de exportación completa (REQ-PLA-011; técnico 9.2.6; ADR 0016): pedir, listar, leer, aprobar y rechazar.
// Cada ruta exige el rol `administracion` por nombre (`config.permiso`, ADR 0004: el plugin de identidad responde 403
// y audita cada uso) y el caso de uso lo vuelve a exigir; el usuario y la empresa salen siempre del token. Toda
// escritura pasa por `../aplicacion/`.
import { usuarioDe } from "@crm/identidad";
// Los campos de OpenAPI (`summary`, `tags`) en el esquema de cada ruta.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  aprobarPedido,
  type DependenciasDeExportacion,
  type FiltroDePedidos,
  leerPedido,
  listarPedidos,
  pedirExportacion,
  rechazarPedido,
} from "../aplicacion/index.ts";
import type { EntradaDePedido } from "../dominio/pedido.ts";
import {
  erroresDeLectura,
  erroresDelPedido,
  erroresDeResolucion,
  filtroDePedidos,
  nuevoPedido,
  paginaDePedidos,
  parametroId,
  pedido,
  rechazo,
} from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps: por ahora, solo la base. */
export type DependenciasDelModuloDeExportacion = DependenciasDeExportacion;

const PEDIDOS = "/exportacion/pedidos";
const TAGS = ["Exportación"];
const RECURSO = "exportacion.pedido";
const leer = { rol: "administracion", accion: "leer", recurso: RECURSO } as const;
const escribir = { rol: "administracion", accion: "escribir", recurso: RECURSO } as const;

export function crearPluginDeExportacion(dependencias: DependenciasDelModuloDeExportacion): FastifyPluginAsync {
  return async function exportacion(app) {
    app.post<{ Body: EntradaDePedido }>(
      PEDIDOS,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Pedir la exportación completa de la concesión (REQ-PLA-011; técnico 9.2.6)",
          description:
            "Queda en `pedido` hasta que otra persona con el rol administracion de la misma empresa lo apruebe o lo " +
            "rechace. No publica ni encola nada. Quién pide y la empresa salen del token.",
          tags: TAGS,
          body: nuevoPedido,
          response: { 201: pedido, ...erroresDelPedido },
        },
      },
      async (request, reply) =>
        reply.status(201).send(await pedirExportacion(dependencias, usuarioDe(request), request.body)),
    );

    app.get<{ Querystring: FiltroDePedidos }>(
      PEDIDOS,
      {
        config: { permiso: leer },
        schema: {
          summary: "Pedidos de exportación de la empresa (por ejemplo, `?estado=pedido`: los pendientes de aprobación)",
          tags: TAGS,
          querystring: filtroDePedidos,
          response: { 200: paginaDePedidos, ...erroresDeLectura },
        },
      },
      (request) => listarPedidos(dependencias, usuarioDe(request), request.query),
    );

    app.get<{ Params: { id: string } }>(
      `${PEDIDOS}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Un pedido de exportación: lo que se pidió, su estado y quién lo resolvió",
          description: "Para leerlo antes de aprobarlo y para que quien lo pidió siga su estado.",
          tags: TAGS,
          params: parametroId,
          response: { 200: pedido, ...erroresDeLectura },
        },
      },
      (request) => leerPedido(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string } }>(
      `${PEDIDOS}/:id/aprobar`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Aprobar el pedido (cuatro ojos): hace correr la exportación",
          description:
            "Solo otra persona con el rol administracion de la misma empresa. Publica `exportacion.pedido-aprobado` " +
            "en la misma transacción.",
          tags: TAGS,
          params: parametroId,
          response: { 200: pedido, ...erroresDeResolucion },
        },
      },
      (request) => aprobarPedido(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string }; Body: { motivo: string } }>(
      `${PEDIDOS}/:id/rechazar`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Rechazar el pedido (cuatro ojos), con motivo",
          tags: TAGS,
          params: parametroId,
          body: rechazo,
          response: { 200: pedido, ...erroresDeResolucion },
        },
      },
      (request) => rechazarPedido(dependencias, usuarioDe(request), request.params.id, request.body),
    );
  };
}
