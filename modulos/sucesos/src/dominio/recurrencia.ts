// Recurrencia de sucesos en un lugar (T1-35, REQ-SUC-035). SO-PE-001 V.2.1 y V.2.6: el Jefe de UP abre el expediente,
// analiza la frecuencia y dispone paliativos; V.3.3.7: en el paso a nivel, lo mismo con los antecedentes del paso. Un
// suceso es recurrente si en los 12 meses anteriores hubo otro en el mismo km del ramal o, si fue en un paso a nivel,
// en el mismo paso (los pasos los da red ferroviaria por `ConsultasDeRed.pasosANivelCercanos`, ADR 0009 §2).
//
// Lectura propia, a validar con Seguridad Operacional: «el mismo km» es el kilómetro entero de la progresiva (km 210
// del ramal = de 210,000 a 210,999); «el mismo paso» es el paso a nivel de la red más cercano a la progresiva cargada,
// si está a 100 m o menos (la progresiva del suceso es aproximada). Un cruce irregular no es un paso de la red.
import type { EstadoDelSuceso } from "../contratos.ts";
import { type Categoria, type Clase, type Gravedad, subtipo as subtipoDe } from "./catalogos.ts";

/** SO-PE-001 V.2.1: la frecuencia se mira sobre los últimos 12 meses (lectura propia del período). */
export const MESES_DE_LA_VENTANA = 12;

/** Distancia máxima entre la progresiva del suceso y la del paso a nivel para atribuírselo. */
export const TOLERANCIA_DEL_PASO_KM = 0.1;

/**
 * Hasta dónde se piden pasos al puerto: un antecedente atribuible al paso del suceso está a menos de dos tolerancias
 * del suceso, y el paso que podría quedarle más cerca, a menos de tres.
 */
export const DISTANCIA_DE_BUSQUEDA_KM = 3 * TOLERANCIA_DEL_PASO_KM;

export type MotivoDeRecurrencia = "km" | "paso_a_nivel";

/** Un suceso anterior del mismo ramal, ya filtrado por el alcance de quien consulta. */
export type CandidatoARecurrencia = {
  id: string;
  numero: string;
  horaSuceso: Date;
  km: number;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  estado: EstadoDelSuceso;
};

/** Un paso a nivel de la red cerca del suceso, con su distancia a la progresiva del suceso. */
export type PasoCercano = { pasoANivelId: string; km: number; distanciaKm: number; denominacion: string };

export type SucesoARevisar = {
  km: number;
  horaSuceso: Date;
  /** Formulario /03: paso a nivel regular o cruce irregular, si se cargó. */
  pasoANivel: "regular" | "cruce_irregular" | null;
  categoria: Categoria;
  subtipo: string | null;
};

export type Antecedente = CandidatoARecurrencia & { motivos: MotivoDeRecurrencia[] };

export type Recurrencia = {
  recurrente: boolean;
  kilometro: number;
  /** El paso a nivel de la red del suceso, si fue en uno y hay uno a la distancia de tolerancia. */
  pasoANivel: PasoCercano | null;
  ventana: { desde: Date; hasta: Date };
  /** Del más reciente al más viejo. */
  antecedentes: Antecedente[];
};

/** La progresiva a la milésima, como la compara red ferroviaria. */
const aMilesimas = (km: number) => Math.round(km * 1000);

/** El kilómetro entero de la progresiva: km 210,5 es el km 210. */
export const kilometroDe = (km: number) => Math.floor(aMilesimas(km) / 1000);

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

/** Los antecedentes del suceso entre los candidatos y si queda recurrente. */
export function recurrencia(entrada: {
  suceso: SucesoARevisar;
  candidatos: readonly CandidatoARecurrencia[];
  pasosCercanos: readonly PasoCercano[];
}): Recurrencia {
  const { suceso } = entrada;
  const desde = inicioDeLaVentana(suceso.horaSuceso);
  const hasta = suceso.horaSuceso;
  const kilometro = kilometroDe(suceso.km);
  const pasoANivel = enUnPasoANivel(suceso) ? pasoMasCercano(suceso.km, entrada.pasosCercanos) : null;

  const antecedentes: Antecedente[] = [];
  for (const c of entrada.candidatos) {
    const t = c.horaSuceso.getTime();
    if (t < desde.getTime() || t >= hasta.getTime()) continue;
    const motivos: MotivoDeRecurrencia[] = [];
    if (kilometroDe(c.km) === kilometro) motivos.push("km");
    if (pasoANivel && pasoMasCercano(c.km, entrada.pasosCercanos)?.pasoANivelId === pasoANivel.pasoANivelId) {
      motivos.push("paso_a_nivel");
    }
    if (motivos.length) antecedentes.push({ ...c, motivos });
  }
  antecedentes.sort((a, b) => b.horaSuceso.getTime() - a.horaSuceso.getTime() || (a.id < b.id ? -1 : 1));
  return { recurrente: antecedentes.length > 0, kilometro, pasoANivel, ventana: { desde, hasta }, antecedentes };
}
