// Régimen de penalidades del contrato (anexo IV del PBCG), migrado de la demo (domain/penalidades.ts). Asociar un
// reloj a una multa es una lectura propia del anexo IV, no una tabla del pliego: se muestra como «exposición de
// referencia», nunca como monto exigible (REQ-SUC-036, «Interpretación: validar con el asesor»).
import { ErrorDeDominio } from "@crm/nucleo";

/** Anexo IV 3: la Unidad de Penalización vale 100 veces el Peaje Máximo vigente al emitirse el acto. */
export const UP_POR_PEAJE_MAXIMO = 100;

export type ReferenciaDeMulta = {
  up: number;
  /** La multa se repite por cada día (empezado) de demora. */
  porDia: boolean;
  norma: string;
  descripcion: string;
};

export const MULTAS_DE_REFERENCIA = {
  // Anexo IV 5.2: «cualquier incumplimiento vinculado al SGSO y/o Plan de Respuesta ante Emergencias», por infracción.
  planDeRespuesta: {
    up: 10_000,
    porDia: false,
    norma: "Anexo IV 5.2",
    descripcion: "Incumplimiento del SGSO o del Plan de Respuesta ante Emergencias, por infracción",
  },
  // Anexo IV 5.5: demora en los informes de la cláusula 24, por día; si la información no se presenta, 1.000 UP por día.
  demoraDeInforme: {
    up: 100,
    porDia: true,
    norma: "Anexo IV 5.5",
    descripcion:
      "Demora en los informes de la cláusula 24, por día (si la información no se presenta: 1.000 UP por día)",
  },
} as const satisfies Record<string, ReferenciaDeMulta>;

export type Linea = "belgrano" | "san_martin" | "urquiza";

/** Un peaje máximo con el que calcular el valor de la UP en US$ (US$ por tonelada-kilómetro bruta). */
export type EscenarioDePeaje = {
  id: string;
  nombre: string;
  linea: Linea | null;
  peajeMaximo: number;
  norma: string;
};

/**
 * Escenarios propios del módulo: el piso y el tope del Peaje Máximo de cada línea (PBCP art. 7.1 y 7.2 de cada
 * línea; valores confirmados por la circular 3). El peaje vigente lo fija la oferta, así que se elige un escenario.
 */
export const ESCENARIOS_DE_PEAJE: readonly EscenarioDePeaje[] = [
  {
    id: "belgrano_piso",
    nombre: "Belgrano · piso",
    linea: "belgrano",
    peajeMaximo: 0.00755,
    norma: "PBCP Belgrano 7.1",
  },
  {
    id: "belgrano_tope",
    nombre: "Belgrano · tope",
    linea: "belgrano",
    peajeMaximo: 0.02163,
    norma: "PBCP Belgrano 7.2",
  },
  {
    id: "san_martin_piso",
    nombre: "San Martín · piso",
    linea: "san_martin",
    peajeMaximo: 0.00708,
    norma: "PBCP San Martín 7.1",
  },
  {
    id: "san_martin_tope",
    nombre: "San Martín · tope",
    linea: "san_martin",
    peajeMaximo: 0.02034,
    norma: "PBCP San Martín 7.2",
  },
  { id: "urquiza_piso", nombre: "Urquiza · piso", linea: "urquiza", peajeMaximo: 0.00821, norma: "PBCP Urquiza 7.1" },
  { id: "urquiza_tope", nombre: "Urquiza · tope", linea: "urquiza", peajeMaximo: 0.02477, norma: "PBCP Urquiza 7.2" },
];

export function escenarioDePeaje(id: string): EscenarioDePeaje {
  const escenario = ESCENARIOS_DE_PEAJE.find((e) => e.id === id);
  if (!escenario) {
    throw new ErrorDeDominio({
      codigo: "escenario-de-peaje-desconocido",
      titulo: "Escenario de peaje desconocido",
      detalle: `"${id}" no es un escenario de peaje máximo del módulo`,
      errores: [{ campo: "escenario", mensaje: "Elegí el piso o el tope de una de las tres líneas" }],
    });
  }
  return escenario;
}

export function validarPeajeMaximo(peajeMaximo: number): number {
  if (!Number.isFinite(peajeMaximo) || peajeMaximo <= 0) {
    throw new ErrorDeDominio({
      codigo: "peaje-maximo-invalido",
      titulo: "Peaje máximo inválido",
      detalle: "El peaje máximo es un valor positivo en US$ por tonelada-kilómetro",
      errores: [{ campo: "escenario.peajeMaximo", mensaje: "Tiene que ser un número positivo" }],
    });
  }
  return peajeMaximo;
}

/** Valor de una UP en US$ para un peaje máximo dado (anexo IV 3). */
export function valorDeLaUP(peajeMaximo: number): number {
  return UP_POR_PEAJE_MAXIMO * validarPeajeMaximo(peajeMaximo);
}

/**
 * US$ de una cantidad de UP, redondeado al centavo: el error de coma flotante queda muy por debajo del centavo y
 * así 10.000 UP con el tope de Belgrano dan 21.630 y no 21.630,000000000004.
 */
export function upEnDolares(up: number, peajeMaximo: number): number {
  return Math.round(up * valorDeLaUP(peajeMaximo) * 100) / 100;
}
