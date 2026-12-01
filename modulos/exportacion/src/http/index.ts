// Rutas HTTP del módulo de exportación. `apps/api` monta el plugin una sola vez (T1-61), con sus dependencias armadas
// en el punto de composición (`crearPluginDeExportacion({ db })`), y las tareas siguientes solo suman rutas acá (pedir,
// aprobar, rechazar y consultar con T1-148; descargar con T1-149). Toda ruta declarará `config.permiso` (ADR 0004) y
// pasará por `../aplicacion/`, que es la única que escribe.
import type { FastifyPluginAsync } from "fastify";
import type { DependenciasDeExportacion } from "../aplicacion/index.ts";

/** Puertos que el módulo recibe de las apps: por ahora, solo la base. */
export type DependenciasDelModuloDeExportacion = DependenciasDeExportacion;

export function crearPluginDeExportacion(_dependencias: DependenciasDelModuloDeExportacion): FastifyPluginAsync {
  // Sin rutas todavía (T1-147): el plugin existe para que `apps/api` lo monte con sus dependencias.
  return async function exportacion() {};
}
