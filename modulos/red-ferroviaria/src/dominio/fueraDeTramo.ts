// Lo que está en km que no son de ningún tramo (T1-508; REQ-RED-003 y REQ-RED-006). Reglas puras, sin base.
//
// Contrato 5.4.2 y 5.2.7: los listados de los anexos se cargan como vienen, aunque un km no cierre con los del ramal. Se
// avisa y no se rechaza. El aviso lleva qué es, su id y sus km, sin nombres: la denominación de un paso puede ser la de una
// persona.
import { estaEnAlguno } from "./elementosEncima.ts";
import { type LimiteParaElPunto, limiteSuperado } from "./limites.ts";
import { kmFueraDeLaConcesion } from "./responsables.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import type { FechaCivil } from "./vigencia.ts";

export const TIPOS_FUERA_DE_TRAMO = [
  "responsable",
  "estacion",
  "paso-a-nivel",
  "obra-de-arte",
  "segmento-de-capa",
] as const;
export type TipoFueraDeTramo = (typeof TIPOS_FUERA_DE_TRAMO)[number];

/** Algo que va por ramal y km; un punto empieza y termina en el mismo. */
export type ElementoEnLaVia = { tipo: TipoFueraDeTramo; id: string; ramal: string; kmDesde: number; kmHasta: number };

/** Los km de un elemento que no son de ningún tramo: los de un punto, o cada pedazo suelto de lo que ocupa un segmento. */
export type FueraDeTramo = ElementoEnLaVia & {
  linea: string;
  /** Más allá de un límite de la concesión que rige ese día: ahí no tiene que haber tramo (REQ-RED-007; circular 5, C62). */
  masAllaDeUnLimite: boolean;
};

/** Lo que se cargó, con el primer día en que queda fuera de los tramos. */
export type AvisoDeCarga = FueraDeTramo & { desde: FechaCivil };

/**
 * De `elementos`, lo que en `fecha` no está en ninguno de los `tramos` (los de la línea que rigen ese día). El extremo de un
 * tramo es del tramo, también para un punto.
 */
export function fueraDeLosTramos(
  elementos: readonly ElementoEnLaVia[],
  { linea, fecha }: { linea: string; fecha: FechaCivil },
  tramos: readonly ExtensionDeTramo[],
  limites: readonly LimiteParaElPunto[],
): FueraDeTramo[] {
  return elementos.flatMap(({ tipo, id, ramal, kmDesde, kmHasta }) => {
    const base = { tipo, id, linea, ramal };
    const delRamal = tramos.filter((t) => t.ramal === ramal);
    if (kmDesde === kmHasta) {
      if (estaEnAlguno(delRamal, kmDesde)) return [];
      return [{ ...base, kmDesde, kmHasta, masAllaDeUnLimite: !!limiteSuperado(limites, { ramal, km: kmDesde }) }];
    }
    const pedazos = kmFueraDeLaConcesion(
      { ramal, kmDesde, kmHasta, vigenteDesde: fecha, vigenteHasta: null },
      delRamal,
    );
    // Un pedazo está más allá si lo está desde su primer metro: el que empieza justo en el límite, también.
    return pedazos.map((p) => ({
      ...base,
      ...p,
      masAllaDeUnLimite: !!limiteSuperado(limites, { ramal, km: p.kmDesde + 0.001 }),
    }));
  });
}
