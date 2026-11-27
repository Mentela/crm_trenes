// Rutas HTTP del módulo de red ferroviaria. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en
// el punto de composición (ADR 0009 §2), y las tareas siguientes solo suman rutas acá. Toda ruta declara
// `config.permiso` (ADR 0004) y escribe por `../aplicacion/`, nunca directo a la base.
import type { FastifyPluginAsync } from "fastify";

/** Puertos que el módulo recibe de las apps. Crece con las tareas que los usan; por ahora no necesita ninguno. */
export type DependenciasDeRedFerroviaria = Record<never, never>;

export function crearPluginDeRedFerroviaria(_dependencias: DependenciasDeRedFerroviaria = {}): FastifyPluginAsync {
  return async function redFerroviaria() {
    // Sin rutas todavía: las del módulo empiezan en T1-15.
  };
}
