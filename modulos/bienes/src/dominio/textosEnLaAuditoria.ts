// Textos que la auditoría no copia (T1-499; REQ-PLA-003; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
// `plan/decisiones.md`, 2026-12-25). La cadena no se corrige ni se borra y sale entera en la exportación final: un nombre
// copiado ahí queda para siempre. De cada registro auditado, los textos de `RESERVADOS_EN_LA_AUDITORIA` van como
// «[reservado]», y el valor está en `bienes.textos_de_la_auditoria` con el id que lleva el registro.
//
// Va a la tabla lo que nombra a una persona o puede nombrarla (ante la duda, a la tabla). Quedan en claro las referencias
// y las observaciones técnicas, con una ayuda en el campo que pide no escribir datos de personas
// (`AYUDA_SIN_PERSONAS`), y el nombre y el cargo de quien firma un acta o constata un reclamo.
import type { ErrorDeCampo } from "./bienes.ts";

/** Lo que va en la auditoría en lugar de un texto reservado. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Lo que se reserva de cada registro auditado: un campo suyo o el de cada elemento de una de sus listas. */
export const RESERVADOS_EN_LA_AUDITORIA = {
  relevamiento: [
    "responsable",
    "estadoJuridico",
    "contratosYGravamenes[].descripcion",
    "contratosYGravamenes[].referencia",
  ],
  observacion: ["fotos[].autor", "fotos[].nombre"],
  ocupacion: ["detalle"],
  lecturaDelOcupante: ["motivo"],
  reclamo: ["descripcion"],
  importacion: ["archivo"],
  // T1-536: los motivos de quien pide, rechaza o retira el cierre manual de las fotos. El nombre del archivo no se copia:
  // queda en la fila de la foto (T1-499).
  cierreDeFotos: ["motivo", "motivoDelRechazo", "motivoDelRetiro"],
  // T1-534: los motivos de quien pide, rechaza o retira el cierre manual de un PDF del acta.
  cierreDePdf: ["motivo", "motivoDeLaRespuesta"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type RegistroAuditado = keyof typeof RESERVADOS_EN_LA_AUDITORIA;

/** Un texto reservado: qué dato es (`fotos[].autor`), dónde estaba en el registro (`fotos[0].autor`) y qué decía. */
export type TextoReservado = { campo: string; ruta: string; texto: string };

type Objeto = Record<string, unknown>;

/** `registro` con sus textos reservados como «[reservado]» (un `null` sigue `null`), y los textos que tenía. */
export function sinTextosReservados(
  de: RegistroAuditado,
  registro: object,
): { auditado: Objeto; textos: TextoReservado[] } {
  const textos: TextoReservado[] = [];
  const tapar = (objeto: Objeto, clave: string, campo: string, ruta: string): Objeto => {
    const texto = objeto[clave];
    if (typeof texto !== "string") return objeto;
    textos.push({ campo, ruta, texto });
    return { ...objeto, [clave]: MARCA_DE_RESERVADO };
  };
  let auditado = { ...registro } as Objeto;
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) {
    const [lista = campo, clave] = campo.split("[].");
    if (clave === undefined) {
      auditado = tapar(auditado, campo, campo, campo);
    } else {
      const elementos = (auditado[lista] ?? []) as Objeto[];
      auditado = {
        ...auditado,
        [lista]: elementos.map((elemento, i) => tapar(elemento, clave, campo, `${lista}[${i}].${clave}`)),
      };
    }
  }
  return { auditado, textos };
}

/** La ayuda de los campos que quedan en claro en la auditoría. */
export const AYUDA_SIN_PERSONAS = "No escribas nombres ni datos de personas: queda en la auditoría, que no se corrige";

/** La ayuda de los campos que van a la tabla reservada. */
export const AYUDA_RESERVADO = "Se guarda reservado (Ley 25.326): la auditoría lleva solo su id";

/** La ayuda del nombre y del cargo de quien firma o constata: van en claro, así que solo eso. */
export const AYUDA_SOLO_EL_NOMBRE = "Solo el nombre, sin documento, teléfono, correo ni domicilio";
export const AYUDA_SOLO_EL_CARGO = "Sin documento, CUIT (tampoco el de la empresa), teléfono, correo ni domicilio";

/** Entre la palabra y la cifra: signos y, si está, «N.º», «N°», «nro.», «No.» o «número» («º» llega como «o»). */
const HASTA_LA_CIFRA = String.raw`\W{0,6}(?:n(?:[úu]m(?:eros?)?|ros?|\.?os?)?\W{0,6})?`;
/** Un documento, un CUIL o un teléfono anunciado, con cualquier cifra detrás. */
const DATO_ANUNCIADO = new RegExp(
  String.raw`(?<!\p{L})(?:d\.?\s?n\.?\s?i\.?s?|c\.?\s?u\.?\s?i\.?\s?[lt]s?|tel(?:[ée]fono)?s?|cel(?:ular(?:es)?)?)` +
    String.raw`${HASTA_LA_CIFRA}\d`,
  "iu",
);
/**
 * Documento, pasaporte (con hasta tres letras delante del número), libreta cívica o de enrolamiento: palabras que un cargo
 * puede llevar por otra cosa («documento 12/2027»), así que piden seis cifras, con cualquier separador
 * entre ellas que no sea una letra ni la barra.
 */
const DOCUMENTO_ANUNCIADO = new RegExp(
  String.raw`(?<!\p{L})(?:(?:doc(?:umentos?(?:\s(?:nacional\s)?de\sidentidad)?)?|l\.?\s?[ec]|` +
    String.raw`libreta\s(?:c[íi]vica|de\senrolamiento))${HASTA_LA_CIFRA}|` +
    String.raw`pasaportes?${HASTA_LA_CIFRA}(?:[a-z]{1,3}\W{0,2})?)\d(?:[^\p{L}\p{N}/]{0,3}\d){5}`,
  "iu",
);
/** NFKC: junta la letra con su tilde, y vuelve comunes «º», «№» y las cifras de ancho completo. */
const comun = (texto: string) => texto.normalize("NFKC");

/** Seis cifras o más, con lo que sea en el medio: ningún nombre las lleva. */
const llevaUnNumeroLargo = (nombre: string) => (comun(nombre).match(/\p{Nd}/gu)?.length ?? 0) >= 6;

const llevaUnDato = (texto: string) => {
  const t = comun(texto);
  return t.includes("@") || DATO_ANUNCIADO.test(t) || DOCUMENTO_ANUNCIADO.test(t);
};

/**
 * Las faltas del nombre y el cargo de quien firma el acta o constata un reclamo si llevan un documento, un teléfono o un
 * correo: los dos quedan en claro en la auditoría (Ley 25.326). El cargo sí puede citar un número largo (el del poder).
 *
 * Es una red para el error común, no una garantía: un número sin anunciar en el cargo, o anunciado de otra forma, pasa.
 */
export function faltasDeLaPersona(
  { nombre, cargo }: { nombre: string | null; cargo: string | null },
  campos: { nombre: string; cargo: string },
): ErrorDeCampo[] {
  return [
    ...(nombre !== null && (llevaUnDato(nombre) || llevaUnNumeroLargo(nombre))
      ? [{ campo: campos.nombre, mensaje: AYUDA_SOLO_EL_NOMBRE }]
      : []),
    ...(cargo !== null && llevaUnDato(cargo) ? [{ campo: campos.cargo, mensaje: AYUDA_SOLO_EL_CARGO }] : []),
  ];
}

/** Lo que la base no puede guardar como texto (y `jsonb` tampoco). */
export const esTextoGuardable = (texto: string) => !texto.includes("\u0000") && texto.isWellFormed();
