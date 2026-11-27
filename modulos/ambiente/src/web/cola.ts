// La cola sin conexión de la app de campo (T1-57, ADR 0005). Mientras la web no cree y comparta una sola cola para
// toda la app (tarea de apps/web), el módulo usa la suya, creada a demanda: guarda en la misma base de IndexedDB
// (`crm-cola-sin-conexion`), así que lo capturado no se pierde cuando la web pase a montar la de todos.
import { type ColaSinConexion, crearColaSinConexion } from "@crm/ui";

let cola: ColaSinConexion | null = null;

/** La cola del módulo: la misma en todas sus pantallas. No abre IndexedDB hasta que se usa. */
export function colaDeCampo(): ColaSinConexion {
  cola ??= crearColaSinConexion();
  return cola;
}
