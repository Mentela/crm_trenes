// La investigación del suceso como dato aparte de su estado (T1-384; REQ-SUC-009 y REQ-SUC-012). La operación
// (registrado, informado, normalizado, cerrado) y la investigación avanzan cada una por su lado: la investigación se
// inicia de inmediato, antes de normalizar (contrato 7.6.4.1). No se guarda: se deduce de los informes, las firmas y la
// presentación, así nunca los contradice.
//
// El pliego no nombra estos valores: los nombres son del sistema. Solo depende de `operador.ts`, que no tiene
// dependencias: también lo importa la pantalla.
import { huboOperador } from "./operador.ts";

export const INVESTIGACIONES = ["sin_abrir", "en_curso", "concluida"] as const;

export type Investigacion = (typeof INVESTIGACIONES)[number];

/** Lo guardado que decide la investigación, como sí o no. El orden fija los bits de `aplicacion/`. */
export const HECHOS_DE_LA_INVESTIGACION = [
  /** Se abrió el informe de investigación interna (contrato 7.6.4.2). */
  "informeAbierto",
  /** El informe interno está firmado (contrato 7.6.4.3; técnico 8.3.4). */
  "informeFirmado",
  /** El expediente dice que hubo un tren de un operador. */
  "conOperador",
  /** El expediente está abierto: recién ahí se registra si hubo un operador. */
  "conExpediente",
  /** La versión vigente del informe conjunto final está firmada por el concesionario y el operador (técnico 8.3.6). */
  "conjuntoFirmado",
  /** Esa versión, ya firmada por los dos, se presentó a la Autoridad de Control (técnico 8.3.6). */
  "conjuntoPresentado",
  /** El suceso está vinculado a un convenio de pasajeros: cuenta como operador, diga lo que diga el expediente. */
  "conConvenio",
] as const;

export type HechosDeLaInvestigacion = Record<(typeof HECHOS_DE_LA_INVESTIGACION)[number], boolean>;

/**
 * - Concluye con el informe interno firmado, siempre: lo pide para cada suceso, con o sin operador (contrato 7.6.4.2 y
 *   7.6.4.3; técnico 8.3.3 y 8.3.4; REQ-SUC-009).
 * - Con operador (`huboOperador`, la misma regla que mira el cierre) hace falta además el informe conjunto firmado por
 *   las dos partes y presentado a la Autoridad de Control: el técnico 8.3.6 lo suma, no reemplaza al interno
 *   (REQ-SUC-012).
 * - Sin expediente todavía no consta si hubo un operador: no se da por concluida.
 * - Si no concluyó, está en curso desde que se abre el informe interno, esté o no normalizado el suceso (7.6.4.1).
 */
export function investigacionDelSuceso(h: HechosDeLaInvestigacion): Investigacion {
  const conjuntoCumplido = !huboOperador(h) || (h.conjuntoFirmado && h.conjuntoPresentado);
  if (h.informeFirmado && h.conExpediente && conjuntoCumplido) return "concluida";
  return h.informeAbierto ? "en_curso" : "sin_abrir";
}
