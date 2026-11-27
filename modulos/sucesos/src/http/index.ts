// Rutas HTTP del módulo de sucesos. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (ADR 0009 §2: `crearPluginDeSucesos({ consultasDeRed })`), y las tareas siguientes solo suman rutas
// acá. Toda ruta declara `config.permiso` (ADR 0004) y escribe por `../aplicacion/`, nunca directo a la base.
import type { FastifyPluginAsync } from "fastify";

/**
 * Puertos que el módulo recibe de las apps. Crece con las tareas que los usan: el puerto de consulta de red
 * ferroviaria (`ConsultasDeRed` de `@crm/red-ferroviaria/contratos`, ADR 0009) entra con la primera que lo necesite.
 */
export type DependenciasDeSucesos = Record<never, never>;

export function crearPluginDeSucesos(_dependencias: DependenciasDeSucesos = {}): FastifyPluginAsync {
  return async function sucesos() {
    // Sin rutas todavía: las suman el alta y la edición (T1-22) y las tareas que siguen.
  };
}
