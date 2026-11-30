// Exposición de referencia a multas de un reloj del suceso (REQ-SUC-036), migrada de la demo (componentes/Reloj.tsx).
// Anexo IV 3: UP = 100 × peaje máximo vigente; anexo IV 5.2 y 5.5: las multas. Es una lectura propia que se muestra
// rotulada «exposición de referencia», nunca como monto exigible («Interpretación: validar con el asesor»).
import {
  ESCENARIOS_DE_PEAJE,
  type EscenarioDePeaje,
  MULTAS_DE_REFERENCIA,
  type ReferenciaDeMulta,
  upEnDolares,
  validarPeajeMaximo,
} from "./penalidades.ts";
import { evaluarRelojDelSuceso, type RelojDelSuceso, type TipoDeReloj } from "./relojes.ts";
import { estadoDelRelojGuardado, type RelojGuardado } from "./tablero.ts";

/** Cómo la UI rotula la exposición: nunca «multa» ni «monto», que sugieren algo exigible. */
export const ROTULO_DE_EXPOSICION = "Exposición de referencia";

/** La advertencia que acompaña a la exposición: asociar el reloj a la multa es una lectura propia del anexo IV. */
export const ADVERTENCIA_DE_EXPOSICION = "Interpretación: validar con el asesor";

const DIA_MS = 86_400_000;

export type ExposicionDeReferencia = {
  rotulo: typeof ROTULO_DE_EXPOSICION;
  /** Siempre false: asociar el reloj a la multa es una lectura propia, no un acto de la Autoridad. */
  exigible: false;
  /** Unidades de penalización; no cambian con el peaje. */
  up: number;
  /** Días de demora contados, para una multa por día; null si es por infracción. */
  dias: number | null;
  /** Valor en US$ con el peaje máximo del escenario, al centavo. */
  usd: number;
  norma: string;
  descripcion: string;
  escenario: EscenarioDePeaje;
};

function exposicionPorRetraso(
  multa: ReferenciaDeMulta,
  retrasoMs: number,
  escenario: EscenarioDePeaje,
): ExposicionDeReferencia {
  // Anexo IV 5.5: una multa por día de demora cuenta cada día empezado desde el vencimiento.
  const dias = multa.porDia ? Math.max(1, Math.ceil(retrasoMs / DIA_MS)) : null;
  const up = multa.up * (dias ?? 1);
  return {
    rotulo: ROTULO_DE_EXPOSICION,
    exigible: false,
    up,
    dias,
    usd: upEnDolares(up, escenario.peajeMaximo),
    norma: multa.norma,
    descripcion: multa.descripcion,
    escenario,
  };
}

/**
 * La exposición de un reloj vencido o cumplido tarde, con el peaje máximo del escenario elegido. null si el reloj no
 * venció, se cumplió a tiempo o no tiene multa propia. Cambiar el peaje cambia los US$ y nunca las UP.
 */
export function exposicionDeReferencia(
  r: RelojDelSuceso,
  ahora: Date,
  escenario: EscenarioDePeaje,
): ExposicionDeReferencia | null {
  validarPeajeMaximo(escenario.peajeMaximo);
  if (!r.multa) return null;
  const evaluacion = evaluarRelojDelSuceso(r, ahora);
  if (evaluacion.retrasoMs === null) return null;
  return exposicionPorRetraso(r.multa, evaluacion.retrasoMs, escenario);
}

/**
 * La multa del anexo IV a la que se asocia cada tipo de reloj, la misma que le pone `relojesDelSuceso` (un test lo
 * verifica): `relojes_del_suceso` guarda el tipo y no la multa, y el tablero la necesita para la exposición.
 */
export const MULTA_DEL_RELOJ: Record<TipoDeReloj, ReferenciaDeMulta | null> = {
  // Anexo IV 5.2: el plazo del PRE para iniciar la restitución (técnico 8.3.1).
  restitucion: MULTAS_DE_REFERENCIA.planDeRespuesta,
  // Contrato 7.6.4.1: procurar restablecer es una obligación de medios, sin multa propia.
  restablecimiento: null,
  // Anexo IV 5.5: demora en los informes de la cláusula 24 (contrato 24.3.1), por día.
  hecho_relevante: MULTAS_DE_REFERENCIA.demoraDeInforme,
  // Anexo IV 5.2: el expediente del PRE (técnico 8.3.2 y 8.3.3).
  expediente: MULTAS_DE_REFERENCIA.planDeRespuesta,
  // Anexo IV 5.2: el descargo del agente es parte del PRE (SO-PE-001 V.1.11).
  pedido_de_informe: MULTAS_DE_REFERENCIA.planDeRespuesta,
  // Convenios con el operador de pasajeros (anexo 4 de los PBCP): sin multa del anexo IV.
  demanda: null,
  // SO-PE-001 V.6: procedimiento sin multa propia.
  aseguradora: null,
  // Contrato 26.2 y 26.3: sin ellos se pierde la eximición; no hay multa.
  fuerza_mayor_notificacion: null,
  fuerza_mayor_informe: null,
};

/**
 * La exposición de un reloj tal como quedó guardado, evaluado a un instante (el tablero usa «ahora»). null si a ese
 * instante no corría, no venció, se cumplió a tiempo o su tipo no tiene multa propia.
 */
export function exposicionDelRelojGuardado(
  r: RelojGuardado,
  en: Date,
  escenario: EscenarioDePeaje,
): ExposicionDeReferencia | null {
  validarPeajeMaximo(escenario.peajeMaximo);
  const multa = MULTA_DEL_RELOJ[r.tipo];
  if (!multa) return null;
  const evaluado = estadoDelRelojGuardado(r, en);
  if (!evaluado || evaluado.retrasoMs === null) return null;
  return exposicionPorRetraso(multa, evaluado.retrasoMs, escenario);
}

/**
 * Sin un escenario elegido, el tope del peaje máximo de la línea del suceso (PBCP 7.2 de cada línea): la exposición
 * más alta que admite el pliego. Una línea que no es de la concesión toma el tope más alto de las tres.
 */
export function escenarioPorOmision(linea: string): EscenarioDePeaje {
  const topes = ESCENARIOS_DE_PEAJE.filter((e) => e.id.endsWith("_tope"));
  const propio = topes.find((e) => e.linea === linea);
  if (propio) return propio;
  return topes.reduce((max, e) => (e.peajeMaximo > max.peajeMaximo ? e : max));
}
