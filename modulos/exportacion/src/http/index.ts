// Rutas HTTP del módulo de exportación. `apps/api` monta el plugin una sola vez (T1-61), con sus dependencias armadas
// en el punto de composición (`crearPluginDeExportacion({ db, almacen })`).
//
// Pedido de exportación completa (REQ-PLA-011; técnico 9.2.6; ADR 0016): pedir, listar, leer, aprobar y rechazar
// (T1-148), y descargar el archivo por URL firmada, solo quien lo pidió (T1-149).
// Cada ruta exige el rol `administracion` por nombre (`config.permiso`, ADR 0004: el plugin de identidad responde 403
// y audita cada uso) y el caso de uso lo vuelve a exigir; el usuario y la empresa salen siempre del token. Toda
// escritura pasa por `../aplicacion/`.
import { usuarioDe } from "@crm/identidad";
// Los campos de OpenAPI (`summary`, `tags`) en el esquema de cada ruta.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  aprobarPedido,
  type DependenciasDeDescarga,
  descargarExportacion,
  type FiltroDePedidos,
  leerPedido,
  listarPedidos,
  pedirExportacion,
  rechazarPedido,
} from "../aplicacion/index.ts";
import type { EntradaDePedido } from "../dominio/pedido.ts";
import {
  descarga,
  erroresDeDescarga,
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

export type { AlmacenDeExportaciones, Descarga } from "../aplicacion/index.ts";

/**
 * Puertos que el módulo recibe de `apps/api` (T1-61): la base (con `crm_app`) y el almacén de exportaciones de la
 * descarga (el de T1-125 con `existe` de T1-164); el reloj y la vida de la URL, en los tests.
 */
export type DependenciasDelModuloDeExportacion = DependenciasDeDescarga;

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

    app.get<{ Params: { id: string } }>(
      `${PEDIDOS}/:id/descarga`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Descargar el archivo de la exportación: URL firmada de vida corta, solo para quien lo pidió",
          description:
            "Con el rol administracion vigente y solo quien pidió el pedido (cualquier otro, aun quien lo aprobó, " +
            "recibe 404). Si el archivo venció, el pedido pasa a `vencido` (409 `pedido-vencido`); si el almacén ya " +
            "no lo tiene, a `fallido` (410 `archivo-no-disponible`). Cada descarga queda auditada.",
          tags: TAGS,
          params: parametroId,
          response: { 200: descarga, ...erroresDeDescarga },
        },
      },
      (request) => descargarExportacion(dependencias, usuarioDe(request), request.params.id),
    );
  };
}
