// Recurrencia de sucesos en un lugar (T1-35, REQ-SUC-035). SO-PE-001 V.2.1 y V.2.6: el Jefe de UP abre el expediente,
// analiza la frecuencia y dispone paliativos; V.3.3.7: en el paso a nivel, lo mismo con los antecedentes del paso. Un
// suceso es recurrente si en los 12 meses anteriores hubo otro en el mismo km del ramal o, si fue en un paso a nivel,
// otro en un paso a nivel que es el mismo paso (los pasos los da red ferroviaria por
// `ConsultasDeRed.pasosANivelCercanos`, ADR 0009 §2).
//
// Lectura propia, a validar con Seguridad Operacional (pendiente en `plan/decisiones.md`, T1-142): «el mismo km» es la
// distancia real, 100 m o menos en el mismo ramal (no el km entero de la progresiva, que separa 0,999 de 1,001 y junta
// 1,001 con 1,999); «el mismo paso» es el paso a nivel de la red más cercano a la progresiva cargada, si está a 100 m o
// menos (la progresiva del suceso es aproximada). Un cruce irregular no es un paso de la red.
import type { EstadoDelSuceso } from "../contratos.ts";
import { type Categoria, type Clase, type Gravedad, subtipo as subtipoDe } from "./catalogos.ts";

/** SO-PE-001 V.2.1: la frecuencia se mira sobre los últimos 12 meses (lectura propia del período). */
export const MESES_DE_LA_VENTANA = 12;

/**
 * SO-PE-001 V.2.1 y V.2.6: dos sucesos son del «mismo km» si están en el mismo ramal y a esta distancia o menos (en km).
 * La opción conservadora: no agrupa sucesos a casi un km ni separa los que están a metros.
 */
export const TOLERANCIA_DEL_KM = 0.1;

/** Distancia máxima entre la progresiva del suceso y la del paso a nivel para atribuírselo. */
export const TOLERANCIA_DEL_PASO_KM = 0.1;

/**
 * Hasta dónde se piden pasos al puerto: un antecedente atribuible al paso del suceso está a menos de dos tolerancias
 * del suceso, y el paso que podría quedarle más cerca, a menos de tres.
 */
export const DISTANCIA_DE_BUSQUEDA_KM = 3 * TOLERANCIA_DEL_PASO_KM;

export type MotivoDeRecurrencia = "km" | "paso_a_nivel";

/** Un suceso anterior, ya filtrado por el alcance de quien consulta. */
export type CandidatoARecurrencia = {
  id: string;
  numero: string;
  horaSuceso: Date;
  linea: string;
  ramal: string;
  km: number;
  /** Formulario /03 del antecedente, si se cargó: decide si él también fue en un paso a nivel. */
  pasoANivel: "regular" | "cruce_irregular" | null;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  estado: EstadoDelSuceso;
};

/** Un paso a nivel de la red cerca del suceso, con su distancia a la progresiva del suceso. */
export type PasoCercano = { pasoANivelId: string; km: number; distanciaKm: number; denominacion: string };

export type SucesoARevisar = {
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: Date;
  /** Formulario /03: paso a nivel regular o cruce irregular, si se cargó. */
  pasoANivel: "regular" | "cruce_irregular" | null;
  categoria: Categoria;
  subtipo: string | null;
};

export type Antecedente = Omit<CandidatoARecurrencia, "linea" | "ramal" | "pasoANivel"> & {
  motivos: MotivoDeRecurrencia[];
};

export type Recurrencia = {
  recurrente: boolean;
  /** La distancia máxima, en el mismo ramal, desde el km del suceso para el «mismo km» (`TOLERANCIA_DEL_KM`). */
  toleranciaKm: number;
  /** El paso a nivel de la red del suceso, si fue en uno y hay uno a la distancia de tolerancia. */
  pasoANivel: PasoCercano | null;
  ventana: { desde: Date; hasta: Date };
  /** Del más reciente al más viejo. */
  antecedentes: Antecedente[];
};

/** La progresiva a la milésima, como la compara red ferroviaria. */
const aMilesimas = (km: number) => Math.round(km * 1000);

type Ubicacion = { linea: string; ramal: string; km: number };

