// Textos que la auditoría no copia (T1-498; REQ-PLA-003; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
// `plan/decisiones.md`, 2026-12-25). La cadena no se corrige ni se borra y sale entera en la exportación final: un nombre
// copiado ahí queda para siempre. De cada registro auditado, los textos de `RESERVADOS_EN_LA_AUDITORIA` van como
// «[reservado]», y el valor está en `ambiente.textos_de_la_auditoria` con el id que lleva el registro.
//
// Va a la tabla lo que nombra a una persona o puede nombrarla (ante la duda, a la tabla). Quedan en claro los fundamentos,
// las observaciones técnicas, el nombre de una obra y los números de nota o de expediente, con una ayuda en el campo que
// pide no escribir datos de personas (`AYUDA_SIN_PERSONAS`).

/** Lo que va en la auditoría en lugar de un texto reservado. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Lo que se reserva de cada registro auditado: la ruta de cada texto; `[]` es cada elemento de una lista. */
export const RESERVADOS_EN_LA_AUDITORIA = {
  reclamo: ["reclamante", "contacto", "descripcion", "respuesta"],
  registroSocial: ["partes[]", "asunto"],
  versionDelSgas: ["responsable"],
  legajo: ["razonSocial", "cuit"],
  documentoDeLegajo: ["descripcion"],
  inspeccion: ["responsable", "evidencias[].descripcion"],
  accionCorrectiva: [
    "analisisDeCausa",
    "descripcion",
    "responsable",
    "evidencias[].descripcion",
    "verificacion.observaciones",
    "verificaciones[].observaciones",
  ],
  remediacion: ["responsable", "acciones", "evidencias[].descripcion"],
  // Al evaluarlo y al cerrarlo, el incidente se audita con sus medidas y su aviso.
  incidente: [
    "evaluacion.descripcion",
    "medidas[].descripcion",
    "medidas[].responsable",
    "medidas[].evidencias[].descripcion",
    "avisoASeguridad.destinatario",
    "avisoASeguridad.constancia",
  ],
  medidaDeContencion: ["descripcion", "responsable", "evidencias[].descripcion"],
  avisoASeguridad: ["destinatario", "constancia"],
  retiro: ["transportista", "destino"],
  // El pedido y el pasivo repiten el texto de lo que se le envió a la AC.
  pedido: ["requirente", "asunto", "documentos[].descripcion", "respuesta.texto"],
  documentoDePedido: ["descripcion"],
  respuestaAPedido: ["texto"],
  pasivoDetectado: ["comunicacion.texto"],
  comunicacionDelPasivo: ["texto"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type RegistroAuditado = keyof typeof RESERVADOS_EN_LA_AUDITORIA;

/** Un texto reservado: qué dato es (`partes[]`), dónde estaba en el registro (`partes[0]`) y qué decía. */
export type TextoReservado = { campo: string; ruta: string; texto: string };

type Objeto = Record<string, unknown>;

/** `partes[]` → `partes`, `[]`; `evidencias[].descripcion` → `evidencias`, `[]`, `descripcion`. */
const pasosDe = (campo: string) => campo.replaceAll("[]", ".[]").split(".");

/** `registro` con sus textos reservados como «[reservado]» (un `null` sigue `null`), y los textos que tenía. */
export function sinTextosReservados(
  de: RegistroAuditado,
  registro: object,
): { auditado: Objeto; textos: TextoReservado[] } {
  const textos: TextoReservado[] = [];
  const tapar = (valor: unknown, pasos: readonly string[], campo: string, ruta: string): unknown => {
    const [paso, ...resto] = pasos;
    if (paso === undefined) {
      if (typeof valor !== "string" || valor.trim() === "") return valor;
      textos.push({ campo, ruta, texto: valor });
      return MARCA_DE_RESERVADO;
    }
    if (paso === "[]") {
      return Array.isArray(valor) ? valor.map((v, i) => tapar(v, resto, campo, `${ruta}[${i}]`)) : valor;
    }
    if (typeof valor !== "object" || valor === null || !Object.hasOwn(valor, paso)) return valor;
    const objeto = valor as Objeto;
    return { ...objeto, [paso]: tapar(objeto[paso], resto, campo, ruta ? `${ruta}.${paso}` : paso) };
  };
  let auditado: unknown = registro;
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) auditado = tapar(auditado, pasosDe(campo), campo, "");
  return { auditado: auditado as Objeto, textos };
}

/** La ayuda de los campos que quedan en claro en la auditoría. */
export const AYUDA_SIN_PERSONAS = "No escribas nombres ni datos de personas: queda en la auditoría, que no se corrige";

/** La ayuda de los campos que van a la tabla reservada. */
export const AYUDA_RESERVADO = "Se guarda reservado (Ley 25.326): la auditoría lleva solo su id";
