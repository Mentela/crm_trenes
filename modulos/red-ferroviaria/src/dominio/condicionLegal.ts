// Condición legal de los cruces y acciones legales por los pasos no autorizados (REQ-RED-014). Reglas puras, sin base.
//
// Anexo IV 5.3.3: «Paso vehicular no autorizado: existencia sin haber iniciado acciones legales», 10.000 UP por paso.
// SO-PE-001 V.3.3.4: el «cruce irregular» se trata como un paso no autorizado («Interpretación: validar con el
// asesor»). Técnico 25.3.10.4: un cruce autorizado tiene su antecedente de habilitación y vigencia. Un cruce sin
// condición registrada queda «sin dato» (contrato 5.2.7: lo que no está no se adivina) y no se expone: la exposición
// es de los pasos vehiculares que se sabe que no están autorizados.

import { pasoANivelInvalido } from "./pasosANivel.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil } from "./vigencia.ts";

/** REQ-RED-014: autorizado (con su antecedente) o no autorizado; sin versión, «sin dato». */
export const CONDICIONES_LEGALES = ["autorizado", "no-autorizado"] as const;
export type CondicionLegal = (typeof CONDICIONES_LEGALES)[number];

/** Anexo IV 5.3.3: paso vehicular no autorizado sin acciones legales iniciadas, por paso. */
export const MULTA_PASO_NO_AUTORIZADO_UP = 10_000;

/** La condición legal de un cruce: el antecedente es obligatorio si está autorizado (técnico 25.3.10.4). */
export type CondicionLegalDePaso = { condicion: CondicionLegal; antecedente: string | null };

/** Una acción legal iniciada por un paso no autorizado: fecha, tipo y constancia (REQ-RED-014). */
export type AccionLegal = { fecha: FechaCivil; tipo: string; constancia: string };

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");
const comoObjeto = (entrada: unknown) =>
  (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;

/**
 * Valida la condición legal de un cruce: una de `CONDICIONES_LEGALES` y, si está autorizado, su antecedente. Lanza
 * `paso-a-nivel-invalido` (422) con todos los problemas juntos.
 */
export function validarCondicionLegal(entrada: { condicion?: unknown; antecedente?: unknown }): CondicionLegalDePaso {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  const condicion = e.condicion as CondicionLegal;
  if (!CONDICIONES_LEGALES.includes(condicion)) {
    errores.push({ campo: "condicion", mensaje: `La condición legal es una de ${CONDICIONES_LEGALES.join(", ")}` });
  }
  if (e.antecedente !== undefined && e.antecedente !== null && typeof e.antecedente !== "string") {
    errores.push({ campo: "antecedente", mensaje: "El antecedente va como texto" });
  }
  const antecedente = texto(e.antecedente);
  // Técnico 25.3.10.4: los antecedentes de habilitación y vigencia del cruce.
  if (condicion === "autorizado" && antecedente === "") {
    errores.push({
      campo: "antecedente",
      mensaje: "Un cruce autorizado lleva el antecedente de su habilitación (acto, expediente o convenio)",
    });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { condicion, antecedente: antecedente === "" ? null : antecedente };
}

/**
 * Valida una acción legal: fecha (no posterior a `hoy`: se registra lo ya iniciado), tipo y constancia. Lanza
 * `paso-a-nivel-invalido` (422) con todos los problemas juntos.
 */
export function validarAccionLegal(
  entrada: { fecha?: unknown; tipo?: unknown; constancia?: unknown },
  hoy: FechaCivil,
): AccionLegal {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  if (!esFechaCivil(e.fecha)) {
    errores.push({ campo: "fecha", mensaje: "La fecha de la acción legal va como AAAA-MM-DD" });
  } else if (e.fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: "La acción legal se registra cuando ya se inició: no puede ser futura" });
  }
  const tipo = texto(e.tipo);
  if (tipo === "") {
    errores.push({ campo: "tipo", mensaje: "Indicá el tipo de acción legal (por ejemplo, denuncia o intimación)" });
  }
  const constancia = texto(e.constancia);
  if (constancia === "") {
    errores.push({ campo: "constancia", mensaje: "Indicá la constancia de la acción legal (expediente o documento)" });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { fecha: e.fecha as FechaCivil, tipo, constancia };
}

/**
 * Anexo IV 5.3.3: un paso vehicular no autorizado está expuesto en `fecha` si hasta ese día no se inició ninguna
 * acción legal. Un paso peatonal, de tipo «sin dato», autorizado o de condición «sin dato» no se expone.
 */
export function expuestoSinAccionLegal(
  paso: {
    tipo: unknown;
    condicion: CondicionLegal | null;
    acciones: readonly { fecha: FechaCivil }[];
  },
  fecha: FechaCivil,
): boolean {
  if (paso.tipo !== "vehicular" || paso.condicion !== "no-autorizado") return false;
  return !paso.acciones.some((a) => a.fecha <= fecha);
}
