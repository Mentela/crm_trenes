// Condición legal de los cruces y acciones legales por los pasos no autorizados (REQ-RED-014). Reglas puras, sin base.
//
// Anexo IV 5.3.3: «Paso vehicular no autorizado: existencia sin haber iniciado acciones legales», 10.000 UP por paso.
// SO-PE-001 V.3.3.4: el «cruce irregular» se trata como un paso no autorizado («Interpretación: validar con el
// asesor»). Técnico 25.3.10.4: un cruce autorizado tiene su antecedente de habilitación y vigencia. Un cruce sin
// condición registrada queda «sin dato» (contrato 5.2.7: lo que no está no se adivina) y no se expone: la exposición
// es de los pasos vehiculares que se sabe que no están autorizados.

import {
  type CasoPedido,
  inicioDeLaCorreccion,
  type PedidoDeCaso,
  type TramoDeValor,
  tramoPedido,
  validarCaso,
} from "./datosDePaso.ts";
import { pasoANivelInvalido } from "./pasosANivel.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil } from "./vigencia.ts";

/** REQ-RED-014: autorizado (con su antecedente) o no autorizado; sin versión, «sin dato». */
export const CONDICIONES_LEGALES = ["autorizado", "no-autorizado"] as const;
export type CondicionLegal = (typeof CONDICIONES_LEGALES)[number];

/** Anexo IV 5.3.3: paso vehicular no autorizado sin acciones legales iniciadas, por paso. */
export const MULTA_PASO_NO_AUTORIZADO_UP = 10_000;

/** La condición legal de un cruce: el antecedente es obligatorio si está autorizado (técnico 25.3.10.4). */
export type CondicionLegalDePaso = { condicion: CondicionLegal; antecedente: string | null };

/** Lo que se puede decir al corregir la condición legal: también que nunca se supo (T1-446). */
export const CONDICIONES_CORREGIBLES = [...CONDICIONES_LEGALES, "sin-dato"] as const;
export type CondicionCorregible = (typeof CONDICIONES_CORREGIBLES)[number];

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
 * La condición legal como un solo valor, para ordenarla en el tiempo con `valoresEnElTiempo`: otro antecedente es otro
 * valor. `null` es «sin dato».
 */
export const valorDeCondicion = (c: { condicion: string | null; antecedente: string | null } | null): string | null =>
  c === null || c.condicion === null ? null : JSON.stringify([c.condicion, c.antecedente]);

export type CondicionPedida = CasoPedido & { condicion: CondicionLegalDePaso | null };

/**
 * Valida una corrección de la condición legal (T1-446): los mismos dos casos que los datos del paso. Sin caso es
 * «cambio». «Sin dato» va solo con «mal-cargado» (422): dice que nunca se supo, y con fecha sacaría al paso del listado
 * de exposición (anexo IV 5.3.3) sin un hecho que lo respalde.
 */
export function validarPedidoDeCondicion(
  pedido: Omit<PedidoDeCaso, "caso"> & {
    caso?: PedidoDeCaso["caso"];
    condicion: CondicionCorregible;
    antecedente?: string | null;
  },
): CondicionPedida {
  const caso = validarCaso({ ...pedido, caso: pedido.caso ?? "cambio" });
  if (pedido.condicion !== "sin-dato") return { ...caso, condicion: validarCondicionLegal(pedido) };
  const errores: ErrorDeCampo[] = [];
  if (caso.caso === "cambio") {
    errores.push({ campo: "condicion", mensaje: "«Sin dato» va solo con «mal-cargado»: dice que nunca se supo" });
  }
  if (texto(pedido.antecedente) !== "") {
    errores.push({ campo: "antecedente", mensaje: "«Sin dato» no lleva antecedente" });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { ...caso, condicion: null };
}

/**
 * Qué tramo se corrige y desde cuándo vale lo nuevo; `null` si ese día ya decía eso. Rechaza (422) un día en que el paso
 * todavía no regía y un «cambio» desde el mismo día en que empieza una condición. Lo que estaba «sin dato» se registra
 * desde cualquier día, también el primero: ahí no había un valor que desmentir.
 */
export function decidirCondicionLegal(
  pedida: CondicionPedida,
  tramos: readonly TramoDeValor[],
): { tramo: TramoDeValor; vigenteDesde: FechaCivil } | null {
  const tramo = tramoPedido(pedida, tramos);
  if (tramo.valor === valorDeCondicion(pedida.condicion)) return null;
  if (tramo.valor === null) {
    const vigenteDesde = pedida.caso === "cambio" ? pedida.fecha : null;
    return { tramo, vigenteDesde: vigenteDesde ?? tramo.vigenteDesde };
  }
  const [condicion] = JSON.parse(tramo.valor) as [string];
  return { tramo, vigenteDesde: inicioDeLaCorreccion(pedida, tramo, condicion) };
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
