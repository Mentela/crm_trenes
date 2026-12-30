// Textos que la auditoría no copia (T1-502; REQ-PLA-003; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6;
// `plan/decisiones.md`, 2026-12-25). La cadena no se corrige ni se borra y sale entera en la exportación final: un nombre
// copiado ahí queda para siempre. De cada registro auditado, los textos de `RESERVADOS_EN_LA_AUDITORIA` van como
// «[reservado]», y el valor está en `acceso.textos_de_la_auditoria` con el id que lleva el registro.
//
// Quedan en claro solo los fundamentos, los motivos y el resumen de cambios de una versión, que es una observación
// técnica, con una ayuda en el campo que pide no escribir datos de personas (`AYUDA_SIN_PERSONAS`). Todo otro texto
// escrito a mano va a la tabla: el operador puede ser una persona, y una constancia puede nombrar a quien la firmó.

import { FACTORES } from "./criterios.ts";

/** Lo que va en la auditoría en lugar de un texto reservado. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Lo que se reserva de cada registro auditado: la ruta de cada campo; `[]` es cada elemento de una lista. */
export const RESERVADOS_EN_LA_AUDITORIA = {
  operador: ["razonSocial", "inscripcion.numero", "inscripcion.constancia"],
  solicitud: ["descripcion"],
  convenio: [
    "clausulas.acceso",
    "clausulas.seguridadYMantenimiento",
    "clausulas.peaje",
    "clausulas.resolucionDeConflictos",
    "adendas[].referencia",
  ],
  // Es texto libre, y un borrador que no se publica no se borra: tampoco sale en la exportación sin los reservados (0006).
  criterios: FACTORES.map((factor) => `factores.${factor}.medicion`),
  version: ["titulo", "referencia", "presentacion.constancia", "aprobacion.acto", "respuesta.constancia"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type RegistroAuditado = keyof typeof RESERVADOS_EN_LA_AUDITORIA;

/** Un texto reservado: qué dato es (`adendas[].referencia`), dónde estaba (`adendas[0].referencia`) y qué decía. */
export type TextoReservado = { campo: string; ruta: string; texto: string };

type Objeto = Record<string, unknown>;

/** `registro` con sus textos reservados como «[reservado]» (lo que es `null` sigue `null`), y los textos que tenía. */
export function sinTextosReservados(
  de: RegistroAuditado,
  registro: object,
): { auditado: Objeto; textos: TextoReservado[] } {
  const textos: TextoReservado[] = [];
  const tapar = (valor: unknown, campo: string, [paso, ...resto]: string[], ruta: string): unknown => {
    if (paso === undefined) {
      if (typeof valor !== "string") return valor;
      textos.push({ campo, ruta, texto: valor });
      return MARCA_DE_RESERVADO;
    }
    if (valor === null || typeof valor !== "object") return valor;
    const clave = paso.replace("[]", "");
    const dentro = (valor as Objeto)[clave];
    const lugar = ruta === "" ? clave : `${ruta}.${clave}`;
    return {
      ...valor,
      [clave]: Array.isArray(dentro)
        ? dentro.map((elemento, i) => tapar(elemento, campo, resto, `${lugar}[${i}]`))
        : tapar(dentro, campo, resto, lugar),
    };
  };
  let auditado: unknown = registro;
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) auditado = tapar(auditado, campo, campo.split("."), "");
  return { auditado: auditado as Objeto, textos };
}

/** La ayuda de los campos que quedan en claro en la auditoría. */
export const AYUDA_SIN_PERSONAS = "No escribas nombres ni datos de personas: queda en la auditoría, que no se corrige";

/** La ayuda de los campos que van a la tabla reservada. */
export const AYUDA_RESERVADO = "Se guarda reservado (Ley 25.326): la auditoría lleva solo su id";
