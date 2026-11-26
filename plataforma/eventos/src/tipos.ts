// Tipos genéricos de evento (ADR 0003). Cada módulo declara sus tipos concretos en su `contratos.ts`,
// por ejemplo `Evento<"sucesos.suceso-registrado", { sucesoId: string }>`.

export type Datos = Record<string, unknown>;

export type Evento<Tipo extends string = string, D extends Datos = Datos> = {
  /** Id único (`evt_…`): los handlers son idempotentes por este id. */
  id: string;
  /** `<modulo>.<hecho>` en minúsculas y con guiones: `sucesos.suceso-registrado`. */
  tipo: Tipo;
  /** Versión del esquema de `datos`; un cambio incompatible sube la versión. */
  version: number;
  ocurrido: Date;
  datos: D;
  /**
   * Rutas de `datos` con información reservada (Ley 25.326: testigos, víctimas, legajos de salud).
   * Los handlers internos las reciben; una entrega externa nunca. `victima.dni` saca esa clave;
   * si un tramo es una lista, se aplica a cada elemento.
   */
  reservados: readonly string[];
};

export type NuevoEvento<Tipo extends string = string, D extends Datos = Datos> = {
  tipo: Tipo;
  version: number;
  datos: D;
  /** Por defecto, la hora del reloj del sistema. */
  ocurrido?: Date;
  reservados?: readonly string[];
};