/** SO-PE-001 V.2.1 y V.2.6: el mismo ramal y 100 m o menos entre las progresivas, a la milésima. */
export const mismoKm = (a: Ubicacion, b: Ubicacion) =>
  a.linea === b.linea &&
  a.ramal === b.ramal &&
  Math.abs(aMilesimas(a.km) - aMilesimas(b.km)) <= aMilesimas(TOLERANCIA_DEL_KM);

/** El mismo instante 12 meses antes; un día que no existe en ese mes va al último del mes (29/2 → 28/2). */
export function inicioDeLaVentana(hora: Date): Date {
  const d = new Date(hora.getTime());
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - MESES_DE_LA_VENTANA);
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimo));
  return d;
}

/**
 * SO-PE-001 V.3.3: el suceso fue en un paso a nivel de la red si el formulario /03 lo marca regular, o si su tipología
 * es en paso a nivel y no se marcó cruce irregular (un cruce irregular no está en la red).
 */
export function enUnPasoANivel(s: Pick<SucesoARevisar, "pasoANivel" | "categoria" | "subtipo">): boolean {
  if (s.pasoANivel === "cruce_irregular") return false;
  return s.pasoANivel === "regular" || Boolean(subtipoDe(s.categoria, s.subtipo)?.enPasoANivel);
}

/** El paso más cercano a la progresiva, si está a la distancia de tolerancia; a igual distancia, el de menor id. */
function pasoMasCercano(km: number, pasos: readonly PasoCercano[]): PasoCercano | null {
  let mejor: { paso: PasoCercano; distancia: number } | null = null;
  for (const p of pasos) {
    const distancia = Math.abs(aMilesimas(p.km) - aMilesimas(km));
    if (distancia > aMilesimas(TOLERANCIA_DEL_PASO_KM)) continue;
    if (
      !mejor ||
      distancia < mejor.distancia ||
      (distancia === mejor.distancia && p.pasoANivelId < mejor.paso.pasoANivelId)
    ) {
      mejor = { paso: p, distancia };
    }
  }
  return mejor?.paso ?? null;
}

/** El paso a nivel de la red del suceso: si fue en uno, el más cercano a 100 m o menos; si no, ninguno. */
export const pasoDelSuceso = (suceso: SucesoARevisar, pasos: readonly PasoCercano[]): PasoCercano | null =>
  enUnPasoANivel(suceso) ? pasoMasCercano(suceso.km, pasos) : null;

/** Los antecedentes del suceso entre los candidatos y si queda recurrente. */
export function recurrencia(entrada: {
  suceso: SucesoARevisar;
  candidatos: readonly CandidatoARecurrencia[];
  pasosCercanos: readonly PasoCercano[];
}): Recurrencia {
  const { suceso } = entrada;
  const desde = inicioDeLaVentana(suceso.horaSuceso);
  const hasta = suceso.horaSuceso;
  const pasoANivel = pasoDelSuceso(suceso, entrada.pasosCercanos);

  const antecedentes: Antecedente[] = [];
  for (const c of entrada.candidatos) {
    const t = c.horaSuceso.getTime();
    if (t < desde.getTime() || t >= hasta.getTime()) continue;
    const motivos: MotivoDeRecurrencia[] = [];
    if (mismoKm(c, suceso)) motivos.push("km");
    // SO-PE-001 V.3.3.7: los antecedentes del paso son sucesos en el paso; uno cercano de otra tipología no lo es.
    if (
      pasoANivel &&
      c.linea === suceso.linea &&
      c.ramal === suceso.ramal &&
      enUnPasoANivel(c) &&
      pasoMasCercano(c.km, entrada.pasosCercanos)?.pasoANivelId === pasoANivel.pasoANivelId
    ) {
      motivos.push("paso_a_nivel");
    }
    if (motivos.length) {
      const { linea: _linea, ramal: _ramal, pasoANivel: _paso, ...antecedente } = c;
      antecedentes.push({ ...antecedente, motivos });
    }
  }
  antecedentes.sort((a, b) => b.horaSuceso.getTime() - a.horaSuceso.getTime() || (a.id < b.id ? -1 : 1));
  return {
    recurrente: antecedentes.length > 0,
    toleranciaKm: TOLERANCIA_DEL_KM,
    pasoANivel,
    ventana: { desde, hasta },
    antecedentes,
  };
}
